import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  computeHouseLayout,
  type HouseController,
  type HouseOptions,
  type HouseStructure,
} from "@/canvas";
import type { Agent, CreatedAgent } from "@/lib/agents";
import type { Org } from "@/lib/orgs";
import { AgentHouse } from "./AgentHouse";

const mocks = rs.hoisted(() => ({
  createAgent: rs.fn(),
  updateAgent: rs.fn(),
  revokeAgent: rs.fn(),
}));

rs.mock("@/lib/agents", () => ({
  AGENT_ERROR_MESSAGES: {
    unauthenticated: "Your session ended.",
    unknown: "Something went wrong.",
  },
  AGENT_PERMISSIONS: [
    {
      id: "pages:read",
      label: "Read pages",
      shortLabel: "Read pages",
      description: "View pages.",
      target: "app",
      group: "pages",
    },
  ],
  AGENT_SCOPE_PRESETS: [
    {
      id: "standard",
      label: "Standard",
      description: "Standard access.",
      permissions: ["pages:read"],
    },
  ],
  AGENT_SPRITES: [{ id: "courier", label: "Fumi" }],
  DEFAULT_AGENT_SCOPE_PRESET: "standard",
  DEFAULT_AGENT_SPRITE: "courier",
  combineAgentPermissions: (agent: Pick<Agent, "scopes" | "appScopes">) => [
    ...agent.appScopes,
    ...agent.scopes,
  ],
  isValidAgentName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  matchesAgentQuery: (
    agent: Pick<Agent, "name" | "scopes" | "appScopes" | "labels">,
    needle: string,
  ) => {
    const q = needle.toLowerCase();
    return (
      agent.name.toLowerCase().includes(q) ||
      agent.scopes.some((s) => s.toLowerCase().includes(q)) ||
      agent.appScopes.some((s) => s.toLowerCase().includes(q)) ||
      agent.labels.some((l) => l.toLowerCase().includes(q))
    );
  },
  permissionLabel: (id: string) => id,
  resolveStandardPermissions: () => ["pages:read"],
  splitAgentPermissions: (ids: readonly string[]) => ({ scopes: [], appScopes: [...ids] }),
  createAgent: mocks.createAgent,
  updateAgent: mocks.updateAgent,
  revokeAgent: mocks.revokeAgent,
}));

function makeAgent(id: string, overrides: Partial<Agent> = {}): Agent {
  return {
    id,
    name: `Agent ${id}`,
    scopes: ["agent:read"],
    appScopes: ["pages:read"],
    status: "active",
    createdAt: 1700000000,
    labels: [],
    picture: "sprite:courier",
    ...overrides,
  };
}

function makeSandbox(id: string, name: string, status: "active" | "expired" = "active"): Org {
  return {
    id,
    kind: "sandbox",
    name,
    createdBy: "u-1",
    createdAt: 1700000000,
    expiresAt: Math.floor(Date.now() / 1000) + 86400 * 10,
    status,
  };
}

function makeFakeHouse(opts: HouseOptions): HouseController & {
  setPalette: ReturnType<typeof rs.fn>;
  setReducedMotion: ReturnType<typeof rs.fn>;
  setStructure: ReturnType<typeof rs.fn>;
  resize: ReturnType<typeof rs.fn>;
  dispose: ReturnType<typeof rs.fn>;
} {
  let currentLayout = computeHouseLayout(
    1280,
    opts.viewportHeight ?? 800,
    opts.sandboxCount ?? 0,
    opts.showAttic ?? false,
    {
      studioAgentCount: opts.studioAgentCount,
      atticAgentCount: opts.atticAgentCount,
      sandboxMaxAgentCount: opts.sandboxMaxAgentCount,
    },
  );
  return {
    setPalette: rs.fn(),
    setReducedMotion: rs.fn(),
    setStructure: rs.fn((structure: HouseStructure, vh?: number) => {
      currentLayout = computeHouseLayout(
        1280,
        vh ?? 800,
        structure.sandboxCount,
        structure.showAttic,
        structure,
      );
      return currentLayout;
    }),
    resize: rs.fn((vh?: number) => {
      currentLayout = computeHouseLayout(
        1280,
        vh ?? 800,
        currentLayout.sandboxes.length,
        currentLayout.attic !== null,
      );
      return currentLayout;
    }),
    getLayout: () => currentLayout,
    dispose: rs.fn(),
  };
}

let mediaListeners: Array<(event: MediaQueryListEvent) => void> = [];

beforeEach(() => {
  mocks.createAgent.mockReset();
  mocks.updateAgent.mockReset();
  mocks.revokeAgent.mockReset();
  mediaListeners = [];

  window.matchMedia = rs.fn().mockImplementation(() => ({
    matches: false,
    media: "(prefers-reduced-motion: reduce)",
    addEventListener: (_type: string, fn: (event: MediaQueryListEvent) => void) => {
      mediaListeners.push(fn);
    },
    removeEventListener: (_type: string, fn: (event: MediaQueryListEvent) => void) => {
      mediaListeners = mediaListeners.filter((item) => item !== fn);
    },
  })) as unknown as typeof window.matchMedia;
});

test("hides sandboxes and revoked agents by default, supports named sandbox picker, attic, search, inspector, and create", async () => {
  const sandboxes = [
    makeSandbox("sbx-1", "Staging"),
    makeSandbox("sbx-2", "Docs Preview"),
    makeSandbox("sbx-3", "QA Lab"),
  ];
  const agents = [
    makeAgent("ag-1", {
      name: "Claude Code",
      scopes: ["agent:read"],
      appScopes: [],
      labels: ["cli"],
    }),
    makeAgent("ag-2", { name: "Staging Runner", sandboxId: "sbx-1" }),
    makeAgent("ag-3", { name: "QA Sweeper", sandboxId: "sbx-3" }),
    makeAgent("ag-rev", {
      name: "Old Bot",
      status: "revoked",
      revokedAt: 1700005000,
      picture: undefined,
    }),
  ];

  const onBackToMap = rs.fn();
  const onCyclePalette = rs.fn();
  const onAgentCreated = rs.fn();
  const onAgentUpdated = rs.fn();

  const created: CreatedAgent = {
    agent: makeAgent("ag-new", { name: "New Helper", sandboxId: "sbx-2" }),
    key: { id: "k-new", token: "tok_123", scopes: [], expiresAt: 1800000000 },
  };
  mocks.createAgent.mockResolvedValueOnce({ ok: true, data: created });
  mocks.updateAgent.mockResolvedValueOnce({ ok: true, data: { ...agents[0], name: "Claude Pro" } });

  let fakeHouse!: ReturnType<typeof makeFakeHouse>;
  const createHouse = rs.fn((_canvas: HTMLCanvasElement, opts: HouseOptions) => {
    fakeHouse = makeFakeHouse(opts);
    return fakeHouse;
  });

  const { container, unmount } = render(
    <AgentHouse
      userName="Ada"
      userPicture="monogram:vermilion:AD"
      agents={agents}
      sandboxes={sandboxes}
      palette="sumi"
      onCyclePalette={onCyclePalette}
      onBackToMap={onBackToMap}
      onAgentCreated={onAgentCreated}
      onAgentUpdated={onAgentUpdated}
      onUnauthenticated={rs.fn()}
      createHouse={createHouse}
    />,
  );

  // Main studio is shown; sandboxes & attic are hidden by default
  expect(screen.getByRole("button", { name: /Claude Code/ })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Staging sandbox room" })).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Deleted agents" })).not.toBeInTheDocument();

  // Open sandboxes -> populated sandboxes (Staging, QA Lab) appear, plus named picker chips
  await userEvent.click(screen.getByRole("button", { name: "Show sandboxes (3)" }));
  expect(screen.getByRole("region", { name: "Staging sandbox room" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "QA Lab sandbox room" })).toBeInTheDocument();

  const picker = screen.getByRole("navigation", { name: "Choose sandboxes to view" });
  // Clicking Docs Preview adds it onto a new floor without hiding Staging or QA Lab
  await userEvent.click(within(picker).getByRole("button", { name: "Docs Preview" }));
  expect(screen.getByRole("region", { name: "Staging sandbox room" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "QA Lab sandbox room" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Docs Preview sandbox room" })).toBeInTheDocument();
  // Deselecting Staging & QA Lab leaves Docs Preview; clicking Docs Preview again keeps at least 1
  await userEvent.click(within(picker).getByRole("button", { name: /Staging/ }));
  await userEvent.click(within(picker).getByRole("button", { name: /QA Lab/ }));
  await userEvent.click(within(picker).getByRole("button", { name: "Docs Preview" }));
  expect(screen.getByRole("region", { name: "Docs Preview sandbox room" })).toBeInTheDocument();
  // Clicking Staging adds it back alongside Docs Preview
  await userEvent.click(within(picker).getByRole("button", { name: /Staging/ }));
  expect(screen.getByRole("region", { name: "Staging sandbox room" })).toBeInTheDocument();

  // Clicking + Add inside Docs Preview opens CreateAgentDialog pre-scoped to Docs Preview
  await userEvent.click(screen.getByRole("button", { name: "New agent in Docs Preview" }));
  await userEvent.click(screen.getByRole("button", { name: "Customize" }));
  await userEvent.clear(screen.getByLabelText("Agent name"));
  await userEvent.type(screen.getByLabelText("Agent name"), "New Helper");
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(onAgentCreated).toHaveBeenCalledWith(created);
  await userEvent.click(screen.getByRole("button", { name: "Done" }));

  // Toggle Show revoked -> Attic appears; hide sandboxes
  await userEvent.click(screen.getByRole("button", { name: "Show deleted (1)" }));
  expect(screen.getByRole("region", { name: "Deleted agents" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Hide sandboxes (3)" }));
  expect(screen.queryByRole("region", { name: "Staging sandbox room" })).not.toBeInTheDocument();

  // Search reveals sandboxed & revoked agents, Enter opens inspector, Clear clears search
  const search = screen.getByRole("searchbox", { name: "Search agents" });
  await userEvent.type(search, "QA Sweeper");
  expect(screen.getByRole("region", { name: "QA Lab sandbox room" })).toBeInTheDocument();
  fireEvent.submit(search.closest("form") as HTMLFormElement);
  expect(screen.getByRole("complementary", { name: "QA Sweeper" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close agent details" }));

  // Searching a revoked agent auto-opens the Attic
  await userEvent.click(screen.getByRole("button", { name: "Hide deleted (1)" }));
  await userEvent.clear(search);
  await userEvent.type(search, "Old Bot");
  expect(screen.getByRole("region", { name: "Deleted agents" })).toBeInTheDocument();

  // Main studio + New agent button opens CreateAgentDialog
  await userEvent.click(
    within(screen.getByRole("region", { name: "Personal agents" })).getByRole("button", {
      name: "+ New agent",
    }),
  );
  expect(screen.getByRole("dialog", { name: "New agent" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close new agent dialog" }));

  await userEvent.clear(search);
  await userEvent.type(search, "zzz");
  expect(screen.getByText("No matches")).toBeInTheDocument();
  fireEvent.submit(search.closest("form") as HTMLFormElement);
  await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(search).toHaveValue("");

  // Click personal agent -> edit name -> close
  await userEvent.click(screen.getByRole("button", { name: /Claude Code/ }));
  const inspector = screen.getByRole("complementary", { name: "Claude Code" });
  await userEvent.click(within(inspector).getByRole("button", { name: "Edit" }));
  const editName = within(inspector).getByLabelText("Agent name");
  await userEvent.clear(editName);
  await userEvent.type(editName, "Claude Pro");
  await userEvent.click(within(inspector).getByRole("button", { name: "Save" }));
  expect(onAgentUpdated).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "Close agent details" }));

  // Bare sky click cycles palette, Escape returns to map, resize & reduced-motion sync
  fireEvent.click(container.querySelector(".house-stage") as HTMLElement);
  expect(onCyclePalette).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("region", { name: "Personal agents" }));
  expect(onCyclePalette).toHaveBeenCalledTimes(1);

  act(() => {
    window.dispatchEvent(new Event("resize"));
    for (const listener of mediaListeners) {
      listener({ matches: true } as MediaQueryListEvent);
    }
  });
  expect(fakeHouse.resize).toHaveBeenCalled();
  expect(fakeHouse.setReducedMotion).toHaveBeenCalledWith(true);

  fireEvent.keyDown(window, { key: "Enter" });
  expect(onBackToMap).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onBackToMap).toHaveBeenCalledTimes(1);

  unmount();
  expect(fakeHouse.dispose).toHaveBeenCalledTimes(1);
});

test("supports empty studio CTA, initialAgentId deep-link into sandbox, and default InkHouse factory", async () => {
  const sandbox = makeSandbox("sbx-1", "Staging");
  const sbxAgent = makeAgent("ag-sbx", { name: "Staging Bot", sandboxId: "sbx-1" });

  const { unmount } = render(
    <AgentHouse
      userName={null}
      agents={[sbxAgent]}
      sandboxes={[sandbox]}
      palette="nocturne"
      initialAgentId="ag-sbx"
      onCyclePalette={rs.fn()}
      onBackToMap={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );

  // Deep-linking to a sandboxed agent opens its sandbox room and AgentInspector
  expect(screen.getByText("Your Agents")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Staging sandbox room" })).toBeInTheDocument();
  expect(screen.getByRole("complementary", { name: "Staging Bot" })).toBeInTheDocument();

  // Empty studio CTA and topbar + New agent button open CreateAgentDialog
  await userEvent.click(screen.getByRole("button", { name: "Create your first agent" }));
  expect(screen.getByRole("dialog", { name: "New agent" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close new agent dialog" }));

  await userEvent.click(screen.getAllByRole("button", { name: "+ New agent" })[0] as HTMLElement);
  expect(screen.getByRole("dialog", { name: "New agent" })).toBeInTheDocument();
  unmount();
});
