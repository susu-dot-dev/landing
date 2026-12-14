import { expect, rs, test } from "@rstest/core";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "./App";
import * as actualRegister from "./lib/register" with { rstest: "importActual" };
import { fetchSession, logout } from "./lib/session";
import { createRouter, createTestRouter } from "./router";

rs.mock("@/lib/login", () => ({
  login: rs.fn(async () => ({ ok: false, code: "cancelled" })),
}));

rs.mock("@/lib/register", () => ({
  ...actualRegister,
  preRegister: rs.fn(async () => ({ ok: true, org: null })),
}));

rs.mock("@/lib/session", () => ({
  fetchSession: rs.fn(async () => null),
  logout: rs.fn(async () => true),
}));

const INVITE_CODE = `susu_inv_${"x".repeat(43)}`;

const renderAt = (path: string) => {
  const router = createTestRouter([path]);
  return { ...render(<App router={router} />), router };
};

test("home renders full-bleed susu.dev landing stage with Sign in trigger", async () => {
  renderAt("/");
  expect(screen.getByRole("heading", { level: 1, name: "susu.dev" })).toBeInTheDocument();
  expect(screen.queryByRole("banner")).not.toBeInTheDocument();

  const loginButton = screen.getByRole("button", { name: "Sign in" });
  await userEvent.click(loginButton);
  expect(screen.getByRole("dialog", { name: "Sign in to susu.dev" })).toBeInTheDocument();
});

test("unknown paths render the not-found page, which links home", async () => {
  renderAt("/nope/nothing");
  expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("link", { name: "Back to susu.dev" }));
  expect(screen.getByRole("heading", { level: 1, name: "susu.dev" })).toBeInTheDocument();
});

test("not-found route renders inside InkSheetPage with link back to susu.dev", async () => {
  renderAt("/missing");
  await userEvent.click(screen.getByRole("link", { name: "Back to susu.dev" }));
  expect(screen.getByRole("heading", { level: 1, name: "susu.dev" })).toBeInTheDocument();
});

test("createRouter builds a browser router over the same routes", () => {
  const router = createRouter();
  expect(router.state.location.pathname).toBe("/");
  router.dispose();
});

test("/#register=<code> opens the registration dialog pre-filled and scrubs the hash", async () => {
  const { router } = renderAt(`/#register=${INVITE_CODE}`);

  expect(screen.getByRole("dialog", { name: "Welcome to susu.dev" })).toBeInTheDocument();
  expect(await screen.findByText("susu_inv_••••xxxx")).toBeInTheDocument();
  expect(screen.getByLabelText("Full name")).toBeInTheDocument();
  await waitFor(() => expect(router.state.location.hash).toBe(""));

  // Closing and reopening via Register starts with an empty code field.
  await userEvent.click(screen.getByRole("button", { name: "Close registration dialog" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Register" }));
  expect(screen.getByLabelText("Invitation code")).toHaveValue("");
});

test("/#register without a code opens an empty registration dialog and scrubs the hash", async () => {
  const { router } = renderAt("/#register");

  expect(screen.getByRole("dialog", { name: "Welcome to susu.dev" })).toBeInTheDocument();
  expect(screen.getByLabelText("Invitation code")).toHaveValue("");
  await waitFor(() => expect(router.state.location.hash).toBe(""));
});

test("unrelated hashes leave the registration dialog closed and the hash intact", () => {
  const { router } = renderAt("/#about");

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(router.state.location.hash).toBe("#about");
});

test("navigating to /#register=<code> while already on home opens the dialog", async () => {
  const { router } = renderAt("/");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await act(async () => {
    await router.navigate(`/#register=${INVITE_CODE}`);
  });

  expect(screen.getByRole("dialog", { name: "Welcome to susu.dev" })).toBeInTheDocument();
  expect(await screen.findByText("susu_inv_••••xxxx")).toBeInTheDocument();
  await waitFor(() => expect(router.state.location.hash).toBe(""));
});

test("/profile renders the full-page profile route without the fallback layout header", async () => {
  renderAt("/profile");
  expect(
    screen.getByRole("link", { name: /Back to studio \(app\.susu\.dev\)/ }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("heading", { level: 1, name: "Sign in to susu.dev" }),
  ).toBeInTheDocument();
});

test("/agents renders the full-page agents route without the fallback layout header", async () => {
  renderAt("/agents");
  expect(
    screen.getByRole("link", { name: /Back to studio \(app\.susu\.dev\)/ }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("heading", { level: 1, name: "Sign in to susu.dev" }),
  ).toBeInTheDocument();
});

test("home shows Open studio, Profile link, and Sign out when already signed in", async () => {
  const mockedFetchSession = fetchSession as ReturnType<typeof rs.fn>;
  const mockedLogout = logout as ReturnType<typeof rs.fn>;
  mockedFetchSession.mockResolvedValueOnce({
    userId: "u-1",
    orgId: "o-1",
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    picture: null,
  });

  const { router } = renderAt("/");
  expect(await screen.findByRole("link", { name: "Open studio" })).toHaveAttribute(
    "href",
    "http://localhost:9894/api/auth/login",
  );
  expect(screen.getByText(/Welcome back,/)).toHaveTextContent("Welcome back, Ada");

  // Sign out failure keeps signed-in state and shows an alert; success returns to Sign in.
  mockedLogout.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(screen.getByRole("link", { name: "Open studio" })).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("Couldn't sign out. Please try again.");

  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();

  // Clicking Profile navigates to /profile.
  mockedFetchSession.mockResolvedValueOnce({
    userId: "u-1",
    orgId: "o-1",
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    picture: null,
  });
  const second = renderAt("/");
  await screen.findByRole("link", { name: "Open studio" });
  await userEvent.click(screen.getByRole("link", { name: "Profile" }));
  await waitFor(() => expect(second.router.state.location.pathname).toBe("/profile"));
  expect(router.state.location.pathname).toBe("/");

  // Unmount during initial fetchSession and during logout.
  let resolveSession!: (v: null) => void;
  mockedFetchSession.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveSession = resolve;
      }),
  );
  const third = renderAt("/");
  third.unmount();
  await act(async () => resolveSession(null));

  let resolveLogout!: (v: boolean) => void;
  mockedFetchSession.mockResolvedValueOnce({
    userId: "u-1",
    orgId: "o-1",
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    picture: null,
  });
  mockedLogout.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveLogout = resolve;
      }),
  );
  const fourth = renderAt("/");
  await screen.findByRole("link", { name: "Open studio" });
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  fourth.unmount();
  await act(async () => resolveLogout(true));
});
