import { afterEach, expect, rs, test } from "@rstest/core";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "@/App";
import type { FirstRunResult } from "@/lib/firstRun";
import * as actualRegister from "@/lib/register" with { rstest: "importActual" };
import { createTestRouter } from "@/router";

const mocks = rs.hoisted(() => ({
  triggerFirstRun: rs.fn<() => Promise<FirstRunResult>>(),
  generateFirstRunSecret: rs.fn<() => string>(),
}));

rs.mock("@/lib/firstRun", () => ({
  triggerFirstRun: mocks.triggerFirstRun,
  generateFirstRunSecret: mocks.generateFirstRunSecret,
}));

rs.mock("@/lib/register", () => ({
  ...actualRegister,
  preRegister: rs.fn(async () => ({ ok: true, org: null })),
}));

rs.mock("@/lib/session", () => ({
  fetchSession: rs.fn(async () => null),
  logout: rs.fn(async () => true),
}));

const VALID_SECRET = `susu_inv_${"a".repeat(43)}`;

function renderFirstRun() {
  const router = createTestRouter(["/admin/first-run"]);
  return { ...render(<App router={router} />), router };
}

afterEach(() => {
  mocks.triggerFirstRun.mockReset();
  mocks.generateFirstRunSecret.mockReset();
});

test("shows checking state and then created invitation_pending prompt", async () => {
  let resolve!: (value: FirstRunResult) => void;
  mocks.triggerFirstRun.mockImplementation(
    () =>
      new Promise<FirstRunResult>((r) => {
        resolve = r;
      }),
  );

  renderFirstRun();
  expect(screen.getByText("Checking setup status…")).toBeInTheDocument();

  resolve({ ok: true, status: "invitation_pending", created: true });
  expect(
    await screen.findByText(
      "Your first-run administrator invitation is now active. Enter FIRST_RUN_SECRET to register your account.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("First-run secret")).toBeInTheDocument();
});

test("shows existing invitation_pending prompt when created is false", async () => {
  mocks.triggerFirstRun.mockResolvedValue({
    ok: true,
    status: "invitation_pending",
    created: false,
  });

  renderFirstRun();
  expect(
    await screen.findByText(
      "Your first-run administrator invitation is ready. Enter FIRST_RUN_SECRET to register your account.",
    ),
  ).toBeInTheDocument();
});

test("validates secret shape and navigates to /#register=<code> on submit", async () => {
  mocks.triggerFirstRun.mockResolvedValue({
    ok: true,
    status: "invitation_pending",
    created: false,
  });

  const user = userEvent.setup();
  const { router } = renderFirstRun();
  const input = await screen.findByLabelText("First-run secret");

  await user.type(input, "not-valid");
  await user.click(screen.getByRole("button", { name: "Continue to registration" }));
  expect(screen.getByRole("alert")).toHaveTextContent(/Enter a valid secret starting with/);

  await user.type(input, "x");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  await user.clear(input);
  await user.type(input, VALID_SECRET);
  await user.click(screen.getByRole("button", { name: "Continue to registration" }));

  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(screen.getByRole("dialog", { name: "Welcome to susu.dev" })).toBeInTheDocument();
});

test("renders setup complete for 409 invitation_accepted", async () => {
  mocks.triggerFirstRun.mockResolvedValue({ ok: false, code: "invitation_accepted" });

  renderFirstRun();
  expect(await screen.findByRole("heading", { name: "Setup complete" })).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(
    "An account already exists, so first-run setup is closed.",
  );
  expect(screen.getByRole("link", { name: "Back to susu.dev" })).toBeInTheDocument();
});

test("renders wipe guidance for 409 first_run_blocked", async () => {
  mocks.triggerFirstRun.mockResolvedValue({ ok: false, code: "first_run_blocked" });

  renderFirstRun();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "An invitation already exists without a first-run invitation or account. Wipe the database and redeploy to start over.",
  );
  expect(screen.getByRole("link", { name: "Back to susu.dev" })).toBeInTheDocument();
});

test("handles missing_secret with secret generation, copy, and re-check", async () => {
  mocks.triggerFirstRun
    .mockResolvedValueOnce({ ok: false, code: "missing_secret" })
    .mockResolvedValueOnce({ ok: true, status: "invitation_pending", created: true });
  mocks.generateFirstRunSecret.mockReturnValue(VALID_SECRET);

  const user = userEvent.setup();
  const writeText = rs.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });

  renderFirstRun();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /FIRST_RUN_SECRET is missing or invalid/,
  );

  await user.click(screen.getByRole("button", { name: "Generate secret" }));
  const generatedInput = screen.getByLabelText("Generated FIRST_RUN_SECRET");
  expect(generatedInput).toHaveValue(VALID_SECRET);

  await user.click(generatedInput);
  await user.click(screen.getByRole("button", { name: "Copy secret" }));
  expect(writeText).toHaveBeenCalledWith(VALID_SECRET);
  expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();

  // Clipboard rejection leaves the button as "Copy secret".
  writeText.mockRejectedValueOnce(new Error("denied"));
  await user.click(screen.getByRole("button", { name: "Copied" }));
  expect(await screen.findByRole("button", { name: "Copy secret" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Check again" }));
  expect(await screen.findByLabelText("First-run secret")).toHaveValue(VALID_SECRET);
});

test.each([
  ["unavailable", "First-run setup is temporarily unavailable. Try again in a moment."],
  ["network", "Couldn't reach the server. Check your connection and try again."],
  ["unknown", "Something unexpected happened while checking first-run setup."],
] as const)("renders retryable error for %s", async (code, message) => {
  mocks.triggerFirstRun
    .mockResolvedValueOnce({ ok: false, code })
    .mockResolvedValueOnce({ ok: true, status: "invitation_pending", created: false });

  const user = userEvent.setup();
  renderFirstRun();
  expect(await screen.findByRole("alert")).toHaveTextContent(message);

  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByLabelText("First-run secret")).toBeInTheDocument();
});

test("ignores stale triggerFirstRun response after unmount", async () => {
  let resolve!: (value: FirstRunResult) => void;
  mocks.triggerFirstRun.mockImplementation(
    () =>
      new Promise<FirstRunResult>((r) => {
        resolve = r;
      }),
  );

  const { unmount } = renderFirstRun();
  unmount();
  resolve({ ok: true, status: "invitation_pending", created: true });
});
