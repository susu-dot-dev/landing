import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import type { Agent, CreatedAgent } from "@/lib/agents";
import type { ApiKey, CreatedApiKey } from "@/lib/keys";
import type { Org, OrgMember } from "@/lib/orgs";
import type { fetchSession, logout, SessionInfo } from "@/lib/session";
import { Profile } from "./Profile";

const mocks = rs.hoisted(() => ({
  fetchSession: rs.fn<typeof fetchSession>(),
  logout: rs.fn<typeof logout>(),
  listKeys: rs.fn(),
  createKey: rs.fn(),
  renameKey: rs.fn(),
  revokeKey: rs.fn(),
  listOrgs: rs.fn(),
  listMembers: rs.fn(),
  searchDirectory: rs.fn(),
  createSandbox: rs.fn(),
  renameOrg: rs.fn(),
  deleteSandbox: rs.fn(),
  setMemberAdmin: rs.fn(),
  revokeMember: rs.fn(),
  listAllAgents: rs.fn(),
  createAgent: rs.fn(),
  updateAgent: rs.fn(),
  revokeAgent: rs.fn(),
  login: rs.fn(),
  updateProfile: rs.fn(),
}));

rs.mock("@/lib/profile", () => ({
  PROFILE_ERROR_MESSAGES: {
    unauthenticated: "Your session ended.",
    invalid_name: "Invalid name.",
    invalid_picture: "Invalid picture.",
    unknown: "Something went wrong.",
  },
  isValidName: (name: string) => name.trim().length > 0 && name.trim().length <= 128,
  normalizeName: (name: string) => name.normalize("NFC").trim(),
  updateProfile: mocks.updateProfile,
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
  listAllAgents: mocks.listAllAgents,
  createAgent: mocks.createAgent,
  updateAgent: mocks.updateAgent,
  revokeAgent: mocks.revokeAgent,
}));

rs.mock("@/lib/orgs", () => ({
  ORG_ERROR_MESSAGES: {
    unauthenticated: "Your session ended.",
    unknown: "Something went wrong.",
  },
  isValidOrgName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  listOrgs: mocks.listOrgs,
  listMembers: mocks.listMembers,
  searchDirectory: mocks.searchDirectory,
  createSandbox: mocks.createSandbox,
  renameOrg: mocks.renameOrg,
  deleteSandbox: mocks.deleteSandbox,
  setMemberAdmin: mocks.setMemberAdmin,
  revokeMember: mocks.revokeMember,
}));

rs.mock("@/lib/session", () => ({
  fetchSession: mocks.fetchSession,
  logout: mocks.logout,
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
    unavailable: "API key management isn't available right now.",
    network: "Can't reach the server.",
    unknown: "Something went wrong.",
  },
  isValidKeyName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  listKeys: mocks.listKeys,
  createKey: mocks.createKey,
  renameKey: mocks.renameKey,
  revokeKey: mocks.revokeKey,
}));

rs.mock("@/lib/login", () => ({
  login: mocks.login,
}));

const SESSION: SessionInfo = {
  userId: "u-1",
  orgId: "org-1",
  name: "Ada",
  email: "ada@example.com",
  emailVerified: false,
  picture: null,
};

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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mocks.fetchSession.mockReset();
  mocks.logout.mockReset();
  mocks.listKeys.mockReset();
  mocks.createKey.mockReset();
  mocks.renameKey.mockReset();
  mocks.revokeKey.mockReset();
  mocks.listOrgs.mockReset();
  mocks.listMembers.mockReset();
  mocks.searchDirectory.mockReset();
  mocks.createSandbox.mockReset();
  mocks.renameOrg.mockReset();
  mocks.deleteSandbox.mockReset();
  mocks.setMemberAdmin.mockReset();
  mocks.revokeMember.mockReset();
  mocks.listAllAgents.mockReset();
  mocks.createAgent.mockReset();
  mocks.updateAgent.mockReset();
  mocks.revokeAgent.mockReset();
  mocks.login.mockReset();
  mocks.listOrgs.mockResolvedValue({ ok: true, data: { orgs: [] } });
  mocks.listMembers.mockResolvedValue({ ok: true, data: { members: [] } });
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [] });
});

test("draws the map immediately while loading, prompts passkey sign-in when unauthenticated, and loads profile after sign-in", async () => {
  const sessionDeferred = deferred<SessionInfo | null>();
  mocks.fetchSession.mockReturnValueOnce(sessionDeferred.promise);
  mocks.login.mockResolvedValue({ ok: false, code: "cancelled" });

  const { container } = render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  // Map canvas renders immediately with no jarring full-screen checking popup
  expect(container.querySelector(".profile-map-canvas")).toBeInTheDocument();
  expect(screen.queryByText("Checking your sign-in status…")).not.toBeInTheDocument();

  await act(async () => sessionDeferred.resolve(null));

  expect(await screen.findByRole("dialog", { name: "Sign in to susu.dev" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Close sign in dialog" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await userEvent.click(
    screen.getByRole("button", { name: "Have an invitation? Create an account" }),
  );
  expect(screen.getByRole("dialog", { name: "Welcome to susu.dev" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close registration dialog" }));

  mocks.login.mockResolvedValueOnce({ ok: true });
  mocks.fetchSession.mockResolvedValueOnce(SESSION);
  mocks.listKeys.mockResolvedValueOnce({ ok: true, data: { keys: [makeKey()] } });

  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

  expect(await screen.findByRole("button", { name: /Laptop CLI/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Ada profile" })).toBeInTheDocument();
});

test("handles unauthenticated response from listKeys by returning to sign-in", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listKeys.mockResolvedValue({ ok: false, code: "unauthenticated" });
  mocks.login.mockResolvedValue({ ok: false, code: "cancelled" });

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  expect(await screen.findByRole("dialog", { name: "Sign in to susu.dev" })).toBeInTheDocument();
});

test("follows the pagination cursor so keys beyond the first page are loaded", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listKeys
    .mockResolvedValueOnce({
      ok: true,
      data: { keys: [makeKey({ id: "key-1", name: "First page key" })], next: "cur_2" },
    })
    .mockResolvedValueOnce({
      ok: true,
      data: { keys: [makeKey({ id: "key-2", name: "Second page key" })] },
    });

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  expect(await screen.findByRole("button", { name: /Second page key/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /First page key/ })).toBeInTheDocument();
  expect(mocks.listKeys).toHaveBeenNthCalledWith(1, undefined);
  expect(mocks.listKeys).toHaveBeenNthCalledWith(2, { cursor: "cur_2" });
});

test("shows error overlay over the map and retries loading keys on transient failure", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listKeys.mockResolvedValueOnce({ ok: false, code: "network" });

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server.");

  mocks.listKeys.mockResolvedValueOnce({ ok: true, data: { keys: [makeKey()] } });
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(await screen.findByRole("button", { name: /Laptop CLI/ })).toBeInTheDocument();
});

test("creates, updates, and handles mid-session unauthenticated errors on ProfileMap", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listKeys.mockResolvedValue({
    ok: true,
    data: { keys: [makeKey({ id: "k1", name: "First Key" })] },
  });

  const created: CreatedApiKey = {
    ...makeKey({ id: "k2", name: "Second Key" }),
    token: "susu_key_abc",
  };
  mocks.createKey.mockResolvedValue({ ok: true, data: created });
  mocks.renameKey.mockResolvedValue({ ok: true, data: makeKey({ id: "k1", name: "Renamed Key" }) });
  mocks.login.mockResolvedValue({ ok: false, code: "cancelled" });

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  expect(await screen.findByRole("button", { name: /First Key/ })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /^New/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "+ New API key" }));
  await userEvent.type(screen.getByLabelText("Key name"), "Second Key");
  await userEvent.click(
    screen.getByRole("dialog").querySelector("button[type='submit']") as HTMLButtonElement,
  );
  await waitFor(() => expect(screen.getByText("susu_key_abc")).toBeInTheDocument());
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByRole("button", { name: /Second Key/ })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /First Key/ }));
  const inspector = screen.getByRole("complementary", { name: "First Key" });
  await userEvent.click(within(inspector).getByRole("button", { name: "Rename" }));
  const input = within(inspector).getByLabelText("Key name");
  await userEvent.clear(input);
  await userEvent.type(input, "Renamed Key");
  await userEvent.click(within(inspector).getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("button", { name: /Renamed Key/ })).toBeInTheDocument();

  mocks.revokeKey.mockResolvedValue({ ok: false, code: "unauthenticated" });
  await userEvent.click(within(inspector).getByRole("button", { name: "Delete key" }));
  await userEvent.click(within(inspector).getByRole("button", { name: "Delete key" }));
  expect(await screen.findByRole("dialog", { name: "Sign in to susu.dev" })).toBeInTheDocument();
});

test("ignores async completion after unmount", async () => {
  const sessionDeferred = deferred<SessionInfo | null>();
  const keysDeferred = deferred<{ ok: true; data: { keys: ApiKey[] } }>();
  mocks.fetchSession.mockReturnValueOnce(sessionDeferred.promise);

  const first = render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );
  first.unmount();
  await act(async () => sessionDeferred.resolve(null));

  mocks.fetchSession.mockResolvedValueOnce(SESSION);
  mocks.listKeys.mockReturnValueOnce(keysDeferred.promise);

  const second = render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );
  await waitFor(() => expect(mocks.listKeys).toHaveBeenCalledTimes(1));
  second.unmount();
  await act(async () => keysDeferred.resolve({ ok: true, data: { keys: [] } }));
});

test("logging out from the account dropdown calls logout and shows signed-out screen", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [makeKey()] } });
  mocks.logout.mockResolvedValueOnce(true);

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  await userEvent.click(await screen.findByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));

  expect(mocks.logout).toHaveBeenCalledTimes(1);
  expect(
    await screen.findByRole("heading", { level: 1, name: "Sign in to susu.dev" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("ignores logout completion after unmount", async () => {
  const logoutDeferred = deferred<boolean>();
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [] } });
  mocks.logout.mockReturnValueOnce(logoutDeferred.promise);

  const view = render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  await userEvent.click(await screen.findByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
  view.unmount();
  await act(async () => logoutDeferred.resolve(true));
});

test("keeps the profile signed in and shows an alert when logout fails", async () => {
  const logoutDeferred = deferred<boolean>();
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [makeKey()] } });
  mocks.logout.mockReturnValueOnce(logoutDeferred.promise);

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  // First click starts logout; a second click while in-flight is ignored.
  await userEvent.click(await screen.findByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
  await userEvent.click(screen.getByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
  expect(mocks.logout).toHaveBeenCalledTimes(1);

  await act(async () => logoutDeferred.resolve(false));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Couldn't sign out. Please try again.",
  );
  expect(screen.getByRole("button", { name: "Ada" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 1, name: "Sign in to susu.dev" })).toBeNull();
});

test("loads paginated orgs and members, zooms into org space, and updates orgs, sandboxes, and members", async () => {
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
  const colleague: OrgMember = {
    id: "u-2",
    orgId: "org-1",
    name: "Hana Takahashi",
    admin: false,
    status: "active",
    createdAt: 1700000010,
  };

  mocks.fetchSession.mockResolvedValue({ ...SESSION, orgId: "" });
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [] } });
  mocks.listOrgs
    .mockResolvedValueOnce({ ok: true, data: { orgs: [org], next: "o_2" } })
    .mockResolvedValueOnce({ ok: true, data: { orgs: [sandbox] } });
  mocks.listMembers
    .mockResolvedValueOnce({ ok: true, data: { members: [me], next: "m_2" } })
    .mockResolvedValueOnce({ ok: true, data: { members: [colleague] } });
  mocks.createSandbox.mockResolvedValueOnce({
    ok: true,
    data: { ...sandbox, id: "sbx-2", name: "Preview" },
  });
  mocks.deleteSandbox.mockResolvedValueOnce({ ok: true, data: { ...sandbox, status: "deleted" } });
  mocks.renameOrg.mockResolvedValueOnce({ ok: true, data: { ...org, name: "Acme Labs" } });
  mocks.setMemberAdmin.mockResolvedValueOnce({ ok: true, data: { ...colleague, admin: true } });

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  const layerGroup = await screen.findByRole("group", { name: "Map layers" });
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Organization/ }));

  // Create and delete sandbox via top-bar New menu
  await userEvent.click(screen.getByRole("button", { name: /^New/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "+ New sandbox" }));
  await userEvent.type(screen.getByLabelText("Sandbox name"), "Preview");
  await userEvent.click(screen.getByRole("button", { name: "Create sandbox" }));
  expect(await screen.findByRole("button", { name: /Preview/ })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /Staging/ }));
  await userEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
  await userEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: /Staging/ })).not.toBeInTheDocument(),
  );

  // Rename org and promote member via docked inspector
  await userEvent.click(screen.getByRole("button", { name: "Acme Studio organization settings" }));
  await userEvent.click(screen.getByRole("button", { name: "Rename organization" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(
    await screen.findByRole("button", { name: "Acme Labs organization settings" }),
  ).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /Hana Takahashi/ }));
  await userEvent.click(screen.getByRole("button", { name: "Make admin" }));
  await userEvent.click(screen.getByRole("button", { name: "Make admin" }));
  expect(await screen.findByRole("button", { name: "Remove admin" })).toBeInTheDocument();
});

test("gracefully falls back when listOrgs or listMembers fails or unmounts during member load", async () => {
  const org: Org = {
    id: "org-1",
    kind: "standard",
    name: "Acme Studio",
    createdBy: "u-1",
    createdAt: 1700000000,
    status: "active",
  };
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [] } });
  mocks.listOrgs.mockResolvedValueOnce({ ok: false, code: "unavailable" });
  mocks.listAllAgents.mockResolvedValueOnce({ ok: false, code: "unavailable" });

  const first = render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole("button", { name: /Create your first API key/ }),
  ).toBeInTheDocument();
  first.unmount();

  mocks.listOrgs.mockResolvedValueOnce({ ok: true, data: { orgs: [org] } });
  mocks.listMembers.mockResolvedValueOnce({ ok: false, code: "unavailable" });
  const second = render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole("button", { name: /Create your first API key/ }),
  ).toBeInTheDocument();
  second.unmount();

  const membersDef = deferred<{ ok: true; data: { members: OrgMember[] } }>();
  mocks.listOrgs.mockResolvedValueOnce({ ok: true, data: { orgs: [org] } });
  mocks.listMembers.mockReturnValueOnce(membersDef.promise);
  const third = render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );
  await waitFor(() => expect(mocks.listMembers).toHaveBeenCalledTimes(2));
  third.unmount();
  await act(async () => membersDef.resolve({ ok: true, data: { members: [] } }));
});

test("loads, creates, and renames agents on ProfileMap", async () => {
  const existingAgent: Agent = {
    id: "ag-1",
    name: "Claude Code",
    scopes: ["agent:read"],
    appScopes: ["pages:read"],
    status: "active",
    createdAt: 1700000000,
    labels: [],
    picture: "sprite:courier",
  };
  const created: CreatedAgent = {
    agent: {
      ...existingAgent,
      id: "ag-2",
      name: "Docs Bot",
    },
    key: {
      id: "k-ag-2",
      token: "susu_agent_token_123",
      scopes: ["agent:read"],
      expiresAt: 1800000000,
    },
  };

  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [] } });
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [existingAgent] });
  mocks.createAgent.mockResolvedValueOnce({ ok: true, data: created });
  mocks.updateAgent.mockResolvedValueOnce({
    ok: true,
    data: { ...existingAgent, name: "Claude Pro" },
  });

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  const layerGroup = await screen.findByRole("group", { name: "Map layers" });
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Agents/ }));
  expect(screen.getByRole("button", { name: /Ada's Agents/ })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /^New/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "+ New agent" }));
  await userEvent.click(screen.getByRole("button", { name: "Customize" }));
  await userEvent.clear(screen.getByLabelText("Agent name"));
  await userEvent.type(screen.getByLabelText("Agent name"), "Docs Bot");
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  await waitFor(() => expect(screen.getByText("susu_agent_token_123")).toBeInTheDocument());
  await userEvent.click(screen.getByRole("button", { name: "Done" }));

  // Enter agents view to inspect and rename Claude Code
  await userEvent.click(screen.getByRole("button", { name: /Ada's Agents/ }));
  expect(screen.getByRole("button", { name: /Docs Bot/ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Claude Code/ }));
  const agentInspector = screen.getByRole("complementary", { name: "Claude Code" });
  await userEvent.click(within(agentInspector).getByRole("button", { name: "Edit" }));
  const input = within(agentInspector).getByLabelText("Agent name");
  await userEvent.clear(input);
  await userEvent.type(input, "Claude Pro");
  await userEvent.click(within(agentInspector).getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("button", { name: /Claude Pro/ })).toBeInTheDocument();

  // Back to map from AgentHouse
  await userEvent.click(screen.getByRole("button", { name: "← Back to map" }));
  expect(await screen.findByRole("group", { name: "Map layers" })).toBeInTheDocument();

  // Clicking bare stage background on ProfileMap delegates palette cycling to Profile
  const mapStage = document.querySelector(".landing-stage") as HTMLElement;
  const paletteBefore = mapStage.dataset.palette;
  await userEvent.click(mapStage);
  expect(mapStage.dataset.palette).not.toBe(paletteBefore);

  // Searching an agent on ProfileMap and clicking its result pill navigates to /agents?agent=...
  const searchInput = screen.getByRole("searchbox", {
    name: "Search API keys, members, agents, or sandboxes",
  });
  await userEvent.type(searchInput, "Claude");
  await userEvent.click(
    within(screen.getByRole("region", { name: "Matching agents" })).getByRole("button", {
      name: /Claude Pro/,
    }),
  );
  expect(await screen.findByRole("complementary", { name: "Claude Pro" })).toBeInTheDocument();
});

test("opens directly in AgentHouse when routed to /agents, focuses ?agent=, and cycles palette", async () => {
  const agent: Agent = {
    id: "ag-1",
    name: "Claude Code",
    scopes: ["agent:read"],
    appScopes: ["pages:read"],
    status: "active",
    createdAt: 1700000000,
    labels: [],
    picture: "sprite:courier",
  };
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [] } });
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [agent] });

  render(
    <MemoryRouter initialEntries={["/agents?agent=ag-1"]}>
      <Profile />
    </MemoryRouter>,
  );

  expect(await screen.findByText("Ada's Agents")).toBeInTheDocument();
  expect(screen.getByRole("complementary", { name: "Claude Code" })).toBeInTheDocument();

  // Clicking bare stage background cycles palette via Profile's cyclePalette
  const stage = document.querySelector(".landing-stage") as HTMLElement;
  const initialPalette = stage.dataset.palette;
  await userEvent.click(stage);
  expect(stage.dataset.palette).not.toBe(initialPalette);

  // Storage failure during cyclePalette is ignored gracefully
  const setItemSpy = rs.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  await userEvent.click(stage);
  setItemSpy.mockRestore();
});

test("updates profile state and syncs member list across set and clear", async () => {
  mocks.fetchSession.mockResolvedValue({ ...SESSION, picture: "monogram:vermilion:AD" });
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [] } });
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [] });
  mocks.listOrgs.mockResolvedValue({
    ok: true,
    data: {
      orgs: [
        {
          id: "org-1",
          kind: "standard",
          name: "Acme",
          createdBy: "u-1",
          createdAt: 1700000000,
          status: "active",
        },
      ],
    },
  });
  mocks.listMembers.mockResolvedValue({
    ok: true,
    data: {
      members: [
        {
          id: "u-1",
          orgId: "org-1",
          name: "Ada",
          picture: "monogram:vermilion:AD",
          admin: true,
          status: "active",
          createdAt: 1700000000,
        },
        {
          id: "u-2",
          orgId: "org-1",
          name: "Other",
          admin: false,
          status: "active",
          createdAt: 1700000001,
        },
      ],
    },
  });
  mocks.updateProfile.mockResolvedValueOnce({
    ok: true,
    data: {
      id: "u-1",
      orgId: "org-1",
      role: "admin",
      name: "Ada Byron",
      email: "ada@example.com",
      picture: "sprite:sari",
    },
  });
  mocks.updateProfile.mockResolvedValueOnce({
    ok: true,
    data: {
      id: "u-1",
      orgId: "org-1",
      role: "admin",
    },
  });
  mocks.updateProfile.mockResolvedValueOnce({
    ok: true,
    data: {
      id: "u-1",
      orgId: "org-1",
      role: "admin",
      name: "Ada Byron",
      picture: "sprite:blazer",
    },
  });

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  await userEvent.click(await screen.findByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Edit profile" }));
  const nameInput = screen.getByLabelText("Display name");
  await userEvent.clear(nameInput);
  await userEvent.type(nameInput, "Ada Byron");
  await userEvent.click(screen.getByRole("button", { name: "Fumi" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("button", { name: "Ada Byron" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Ada Byron profile" }));
  await userEvent.click(screen.getByRole("button", { name: "Edit profile" }));
  await userEvent.click(screen.getByRole("button", { name: "Fumi" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));

  // Editing from OrgInspector returns to the member inspector on Save.
  await userEvent.click(screen.getByRole("button", { name: "Close details" }));
  await userEvent.click(screen.getByRole("button", { name: /Organization/ }));
  await userEvent.click(screen.getByRole("button", { name: /Member u-1, Admin/ }));
  await userEvent.click(screen.getByRole("button", { name: "Edit profile" }));
  await userEvent.type(screen.getByLabelText("Display name"), "Ada Byron");
  await userEvent.click(screen.getByRole("button", { name: "Fumi" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("complementary", { name: "Ada Byron" })).toBeInTheDocument();

  // Verify AgentHouse receives userPicture when entering agents view.
  await userEvent.click(await screen.findByRole("button", { name: "Manage agents →" }));
  expect(await screen.findByText("Ada Byron's Agents")).toBeInTheDocument();
});
