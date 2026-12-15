import { afterEach, beforeEach, expect, rs, test } from "@rstest/core";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "react-router";
import * as actualOAuth from "@/lib/oauth" with { rstest: "importActual" };
import type { fetchSession, logout, SessionInfo } from "@/lib/session";
import { createTestRouter } from "@/router";

type DialogProps = { open: boolean; mode: string; onSignedIn: () => void; onClose: () => void };

function FakeDialog(props: DialogProps) {
  return props.open ? (
    <div role="dialog" aria-label={`dialog-${props.mode}`}>
      <button type="button" onClick={props.onSignedIn}>
        finish sign-in
      </button>
      <button type="button" onClick={props.onClose}>
        close dialog
      </button>
    </div>
  ) : null;
}

const mocks = rs.hoisted(() => ({
  fetchSession: rs.fn<typeof fetchSession>(),
  logout: rs.fn<typeof logout>(),
  submitConsent: rs.fn<typeof actualOAuth.submitConsent>(),
  fetchOAuthRequest: rs.fn<typeof actualOAuth.fetchOAuthRequest>(),
}));

rs.mock("@/lib/session", () => ({ fetchSession: mocks.fetchSession, logout: mocks.logout }));
rs.mock("@/lib/login", () => ({ login: rs.fn() }));
rs.mock("@/lib/oauth", () => ({
  ...actualOAuth,
  submitConsent: mocks.submitConsent,
  fetchOAuthRequest: mocks.fetchOAuthRequest,
}));
// The dialog has its own tests. Here it is a stand-in exposing its props.
rs.mock("@/components/landing/LoginDialog", () => ({ LoginDialog: FakeDialog }));

const PENDING = "susu.oauth.pending";
const REDIRECT = "https://pages.example/cb?code=abc";
const SESSION: SessionInfo = {
  userId: "u",
  orgId: "",
  name: null,
  email: null,
  emailVerified: null,
  picture: null,
};
const assign = rs.fn();

const renderAt = (path: string) => render(<RouterProvider router={createTestRouter([path])} />);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  sessionStorage.clear();
  assign.mockReset();
  mocks.fetchSession.mockReset();
  mocks.submitConsent.mockReset();
  mocks.fetchOAuthRequest.mockReset().mockResolvedValue(null);
  rs.stubGlobal("location", { ...window.location, assign });
});

afterEach(() => {
  rs.unstubAllGlobals();
});

test("with a session it approves with no screen and navigates to the redirect", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.submitConsent.mockResolvedValue({ ok: true, redirect: REDIRECT });
  renderAt("/oauth/login?request=sealed");

  await waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT));
  expect(mocks.submitConsent).toHaveBeenCalledTimes(1);
  expect(mocks.submitConsent.mock.calls[0]?.slice(0, 2)).toEqual(["sealed", true]);
  expect(screen.queryByRole("button", { name: /approve|allow/i })).not.toBeInTheDocument();
  // The request is spent, so it is not kept around.
  expect(sessionStorage.getItem(PENDING)).toBeNull();
});

test("names the app when the request view is available", async () => {
  mocks.fetchSession.mockResolvedValue(null);
  mocks.fetchOAuthRequest.mockResolvedValue({
    clientName: null,
    clientHost: "app.susu.dev",
    clientId: "https://app.susu.dev/client.json",
    redirectHost: "app.susu.dev",
    resource: "https://app.susu.dev",
    resourceName: "Susu Pages",
    scopes: [],
    openid: false,
    expiresAt: 1700000600,
  });
  renderAt("/oauth/login?request=sealed");
  expect(
    await screen.findByRole("heading", { name: "Sign in to app.susu.dev" }),
  ).toBeInTheDocument();
});

test("without a session it signs in, then resumes the same request", async () => {
  mocks.fetchSession.mockResolvedValue(null);
  mocks.submitConsent.mockResolvedValue({ ok: true, redirect: REDIRECT });
  renderAt("/oauth/login?request=sealed");

  await screen.findByRole("dialog", { name: "dialog-login" });
  expect(mocks.submitConsent).not.toHaveBeenCalled();
  // The request is kept for the sign-in step.
  expect(sessionStorage.getItem(PENDING)).toBe("sealed");

  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT));
  expect(mocks.submitConsent.mock.calls[0]?.slice(0, 2)).toEqual(["sealed", true]);
});

test("falls back to the stored request when the URL has none", async () => {
  sessionStorage.setItem("susu.oauth.pending", "stored");
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.submitConsent.mockResolvedValue({ ok: true, redirect: REDIRECT });
  renderAt("/oauth/login");
  await waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT));
  expect(mocks.submitConsent.mock.calls[0]?.[0]).toBe("stored");
});

test("with no request anywhere it says so and calls nothing", async () => {
  renderAt("/oauth/login");
  expect(await screen.findByRole("alert")).toHaveTextContent("looks incomplete");
  expect(mocks.fetchSession).not.toHaveBeenCalled();
  expect(mocks.fetchOAuthRequest).not.toHaveBeenCalled();
});

test("register switches the dialog to its register view; closing leaves sign-in buttons", async () => {
  mocks.fetchSession.mockResolvedValue(null);
  renderAt("/oauth/login?request=sealed");
  await screen.findByRole("dialog", { name: "dialog-login" });

  await userEvent.click(screen.getByRole("button", { name: "close dialog" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /Create an account/ }));
  expect(await screen.findByRole("dialog", { name: "dialog-register" })).toBeInTheDocument();

  // Registration does not sign in; the dialog switches to login itself and, once the person
  // signs in, resumes the same request.
  mocks.submitConsent.mockResolvedValue({ ok: true, redirect: REDIRECT });
  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(mocks.submitConsent.mock.calls[0]?.[0]).toBe("sealed");
});

test("the Sign in button reopens the login dialog", async () => {
  mocks.fetchSession.mockResolvedValue(null);
  renderAt("/oauth/login?request=sealed");
  await screen.findByRole("dialog", { name: "dialog-login" });
  await userEvent.click(screen.getByRole("button", { name: "close dialog" }));
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(await screen.findByRole("dialog", { name: "dialog-login" })).toBeInTheDocument();
});

test("cancelling when a session exists sends approve: false and follows access_denied", async () => {
  const denied = "https://pages.example/cb?error=access_denied";
  mocks.fetchSession.mockResolvedValueOnce(null).mockResolvedValueOnce(SESSION);
  mocks.submitConsent.mockResolvedValue({ ok: true, redirect: denied });
  renderAt("/oauth/login?request=sealed");
  await screen.findByRole("dialog");

  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith(denied));
  expect(mocks.submitConsent.mock.calls[0]?.slice(0, 2)).toEqual(["sealed", false]);
  expect(screen.getByText("Cancelling sign-in to the studio…")).toBeInTheDocument();
});

test("cancel with no session explains that nothing was sent", async () => {
  mocks.fetchSession.mockResolvedValue(null);
  renderAt("/oauth/login?request=sealed");
  await screen.findByRole("dialog");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await screen.findByText(/Sign-in cancelled/)).toBeInTheDocument();
  expect(mocks.submitConsent).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(PENDING)).toBeNull();
});

test("while the call is in flight there is nothing to press, so no second call is possible", async () => {
  const pending = deferred<{ ok: true; redirect: string }>();
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.submitConsent.mockReturnValue(pending.promise);
  renderAt("/oauth/login?request=sealed");

  expect(await screen.findByText("Signing you in to the studio…")).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(mocks.submitConsent).toHaveBeenCalledTimes(1);

  await act(async () => pending.resolve({ ok: true, redirect: REDIRECT }));
  expect(assign).toHaveBeenCalledWith(REDIRECT);
  expect(screen.getByText("Signing you in to the studio…")).toBeInTheDocument();
  expect(mocks.submitConsent).toHaveBeenCalledTimes(1);
});

test("a 401 mid-flow returns to sign-in, then retries the same request", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.submitConsent
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: true, redirect: REDIRECT });
  renderAt("/oauth/login?request=sealed");

  await screen.findByRole("dialog", { name: "dialog-login" });
  expect(assign).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT));
  expect(mocks.submitConsent).toHaveBeenCalledTimes(2);
  expect(mocks.submitConsent.mock.calls.map((c) => c[0])).toEqual(["sealed", "sealed"]);
});

test.each([
  ["agent_limit_reached", /couldn't complete this sign-in/i],
  ["agent_not_found", /couldn't complete this sign-in/i],
  ["consent_replayed", /already used/],
  ["invalid_request", /invalid or has expired/],
] as const)("%s is shown, not retried", async (code, text) => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.submitConsent.mockResolvedValue({ ok: false, code });
  renderAt("/oauth/login?request=sealed");

  expect(await screen.findByRole("alert")).toHaveTextContent(text);
  // No loop: one call, and no retry control.
  expect(mocks.submitConsent).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  expect(sessionStorage.getItem(PENDING)).toBeNull();
  expect(assign).not.toHaveBeenCalled();
});

test("a transient failure offers Try again, which re-sends the same request", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.submitConsent
    .mockResolvedValueOnce({ ok: false, code: "network" })
    .mockResolvedValueOnce({ ok: true, redirect: REDIRECT });
  renderAt("/oauth/login?request=sealed");

  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT));
  expect(mocks.submitConsent).toHaveBeenCalledTimes(2);
});

test("unmounting before the answers arrive does nothing", async () => {
  const session = deferred<null>();
  mocks.fetchSession.mockReturnValue(session.promise);
  const { unmount } = renderAt("/oauth/login?request=sealed");
  unmount();
  await act(async () => session.resolve(null));
  expect(mocks.submitConsent).not.toHaveBeenCalled();
  expect(assign).not.toHaveBeenCalled();
});

test("unmounting while the consent call is in flight does not navigate", async () => {
  const pending = deferred<{ ok: true; redirect: string }>();
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.submitConsent.mockReturnValue(pending.promise);
  const { unmount } = renderAt("/oauth/login?request=sealed");
  await screen.findByText("Signing you in to the studio…");
  unmount();
  await act(async () => pending.resolve({ ok: true, redirect: REDIRECT }));
  expect(assign).not.toHaveBeenCalled();
});

test("unmounting while Cancel checks for a session does nothing", async () => {
  const check = deferred<null>();
  mocks.fetchSession.mockResolvedValueOnce(null).mockReturnValueOnce(check.promise);
  const { unmount } = renderAt("/oauth/login?request=sealed");
  await screen.findByRole("dialog");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  unmount();
  await act(async () => check.resolve(null));
  expect(mocks.submitConsent).not.toHaveBeenCalled();
});

test("a second approval while one is in flight is ignored", async () => {
  const pending = deferred<{ ok: true; redirect: string }>();
  mocks.fetchSession.mockResolvedValue(null);
  mocks.submitConsent.mockReturnValue(pending.promise);
  renderAt("/oauth/login?request=sealed");
  await screen.findByRole("dialog");

  // Two sign-in completions land before the first call returns (a double fire of the callback).
  const finish = screen.getByRole("button", { name: "finish sign-in" });
  await act(async () => {
    finish.click();
    finish.click();
  });
  expect(mocks.submitConsent).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve({ ok: true, redirect: REDIRECT }));
  expect(assign).toHaveBeenCalledTimes(1);
});
