import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { fetchSession, logout, SessionInfo } from "@/lib/session";
import { useSession } from "./useSession";

const mocks = rs.hoisted(() => ({
  fetchSession: rs.fn<typeof fetchSession>(),
  logout: rs.fn<typeof logout>(),
}));

rs.mock("@/lib/session", () => ({
  fetchSession: mocks.fetchSession,
  logout: mocks.logout,
}));

const SESSION: SessionInfo = {
  userId: "u-1",
  orgId: "o-1",
  name: "Ada",
  email: "ada@example.com",
  emailVerified: true,
  picture: null,
};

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
});

test("useSession loads on mount when requested and supports refresh, clearSession, and signOut", async () => {
  mocks.fetchSession.mockResolvedValueOnce(SESSION);
  const { result } = renderHook(() => useSession({ loadOnMount: true }));

  await waitFor(() => expect(result.current.session).toEqual(SESSION));

  // Failed signOut keeps session and exposes error; clearSignOutError resets it.
  mocks.logout.mockResolvedValueOnce(false);
  let ok = true;
  await act(async () => {
    ok = await result.current.signOut("Custom error");
  });
  expect(ok).toBe(false);
  expect(result.current.session).toEqual(SESSION);
  expect(result.current.signOutError).toBe("Custom error");

  act(() => {
    result.current.clearSignOutError();
  });
  expect(result.current.signOutError).toBeNull();

  // Successful signOut clears session and ignores concurrent calls while in flight.
  const pendingLogout = deferred<boolean>();
  mocks.logout.mockReturnValueOnce(pendingLogout.promise);
  let firstPromise!: Promise<boolean>;
  let secondResult = true;
  await act(async () => {
    firstPromise = result.current.signOut();
    secondResult = await result.current.signOut();
  });
  expect(secondResult).toBe(false);
  expect(result.current.signingOut).toBe(true);
  expect(mocks.logout).toHaveBeenCalledTimes(2);

  await act(async () => {
    pendingLogout.resolve(true);
    ok = await firstPromise;
  });
  expect(ok).toBe(true);
  expect(result.current.session).toBeNull();
  expect(result.current.signingOut).toBe(false);
});

test("useSession ignores stale refresh responses after clearSession and unmount", async () => {
  const pendingRefresh = deferred<SessionInfo | null>();
  mocks.fetchSession.mockReturnValueOnce(pendingRefresh.promise);

  const { result, unmount } = renderHook(() => useSession());
  let refreshPromise!: Promise<SessionInfo | null>;
  act(() => {
    refreshPromise = result.current.refresh();
  });

  // Clearing session invalidates the in-flight refresh.
  act(() => {
    result.current.clearSession();
  });
  await act(async () => {
    pendingRefresh.resolve(SESSION);
    await refreshPromise;
  });
  expect(result.current.session).toBeNull();

  // Unmount during refresh and during signOut does not update state.
  const refreshAfterUnmount = deferred<SessionInfo | null>();
  mocks.fetchSession.mockReturnValueOnce(refreshAfterUnmount.promise);
  const logoutAfterUnmount = deferred<boolean>();
  mocks.logout.mockReturnValueOnce(logoutAfterUnmount.promise);

  act(() => {
    void result.current.refresh();
    void result.current.signOut();
  });
  unmount();
  await act(async () => {
    refreshAfterUnmount.resolve(SESSION);
    logoutAfterUnmount.resolve(true);
  });
});
