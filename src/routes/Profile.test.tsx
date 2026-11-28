import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import type { ApiKey, CreatedApiKey } from "@/lib/keys";
import { Profile } from "./Profile";

const mocks = rs.hoisted(() => ({
  fetchSession: rs.fn(),
  fetchUserName: rs.fn(),
  logout: rs.fn(),
  listKeys: rs.fn(),
  createKey: rs.fn(),
  renameKey: rs.fn(),
  revokeKey: rs.fn(),
  login: rs.fn(),
}));

rs.mock("@/lib/session", () => ({
  fetchSession: mocks.fetchSession,
  fetchUserName: mocks.fetchUserName,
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
  mocks.fetchUserName.mockReset();
  mocks.logout.mockReset();
  mocks.listKeys.mockReset();
  mocks.createKey.mockReset();
  mocks.renameKey.mockReset();
  mocks.revokeKey.mockReset();
  mocks.login.mockReset();
});

test("draws the map immediately while loading, prompts passkey sign-in when unauthenticated, and loads profile after sign-in", async () => {
  const sessionDeferred = deferred<{ userId: string; role: string } | null>();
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
  mocks.fetchSession.mockResolvedValueOnce({ userId: "u-1", role: "member" });
  mocks.fetchUserName.mockResolvedValueOnce("Ada");
  mocks.listKeys.mockResolvedValueOnce({ ok: true, data: { keys: [makeKey()] } });

  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

  expect(await screen.findByRole("button", { name: /Laptop CLI/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Ada profile at Susu Harbor" })).toBeInTheDocument();
});

test("handles unauthenticated response from listKeys by returning to sign-in", async () => {
  mocks.fetchSession.mockResolvedValue({ userId: "u-1", role: "member" });
  mocks.fetchUserName.mockResolvedValue("Ada");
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
  mocks.fetchSession.mockResolvedValue({ userId: "u-1", role: "member" });
  mocks.fetchUserName.mockResolvedValue("Ada");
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
  mocks.fetchSession.mockResolvedValue({ userId: "u-1", role: "member" });
  mocks.fetchUserName.mockResolvedValue("Ada");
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
  mocks.fetchSession.mockResolvedValue({ userId: "u-1", role: "member" });
  mocks.fetchUserName.mockResolvedValue("Ada");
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

  await userEvent.click(screen.getByRole("button", { name: "+ New API key" }));
  await userEvent.type(screen.getByLabelText("Key name"), "Second Key");
  await userEvent.click(
    screen.getByRole("dialog").querySelector("button[type='submit']") as HTMLButtonElement,
  );
  await waitFor(() => expect(screen.getByText("susu_key_abc")).toBeInTheDocument());
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByRole("button", { name: /Second Key/ })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /First Key/ }));
  const inspector = screen.getByRole("dialog", { name: "First Key" });
  await userEvent.click(within(inspector).getByRole("button", { name: "Rename" }));
  const input = within(inspector).getByLabelText("Key name");
  await userEvent.clear(input);
  await userEvent.type(input, "Renamed Key");
  await userEvent.click(within(inspector).getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("button", { name: /Renamed Key/ })).toBeInTheDocument();

  mocks.revokeKey.mockResolvedValue({ ok: false, code: "unauthenticated" });
  await userEvent.click(within(inspector).getByRole("button", { name: "Revoke key" }));
  await userEvent.click(within(inspector).getByRole("button", { name: "Revoke key" }));
  expect(await screen.findByRole("dialog", { name: "Sign in to susu.dev" })).toBeInTheDocument();
});

test("ignores async completion after unmount", async () => {
  const sessionDeferred = deferred<{ userId: string; role: string } | null>();
  const keysDeferred = deferred<{ ok: true; data: { keys: ApiKey[] } }>();
  mocks.fetchSession.mockReturnValueOnce(sessionDeferred.promise);

  const first = render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );
  first.unmount();
  await act(async () => sessionDeferred.resolve(null));

  mocks.fetchSession.mockResolvedValueOnce({ userId: "u-1", role: "member" });
  mocks.fetchUserName.mockResolvedValueOnce("Ada");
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
  mocks.fetchSession.mockResolvedValue({ userId: "u-1", role: "member" });
  mocks.fetchUserName.mockResolvedValue("Ada");
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [makeKey()] } });
  mocks.logout.mockResolvedValueOnce(true);

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  await userEvent.click(await screen.findByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Log out" }));

  expect(mocks.logout).toHaveBeenCalledTimes(1);
  expect(
    await screen.findByRole("heading", { level: 1, name: "Sign in to susu.dev" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("ignores logout completion after unmount", async () => {
  const logoutDeferred = deferred<boolean>();
  mocks.fetchSession.mockResolvedValue({ userId: "u-1", role: "member" });
  mocks.fetchUserName.mockResolvedValue("Ada");
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [] } });
  mocks.logout.mockReturnValueOnce(logoutDeferred.promise);

  const view = render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  await userEvent.click(await screen.findByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Log out" }));
  view.unmount();
  await act(async () => logoutDeferred.resolve(true));
});

test("keeps the profile signed in and shows an alert when logout fails", async () => {
  const logoutDeferred = deferred<boolean>();
  mocks.fetchSession.mockResolvedValue({ userId: "u-1", role: "member" });
  mocks.fetchUserName.mockResolvedValue("Ada");
  mocks.listKeys.mockResolvedValue({ ok: true, data: { keys: [makeKey()] } });
  mocks.logout.mockReturnValueOnce(logoutDeferred.promise);

  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>,
  );

  // First click starts logout; a second click while in-flight is ignored.
  await userEvent.click(await screen.findByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Log out" }));
  await userEvent.click(screen.getByRole("button", { name: "Ada" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Log out" }));
  expect(mocks.logout).toHaveBeenCalledTimes(1);

  await act(async () => logoutDeferred.resolve(false));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Couldn't sign out. Please try again.",
  );
  expect(screen.getByRole("button", { name: "Ada" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 1, name: "Sign in to susu.dev" })).toBeNull();
});
