import { afterEach, beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import type { MapController, MapOptions } from "@/canvas";
import { PALETTE_STORAGE_KEY } from "@/components/landing/InkStage";
import type { Agent, CreatedAgent } from "@/lib/agents";
import type { ApiKey, CreatedApiKey } from "@/lib/keys";
import type { Org, OrgMember } from "@/lib/orgs";
import { ProfileMap } from "./ProfileMap";

const mocks = rs.hoisted(() => ({
  createKey: rs.fn(),
  renameKey: rs.fn(),
  revokeKey: rs.fn(),
  searchDirectory: rs.fn(),
  createSandbox: rs.fn(),
  renameOrg: rs.fn(),
  deleteSandbox: rs.fn(),
  setMemberAdmin: rs.fn(),
  revokeMember: rs.fn(),
  createAgent: rs.fn(),
  renameAgent: rs.fn(),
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
  renameAgent: mocks.renameAgent,
  revokeAgent: mocks.revokeAgent,
}));

rs.mock("@/lib/orgs", () => ({
  ORG_ERROR_MESSAGES: {
    unauthenticated: "Your session ended.",
    unknown: "Something went wrong.",
  },
  isValidOrgName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  searchDirectory: mocks.searchDirectory,
  createSandbox: mocks.createSandbox,
  renameOrg: mocks.renameOrg,
  deleteSandbox: mocks.deleteSandbox,
  setMemberAdmin: mocks.setMemberAdmin,
  revokeMember: mocks.revokeMember,
}));

rs.mock("@/lib/keys", () => ({
  DEFAULT_KEY_LIFETIME_DAYS: 90,
  DEFAULT_KEY_SCOPE: "default:user",
  DEFAULT_KEY_SCOPE_PRESET: "standard",
  KEY_SCOPE_PRESETS: [
    {
      id: "standard",
      label: "Standard",
      description: "Default user access.",
      scopes: ["default:user"],
    },
    {
      id: "read_only",
      label: "Read-only",
      description: "Read-only access.",
      scopes: ["key:read"],
    },
    {
      id: "admin",
      label: "Admin",
      description: "Full admin access.",
      scopes: ["default:admin"],
    },
  ],
  USER_KEY_SCOPES: [{ id: "key:read", label: "Read API keys", description: "List API keys." }],
  ADMIN_KEY_SCOPES: [
    { id: "invitation:read", label: "Read invitations", description: "List invitations." },
  ],
  KEY_ERROR_MESSAGES: {
    unauthenticated: "Your session ended. Sign in again to manage API keys.",
    key_not_found: "That API key could not be found.",
    key_limit_reached: "Limit reached.",
    key_inactive: "Inactive.",
    key_issue_failed: "Issue failed.",
    invalid_key_name: "Invalid name.",
    invalid_key_lifetime: "Invalid lifetime.",
    invalid_scope: "Invalid scope.",
    unavailable: "Unavailable.",
    network: "Network.",
    unknown: "Unknown.",
  },
  isValidKeyName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  createKey: mocks.createKey,
  renameKey: mocks.renameKey,
  revokeKey: mocks.revokeKey,
}));

function makeKey(overrides: Partial<ApiKey> = {}): ApiKey {
  return {
    id: "key-1",
    name: "Laptop CLI",
    scopes: ["default:user"],
    status: "active",
    expiresAt: 1800000000,
    createdAt: 1700000000,
    ...overrides,
  };
}

function makeAgent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: "ag-1",
    name: "Claude Code",
    scopes: ["agent:read"],
    appScopes: ["pages:read"],
    status: "active",
    createdAt: 1700000000,
    labels: [],
    picture: "sprite:courier",
    ...overrides,
  };
}

function makeFakeMap(): MapController & {
  setReducedMotion: ReturnType<typeof rs.fn>;
  resize: ReturnType<typeof rs.fn>;
  dispose: ReturnType<typeof rs.fn>;
} {
  return {
    setPalette: rs.fn(),
    setReducedMotion: rs.fn(),
    resize: rs.fn(() => true),
    dispose: rs.fn(),
  };
}

let mediaListeners: Array<(event: MediaQueryListEvent) => void> = [];

beforeEach(() => {
  mocks.createKey.mockReset();
  mocks.renameKey.mockReset();
  mocks.revokeKey.mockReset();
  mocks.searchDirectory.mockReset();
  mocks.searchDirectory.mockResolvedValue({ ok: true, data: [] });
  mocks.createSandbox.mockReset();
  mocks.renameOrg.mockReset();
  mocks.deleteSandbox.mockReset();
  mocks.setMemberAdmin.mockReset();
  mocks.revokeMember.mockReset();
  mocks.createAgent.mockReset();
  mocks.renameAgent.mockReset();
  mocks.revokeAgent.mockReset();
  window.sessionStorage.clear();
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

afterEach(() => {
  rs.useRealTimers();
});

test("renders map stage with top bar, Susu Harbor pin, active keys, and back link", () => {
  const fakeMap = makeFakeMap();
  const createMap = rs.fn((_canvas: HTMLCanvasElement, _opts: MapOptions) => fakeMap);
  const keys = [
    makeKey({ id: "k1", name: "CLI Key", scopes: ["default:user"] }),
    makeKey({ id: "k2", name: "Multi Scope", scopes: ["key:read", "agent:read"] }),
    makeKey({ id: "k3", name: "Old Key", status: "revoked", revokedAt: 1750000000 }),
  ];

  render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={keys}
        initialPalette="sumi"
        createMap={createMap}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  expect(createMap).toHaveBeenCalledTimes(1);
  expect(fakeMap.resize).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("link", { name: /Back to studio \(app\.susu\.dev\)/ })).toHaveAttribute(
    "href",
    expect.stringMatching(/^https?:\/\//),
  );
  expect(screen.getByRole("button", { name: "Ada profile" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /CLI Key/ })).toBeInTheDocument();
  expect(screen.getByText("1 scope")).toBeInTheDocument();
  expect(screen.getByText("2 scopes")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Old Key/ })).not.toBeInTheDocument();
});

test("uses default InkMap factory and shows clickable empty-state CTA that opens CreateKeyDialog", async () => {
  const { unmount } = render(
    <MemoryRouter>
      <ProfileMap
        userName={null}
        keys={[]}
        initialPalette="twilight"
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  expect(screen.getByRole("button", { name: "Account profile" })).toBeInTheDocument();
  const emptyCta = screen.getByRole("button", { name: /Create your first API key/ });
  await userEvent.click(emptyCta);
  expect(screen.getByRole("dialog", { name: "Create API key" })).toBeInTheDocument();
  unmount();
});

test("delays loading pill until map draw-in finishes, and supports signed_out and error overlays", async () => {
  let drawComplete: (() => void) | undefined;
  const createMap = rs.fn((_canvas: HTMLCanvasElement, opts: MapOptions) => {
    drawComplete = opts.onDrawComplete;
    return makeFakeMap();
  });

  const onRetry = rs.fn();
  const onOpenSignIn = rs.fn();
  const onOpenRegister = rs.fn();

  const { rerender } = render(
    <MemoryRouter>
      <ProfileMap
        status="loading"
        userName={null}
        keys={[]}
        initialPalette="sumi"
        createMap={createMap}
        onRetry={onRetry}
        onOpenSignIn={onOpenSignIn}
        onOpenRegister={onOpenRegister}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  // During initial map draw-in animation, no loading spinner interrupts the canvas
  expect(screen.queryByText("Loading your profile…")).not.toBeInTheDocument();

  // Once the draw-in completes while still loading, the quiet bottom pill appears
  act(() => drawComplete?.());
  expect(screen.getByText("Loading your profile…")).toBeInTheDocument();

  rerender(
    <MemoryRouter>
      <ProfileMap
        status="signed_out"
        userName={null}
        keys={[]}
        initialPalette="sumi"
        createMap={createMap}
        onRetry={onRetry}
        onOpenSignIn={onOpenSignIn}
        onOpenRegister={onOpenRegister}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await userEvent.click(
    screen.getByRole("button", { name: "Have an invitation? Create an account" }),
  );
  expect(onOpenSignIn).toHaveBeenCalledTimes(1);
  expect(onOpenRegister).toHaveBeenCalledTimes(1);

  rerender(
    <MemoryRouter>
      <ProfileMap
        status="error"
        errorMessage="Can't reach the server."
        userName={null}
        keys={[]}
        initialPalette="sumi"
        createMap={createMap}
        onRetry={onRetry}
        onOpenSignIn={onOpenSignIn}
        onOpenRegister={onOpenRegister}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the server.");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test("responds to reduced-motion changes and debounced window resizes", () => {
  rs.useFakeTimers();
  const fakeMap = makeFakeMap();
  const createMap = rs.fn(() => fakeMap);

  const { unmount } = render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={[]}
        initialPalette="sumi"
        createMap={createMap}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  act(() => {
    for (const listener of mediaListeners) {
      listener({ matches: true } as MediaQueryListEvent);
    }
  });
  expect(fakeMap.setReducedMotion).toHaveBeenCalledWith(true);

  act(() => {
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("resize"));
    rs.advanceTimersByTime(400);
  });
  expect(fakeMap.resize).toHaveBeenCalledTimes(2);

  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
  unmount();
  expect(fakeMap.dispose).toHaveBeenCalledTimes(1);
});

test("clicking bare background cycles palette and handles sessionStorage errors", async () => {
  const fakeMap = makeFakeMap();
  const createMap = rs.fn(() => fakeMap);

  const { container } = render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={[makeKey()]}
        initialPalette="sumi"
        createMap={createMap}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  const stage = container.querySelector(".profile-stage") as HTMLElement;
  expect(stage).toHaveAttribute("data-palette", "sumi");

  await userEvent.click(screen.getByRole("button", { name: /Laptop CLI/ }));
  expect(stage).toHaveAttribute("data-palette", "sumi");

  fireEvent.click(stage);
  expect(stage).toHaveAttribute("data-palette", "twilight");
  expect(window.sessionStorage.getItem(PALETTE_STORAGE_KEY)).toBe("twilight");

  const setItemSpy = rs.spyOn(window.sessionStorage, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  fireEvent.click(stage);
  expect(stage).toHaveAttribute("data-palette", "nocturne");
  setItemSpy.mockRestore();
});

test("toggles API Keys, Show inactive, Agents, and Organizations layers and clears stale inspector", async () => {
  const keys = [
    makeKey({ id: "k-active", name: "Active Key" }),
    makeKey({ id: "k-revoked", name: "Revoked Key", status: "revoked", revokedAt: 1750000000 }),
    makeKey({ id: "k-expired", name: "Expired Key", status: "expired" }),
  ];

  render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={keys}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Ada profile" }));
  expect(screen.getByText("Account")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close details" }));
  expect(screen.queryByRole("complementary", { name: "Profile details" })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Show inactive" }));
  expect(screen.getByRole("button", { name: /Revoked Key/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Expired Key/ })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /Revoked Key/ }));
  expect(screen.getByRole("button", { name: "Close key details" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /API Keys/ }));
  expect(screen.queryByRole("button", { name: "Close key details" })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /API Keys/ }));
  await userEvent.click(screen.getByRole("button", { name: /Active Key/ }));
  await userEvent.click(screen.getByRole("button", { name: "Close key details" }));
  expect(screen.queryByRole("button", { name: "Close key details" })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /API Keys/ }));
  await userEvent.click(screen.getByRole("button", { name: /Agents/ }));
  expect(screen.getByRole("button", { name: /Create your first agent/ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Agents/ }));
  expect(screen.queryByRole("button", { name: /Create your first agent/ })).not.toBeInTheDocument();

  const layerGroup = screen.getByRole("group", { name: "Map layers" });
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Organization/ }));
  expect(screen.getByText("No organization yet")).toBeInTheDocument();
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Organization/ }));
  expect(screen.queryByText("No organization yet")).not.toBeInTheDocument();
});

test("supports global cross-layer search across members, sandboxes, and API keys", async () => {
  const org: Org = {
    id: "org-1",
    kind: "standard",
    name: "Acme Studio",
    createdBy: "u-1",
    createdAt: 1700000000,
    status: "active",
  };
  const sandbox: Org = {
    id: "sbx-1",
    kind: "sandbox",
    name: "Staging",
    createdBy: "u-1",
    createdAt: 1700000000,
    expiresAt: Math.floor(Date.now() / 1000) + 86400 * 10,
    status: "active",
  };
  const members: OrgMember[] = [
    {
      id: "u-1",
      orgId: "org-1",
      name: "Ada Lovelace",
      admin: true,
      status: "active",
      createdAt: 1700000000,
    },
    {
      id: "u-2",
      orgId: "org-1",
      name: "Hana Takahashi",
      admin: false,
      status: "active",
      createdAt: 1700000010,
    },
    {
      id: "u-rev",
      orgId: "org-1",
      name: "Jules Moreau",
      admin: false,
      status: "revoked",
      createdAt: 1700000020,
      revokedAt: 1700005000,
    },
  ];

  mocks.searchDirectory
    .mockResolvedValueOnce({ ok: true, data: [{ id: "u-2", name: "Hana Takahashi" }] })
    .mockResolvedValueOnce({ ok: false, code: "unknown" })
    .mockResolvedValue({ ok: true, data: [] });

  render(
    <MemoryRouter>
      <ProfileMap
        userId="u-1"
        userOrgId="org-1"
        userName="Ada Lovelace"
        keys={[
          makeKey({ id: "k1", name: "Local CLI", scopes: ["key:read"] }),
          makeKey({ id: "k2", name: "Old Deploy", status: "revoked", revokedAt: 1750000000 }),
        ]}
        orgs={[org, sandbox]}
        members={members}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  const layerGroup = screen.getByRole("group", { name: "Map layers" });
  const searchInput = screen.getByRole("searchbox", {
    name: "Search API keys, members, agents, or sandboxes",
  });

  // Submitting empty search is a no-op
  fireEvent.submit(searchInput.closest("form") as HTMLFormElement);

  // Starting on API Keys layer, searching "Hana" auto-switches to Organization layer and spotlights Hana
  await userEvent.type(searchInput, "Hana");
  await new Promise((r) => setTimeout(r, 240));
  expect(mocks.searchDirectory).toHaveBeenCalledWith("org-1", "Hana");
  expect(within(layerGroup).getByRole("button", { name: /Organization/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("button", { name: /Hana Takahashi/ })).toHaveAttribute(
    "data-search",
    "match",
  );

  // Pressing Enter opens Hana's docked inspector
  fireEvent.submit(searchInput.closest("form") as HTMLFormElement);
  expect(screen.getByRole("complementary", { name: "Hana Takahashi" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close member details" }));

  // Searching a revoked member auto-enables Show revoked
  await userEvent.clear(searchInput);
  await userEvent.type(searchInput, "Jules");
  await new Promise((r) => setTimeout(r, 240));
  expect(screen.getByRole("button", { name: /Jules Moreau/ })).toHaveAttribute(
    "data-search",
    "match",
  );

  // Searching a sandbox highlights it and Enter opens SandboxDialog
  await userEvent.clear(searchInput);
  await userEvent.type(searchInput, "Staging");
  expect(screen.getByRole("button", { name: /Staging/ })).toHaveAttribute("data-search", "match");
  fireEvent.submit(searchInput.closest("form") as HTMLFormElement);
  expect(screen.getByRole("complementary", { name: "Staging" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close sandbox details" }));

  // Searching an active API key from Organization layer auto-switches to API Keys
  await userEvent.clear(searchInput);
  await userEvent.type(searchInput, "Local CLI");
  expect(screen.getByRole("button", { name: /Local CLI/ })).toHaveAttribute("data-search", "match");

  // Searching an inactive API key auto-enables Show inactive
  await userEvent.clear(searchInput);
  await userEvent.type(searchInput, "Old Deploy");
  expect(within(layerGroup).getByRole("button", { name: /API Keys/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("button", { name: /Old Deploy/ })).toHaveAttribute(
    "data-search",
    "match",
  );
  fireEvent.submit(searchInput.closest("form") as HTMLFormElement);
  expect(screen.getByRole("complementary", { name: "Old Deploy" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close key details" }));

  // No matches on both layers + Clear search
  await userEvent.clear(searchInput);
  await userEvent.type(searchInput, "zzz");
  expect(await screen.findByText("No matches")).toBeInTheDocument();
  fireEvent.submit(searchInput.closest("form") as HTMLFormElement);
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Organization/ }));
  fireEvent.submit(searchInput.closest("form") as HTMLFormElement);
  await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(searchInput).toHaveValue("");
});

test("manages docked org/member inspector, sandboxes, New menu, and layer selection", async () => {
  const org: Org = {
    id: "org-1",
    kind: "standard",
    name: "Acme Studio",
    createdBy: "u-1",
    createdAt: 1700000000,
    status: "active",
  };
  const sandbox: Org = {
    id: "sbx-1",
    kind: "sandbox",
    name: "Staging",
    createdBy: "u-1",
    createdAt: 1700000000,
    expiresAt: Math.floor(Date.now() / 1000) + 86400 * 10,
    status: "active",
  };
  const members: OrgMember[] = [
    {
      id: "u-1",
      orgId: "org-1",
      name: "Ada Lovelace",
      admin: true,
      status: "active",
      createdAt: 1700000000,
    },
    {
      id: "u-2",
      orgId: "org-1",
      name: "Hana Takahashi",
      admin: false,
      status: "active",
      createdAt: 1700000010,
    },
    {
      id: "u-rev",
      orgId: "org-1",
      name: "Jules Moreau",
      admin: false,
      status: "revoked",
      createdAt: 1700000020,
      revokedAt: 1700005000,
    },
    ...Array.from({ length: 16 }, (_, i) => ({
      id: `u-extra-${i}`,
      orgId: "org-1",
      name: `Scout ${i}`,
      admin: false,
      status: "active" as const,
      createdAt: 1700000100 + i,
    })),
  ];

  const onOrgUpdated = rs.fn();
  const onSandboxCreated = rs.fn();
  const onSandboxDeleted = rs.fn();
  const onMemberUpdated = rs.fn();

  mocks.createSandbox.mockResolvedValueOnce({
    ok: true,
    data: { ...sandbox, id: "sbx-2", name: "Preview" },
  });
  mocks.renameOrg
    .mockResolvedValueOnce({ ok: true, data: { ...org, name: "Acme Labs" } })
    .mockResolvedValueOnce({ ok: true, data: { ...sandbox, name: "Staging 2" } });
  mocks.deleteSandbox.mockResolvedValueOnce({
    ok: true,
    data: { ...sandbox, status: "deleted" },
  });
  mocks.setMemberAdmin.mockResolvedValueOnce({
    ok: true,
    data: { ...members[1], admin: true },
  });

  const { rerender } = render(
    <MemoryRouter>
      <ProfileMap
        userId="u-1"
        userOrgId="org-1"
        userName="Ada Lovelace"
        keys={[]}
        orgs={[org, sandbox]}
        members={members}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onOrgUpdated={onOrgUpdated}
        onSandboxCreated={onSandboxCreated}
        onSandboxDeleted={onSandboxDeleted}
        onMemberUpdated={onMemberUpdated}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  const layerGroup = screen.getByRole("group", { name: "Map layers" });
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Organization/ }));

  // Toggle Show revoked, open org settings, rename org, promote member
  await userEvent.click(within(layerGroup).getByRole("button", { name: "Show deleted" }));
  expect(screen.getByRole("button", { name: /Jules Moreau/ })).toBeInTheDocument();

  const orgBtn = screen.getByRole("button", { name: "Acme Studio organization settings" });
  await userEvent.click(orgBtn);
  await userEvent.click(screen.getByRole("button", { name: "Rename organization" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onOrgUpdated).toHaveBeenCalledTimes(1);
  await userEvent.click(orgBtn);
  expect(screen.queryByRole("complementary", { name: "Acme Studio" })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /Hana Takahashi/ }));
  await userEvent.click(screen.getByRole("button", { name: "Make admin" }));
  await userEvent.click(screen.getByRole("button", { name: "Make admin" }));
  expect(onMemberUpdated).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "Close member details" }));

  // Open New menu, dismiss on outside click, then open + New API key and + New sandbox
  const newMenuBtn = screen.getByRole("button", { name: /^New/ });
  await userEvent.click(newMenuBtn);
  expect(screen.getByRole("menuitem", { name: "+ New API key" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("main").closest(".profile-stage") as HTMLElement);
  expect(screen.queryByRole("menuitem", { name: "+ New API key" })).not.toBeInTheDocument();

  await userEvent.click(newMenuBtn);
  await userEvent.click(screen.getByRole("menuitem", { name: "+ New API key" }));
  expect(screen.getByRole("dialog", { name: "Create API key" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close create API key dialog" }));

  // Create, rename, and delete sandbox via top-bar New menu
  await userEvent.click(newMenuBtn);
  await userEvent.click(screen.getByRole("menuitem", { name: "+ New sandbox" }));
  await userEvent.type(screen.getByLabelText("Sandbox name"), "Preview");
  await userEvent.click(screen.getByRole("button", { name: "Create sandbox" }));
  expect(onSandboxCreated).toHaveBeenCalledTimes(1);

  await userEvent.click(screen.getByRole("button", { name: /Staging/ }));
  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onOrgUpdated).toHaveBeenCalledTimes(2);
  await userEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
  await userEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
  expect(onSandboxDeleted).toHaveBeenCalledTimes(1);

  // Toggling Organization off while a member is selected clears selection
  await userEvent.click(screen.getByRole("button", { name: /Hana Takahashi/ }));
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Organization/ }));
  expect(screen.queryByRole("complementary", { name: "Hana Takahashi" })).not.toBeInTheDocument();

  // Toggling API Keys on and off with no key selected
  await userEvent.click(within(layerGroup).getByRole("button", { name: /API Keys/ }));
  await userEvent.click(within(layerGroup).getByRole("button", { name: /API Keys/ }));

  // Rerendering when selected member disappears closes cleanly
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Organization/ }));
  await userEvent.click(screen.getByRole("button", { name: /Hana Takahashi/ }));
  rerender(
    <MemoryRouter>
      <ProfileMap
        userId="u-1"
        userOrgId="org-1"
        userName="Ada Lovelace"
        keys={[]}
        orgs={[org]}
        members={[members[0] as OrgMember]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("complementary", { name: "Hana Takahashi" })).not.toBeInTheDocument();
});

test("cancels stale directory search and closes disappeared sandbox dialog", async () => {
  const org: Org = {
    id: "org-1",
    kind: "standard",
    name: "Acme Studio",
    createdBy: "u-1",
    createdAt: 1700000000,
    status: "active",
  };
  const sandbox: Org = {
    id: "sbx-1",
    kind: "sandbox",
    name: "Temp",
    createdBy: "u-1",
    createdAt: 1700000000,
    expiresAt: Math.floor(Date.now() / 1000) + 86400 * 3,
    status: "active",
  };
  let resolveSearch!: (val: { ok: true; data: { id: string; name: string }[] }) => void;
  mocks.searchDirectory.mockReturnValueOnce(
    new Promise((r) => {
      resolveSearch = r;
    }),
  );

  const { rerender } = render(
    <MemoryRouter>
      <ProfileMap
        userId="u-1"
        userOrgId="org-1"
        userName="Ada"
        keys={[]}
        orgs={[org, sandbox]}
        members={[]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  const searchInput = screen.getByRole("searchbox", {
    name: "Search API keys, members, agents, or sandboxes",
  });
  await userEvent.type(searchInput, "Te");
  await new Promise((r) => setTimeout(r, 220));
  const layerGroup = screen.getByRole("group", { name: "Map layers" });
  expect(within(layerGroup).getByRole("button", { name: /Organization/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Clearing search without selecting anything restores the initial API Keys layer
  await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
  await act(async () => resolveSearch({ ok: true, data: [] }));
  expect(within(layerGroup).getByRole("button", { name: /API Keys/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(within(layerGroup).getByRole("button", { name: /Organization/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  // Manually open Organization layer to verify sandbox disappears cleanly on rerender
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Organization/ }));
  await userEvent.click(screen.getByRole("button", { name: /Temp/ }));
  expect(screen.getByRole("complementary", { name: "Temp" })).toBeInTheDocument();

  rerender(
    <MemoryRouter>
      <ProfileMap
        userId="u-1"
        userOrgId="org-1"
        userName="Ada"
        keys={[]}
        orgs={[org]}
        members={[]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("complementary", { name: "Temp" })).not.toBeInTheDocument();
});

test("clickable Show inactive keys, New API key, and attached account logout dropdown work", async () => {
  const onLogout = rs.fn();
  const { container } = render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={[makeKey({ name: "Expired Key", status: "expired" })]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={onLogout}
      />
    </MemoryRouter>,
  );

  // Account button in top bar opens attached dropdown with Log out, and outside click closes it
  const accountBtn = screen.getByRole("button", { name: "Ada" });
  await userEvent.click(accountBtn);
  expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();

  fireEvent.click(container.querySelector(".profile-stage") as HTMLElement);
  expect(screen.queryByRole("menuitem", { name: "Sign out" })).not.toBeInTheDocument();

  // Clicking Sign out calls onLogout and closes menu
  await userEvent.click(accountBtn);
  await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
  expect(onLogout).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("menuitem", { name: "Sign out" })).not.toBeInTheDocument();

  // New API key button next to Show inactive keys opens CreateKeyDialog
  await userEvent.click(screen.getByRole("button", { name: /^New/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "+ New API key" }));
  expect(screen.getByRole("dialog", { name: "Create API key" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close create API key dialog" }));

  await userEvent.click(screen.getByRole("button", { name: /Show inactive keys/ }));
  expect(screen.getByRole("button", { name: /Expired Key/ })).toBeInTheDocument();
});

test("creating a key via the map + New API key pin calls onKeyCreated and selects the new pin", async () => {
  const created: CreatedApiKey = {
    ...makeKey({ id: "new-1", name: "Build Runner" }),
    token: "susu_key_secret",
  };
  mocks.createKey.mockResolvedValue({ ok: true, data: created });
  const onKeyCreated = rs.fn();

  const { container } = render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={[makeKey({ id: "existing-1", name: "Existing Key" })]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={onKeyCreated}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  expect(container.querySelectorAll(".profile-soot-sprite").length).toBeGreaterThanOrEqual(4);
  await userEvent.click(screen.getByRole("button", { name: /^New/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "+ New API key" }));
  await userEvent.type(screen.getByLabelText("Key name"), "Build Runner");
  await userEvent.click(
    screen.getByRole("dialog").querySelector("button[type='submit']") as HTMLButtonElement,
  );

  expect(onKeyCreated).toHaveBeenCalledWith(created);
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /API Keys/ })).toHaveAttribute("aria-pressed", "true");
});

test("closes the create dialog and discards the secret token when the session ends", async () => {
  const created: CreatedApiKey = {
    ...makeKey({ id: "new-1", name: "Build Runner" }),
    token: "susu_key_secret",
  };
  mocks.createKey.mockResolvedValue({ ok: true, data: created });

  const props = {
    userName: "Ada",
    keys: [makeKey({ id: "existing-1", name: "Existing Key" })],
    initialPalette: "sumi" as const,
    createMap: () => makeFakeMap(),
    onKeyCreated: rs.fn(),
    onKeyUpdated: rs.fn(),
    onUnauthenticated: rs.fn(),
    onLogout: rs.fn(),
  };

  const { rerender } = render(
    <MemoryRouter>
      <ProfileMap {...props} status="ready" />
    </MemoryRouter>,
  );

  await userEvent.click(screen.getByRole("button", { name: /^New/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "+ New API key" }));
  await userEvent.type(screen.getByLabelText("Key name"), "Build Runner");
  await userEvent.click(
    screen.getByRole("dialog").querySelector("button[type='submit']") as HTMLButtonElement,
  );
  expect(screen.getByText("susu_key_secret")).toBeInTheDocument();

  rerender(
    <MemoryRouter>
      <ProfileMap {...props} status="signed_out" />
    </MemoryRouter>,
  );

  expect(screen.queryByText("susu_key_secret")).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "API key created" })).not.toBeInTheDocument();
});

test("renders a pin for every key even when there are more keys than map land slots", () => {
  const manyKeys = Array.from({ length: 120 }, (_, i) =>
    makeKey({ id: `key-${i}`, name: `Bulk Key ${i}` }),
  );

  render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={manyKeys}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  expect(screen.getAllByRole("button", { name: /Bulk Key \d+/ })).toHaveLength(120);
});

test("connects Agents layer and global search to AgentHouse with deep-link and create dialog", async () => {
  const org: Org = {
    id: "org-1",
    kind: "standard",
    name: "Acme Studio",
    createdBy: "u-1",
    createdAt: 1700000000,
    status: "active",
  };
  const sandbox: Org = {
    id: "sbx-1",
    kind: "sandbox",
    name: "Staging",
    createdBy: "u-1",
    createdAt: 1700000000,
    expiresAt: Math.floor(Date.now() / 1000) + 86400 * 10,
    status: "active",
  };
  const me: OrgMember = {
    id: "u-1",
    orgId: "org-1",
    name: "Ada",
    admin: true,
    status: "active",
    createdAt: 1700000000,
  };
  const activeAgent = makeAgent({
    id: "ag-1",
    name: "Claude Code",
    scopes: ["agent:read"],
    appScopes: [],
    labels: ["cli"],
  });
  const sandboxedAgent = makeAgent({
    id: "ag-2",
    name: "Staging Runner",
    sandboxId: "sbx-1",
    scopes: ["agent:read"],
    appScopes: ["pages:read"],
  });
  const revokedAgent = makeAgent({
    id: "ag-rev",
    name: "Old Bot",
    status: "revoked",
    revokedAt: 1700005000,
    picture: undefined,
  });

  const onAgentCreated = rs.fn();
  const onEnterHouse = rs.fn();
  const created: CreatedAgent = {
    agent: makeAgent({ id: "ag-new", name: "Docs Helper" }),
    key: { id: "k-ag-new", token: "susu_ag_tok", scopes: ["agent:read"], expiresAt: 1800000000 },
  };
  mocks.createAgent.mockResolvedValueOnce({ ok: true, data: created });

  render(
    <MemoryRouter>
      <ProfileMap
        userId="u-1"
        userOrgId="org-1"
        userName="Ada"
        keys={[]}
        agents={[activeAgent, sandboxedAgent, revokedAgent]}
        orgs={[org, sandbox]}
        members={[me]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onAgentCreated={onAgentCreated}
        onEnterHouse={onEnterHouse}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  const layerGroup = screen.getByRole("group", { name: "Map layers" });
  const searchInput = screen.getByRole("searchbox", {
    name: "Search API keys, members, agents, or sandboxes",
  });

  // Cross-layer search for an agent activates Agents layer, shows "In your house" strip, and Enter calls onEnterHouse
  await userEvent.type(searchInput, "Claude");
  expect(within(layerGroup).getByRole("button", { name: /Agents/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("region", { name: "Matching agents" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Ada's Agents/ })).toHaveAttribute(
    "data-search",
    "match",
  );
  fireEvent.submit(searchInput.closest("form") as HTMLFormElement);
  expect(onEnterHouse).toHaveBeenLastCalledWith("ag-1");

  // Search for a sandboxed agent and click its search pill -> calls onEnterHouse with ag-2
  await userEvent.clear(searchInput);
  await userEvent.type(searchInput, "Staging Runner");
  await userEvent.click(
    within(screen.getByRole("region", { name: "Matching agents" })).getByRole("button", {
      name: /Staging Runner/,
    }),
  );
  expect(onEnterHouse).toHaveBeenLastCalledWith("ag-2");

  // Search for a revoked agent -> pill shows Revoked; no-match search dims House landmark
  await userEvent.clear(searchInput);
  await userEvent.type(searchInput, "Old Bot");
  expect(
    within(screen.getByRole("region", { name: "Matching agents" })).getByText("Deleted"),
  ).toBeInTheDocument();

  await userEvent.clear(searchInput);
  await userEvent.click(
    within(layerGroup).getByRole("button", {
      name: /Agents/,
    }),
  );
  await userEvent.type(searchInput, "nomatchxyz");
  expect(screen.getByRole("button", { name: /Ada's Agents/ })).toHaveAttribute(
    "data-search",
    "dimmed",
  );
  await userEvent.click(screen.getByRole("button", { name: "Clear search" }));

  // Enter house from Map Legend sub-button, Account menu, Susu Harbor, and Demo YOU inspector
  await userEvent.click(screen.getByRole("button", { name: "Manage agents →" }));
  expect(onEnterHouse).toHaveBeenLastCalledWith(null);

  await userEvent.click(screen.getByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Agents" }));
  expect(onEnterHouse).toHaveBeenLastCalledWith(null);

  await userEvent.click(screen.getByRole("button", { name: "Ada profile" }));
  await userEvent.click(
    within(screen.getByRole("complementary", { name: "Profile details" })).getByRole("button", {
      name: "Manage agents →",
    }),
  );
  expect(onEnterHouse).toHaveBeenLastCalledWith(null);

  await userEvent.click(
    within(layerGroup).getByRole("button", {
      name: /Organization/,
    }),
  );
  await userEvent.click(screen.getByRole("button", { name: /Ada, Admin/ }));
  await userEvent.click(
    within(screen.getByRole("complementary", { name: "Ada" })).getByRole("button", {
      name: "Manage agents →",
    }),
  );
  expect(onEnterHouse).toHaveBeenLastCalledWith(null);

  // Enter on search when Agents layer is off still jumps to a matched agent
  await userEvent.clear(searchInput);
  await userEvent.type(searchInput, "Claude");
  await userEvent.click(
    within(layerGroup).getByRole("button", {
      name: /Agents/,
    }),
  );
  fireEvent.submit(searchInput.closest("form") as HTMLFormElement);
  expect(onEnterHouse).toHaveBeenLastCalledWith("ag-1");

  // Create a new agent via toolbar New menu
  await userEvent.click(screen.getByRole("button", { name: /^New/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "+ New agent" }));
  await userEvent.click(screen.getByRole("button", { name: "Customize" }));
  await userEvent.clear(screen.getByLabelText("Agent name"));
  await userEvent.type(screen.getByLabelText("Agent name"), "Docs Helper");
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(onAgentCreated).toHaveBeenCalledWith(created);
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
});

test("shows agent empty-state CTA for zero agents and supports House landmark with only revoked agents", async () => {
  const onEnterHouse = rs.fn();
  const { rerender } = render(
    <MemoryRouter>
      <ProfileMap
        userName={null}
        keys={[]}
        agents={[]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onEnterHouse={onEnterHouse}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  const layerGroup = screen.getByRole("group", { name: "Map layers" });
  await userEvent.click(within(layerGroup).getByRole("button", { name: /API Keys/ }));
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Agents/ }));

  await userEvent.click(screen.getByRole("button", { name: /Create your first agent/ }));
  expect(screen.getByRole("dialog", { name: "New agent" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close new agent dialog" }));

  rerender(
    <MemoryRouter>
      <ProfileMap
        userName={null}
        keys={[]}
        agents={[
          makeAgent({ id: "ag-rev", name: "Retired Bot", status: "revoked", picture: undefined }),
        ]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onEnterHouse={onEnterHouse}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  await userEvent.click(screen.getByRole("button", { name: /Your Agents/ }));
  expect(onEnterHouse).toHaveBeenCalledWith(null);
});

test("supports userPicture in toolbar, Edit profile from account menu, and OrgInspector onEditProfile", async () => {
  const onProfileUpdated = rs.fn();
  render(
    <MemoryRouter>
      <ProfileMap
        userId="u-1"
        userOrgId="org-1"
        userName="Ada"
        userEmail="ada@example.com"
        userPicture="monogram:vermilion:AD"
        keys={[]}
        agents={[]}
        orgs={[
          {
            id: "org-1",
            kind: "standard",
            name: "Acme",
            createdBy: "u-1",
            createdAt: 1700000000,
            status: "active",
          },
        ]}
        members={[
          {
            id: "u-1",
            orgId: "org-1",
            name: "Ada",
            picture: "monogram:vermilion:AD",
            admin: true,
            status: "active",
            createdAt: 1700000000,
          },
        ]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onProfileUpdated={onProfileUpdated}
        onEnterHouse={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Edit profile" }));
  expect(screen.getByRole("complementary", { name: "Profile details" })).toBeInTheDocument();
  expect(screen.getByLabelText("Display name")).toHaveValue("Ada");
  await userEvent.click(screen.getByRole("button", { name: "Close details" }));

  await userEvent.click(
    within(screen.getByRole("group", { name: "Map layers" })).getByRole("button", {
      name: /Organization/,
    }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Ada, Admin" }));
  await userEvent.click(screen.getByRole("button", { name: "Edit profile" }));
  expect(screen.getByRole("complementary", { name: "Profile details" })).toBeInTheDocument();
});
