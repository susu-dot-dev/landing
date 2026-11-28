import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import * as actualRegister from "@/lib/register" with { rstest: "importActual" };
import { LoginDialog } from "./LoginDialog";

const mocks = rs.hoisted(() => ({
  login: rs.fn(),
  preRegister: rs.fn(),
  register: rs.fn(),
  redirectToApp: rs.fn(),
}));

rs.mock("@/lib/login", () => ({ login: mocks.login }));
rs.mock("@/lib/app", () => ({ redirectToApp: mocks.redirectToApp }));
rs.mock("@/lib/register", () => ({
  ...actualRegister,
  preRegister: mocks.preRegister,
  register: mocks.register,
}));

const CODE = `susu_inv_${"x".repeat(43)}`;
const EMAIL = "ada@example.org";

/** A promise the test settles by hand, to hold a ceremony "waiting". */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function DialogHarness({ mode }: { mode?: "login" | "register" }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <div>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
        Log in
      </button>
      <LoginDialog open={open} mode={mode} onClose={() => setOpen(false)} triggerRef={triggerRef} />
    </div>
  );
}

beforeEach(() => {
  mocks.login.mockReset();
  mocks.preRegister.mockReset();
  mocks.preRegister.mockResolvedValue({ ok: true, org: null });
  mocks.register.mockReset();
  mocks.redirectToApp.mockReset();
});

test("opening the dialog launches the passkey immediately and shows the waiting text", async () => {
  const pending = deferred<{ ok: true }>();
  mocks.login.mockReturnValue(pending.promise);
  render(<DialogHarness />);

  await userEvent.click(screen.getByRole("button", { name: "Log in" }));

  expect(mocks.login).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("dialog", { name: "Sign in to susu.dev" })).toBeInTheDocument();
  expect(screen.getByText("Waiting for confirmation…")).toBeInTheDocument();
  // Nothing to click while the browser owns the prompt.
  expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

  await act(async () => pending.resolve({ ok: true }));
});

test("a successful login redirects to the app", async () => {
  mocks.login.mockResolvedValue({ ok: true });
  render(<DialogHarness />);

  await userEvent.click(screen.getByRole("button", { name: "Log in" }));

  await waitFor(() => expect(mocks.redirectToApp).toHaveBeenCalledTimes(1));
});

test("a login failure shows the error, and Try again re-launches the passkey", async () => {
  mocks.login.mockResolvedValueOnce({ ok: false, code: "cancelled" });
  render(<DialogHarness />);

  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in was cancelled.");

  mocks.login.mockResolvedValueOnce({ ok: false, code: "network" });
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server.");
  expect(mocks.login).toHaveBeenCalledTimes(2);
});

test("the login view has no way to switch to registering, and the register view starts with only the invite code", async () => {
  mocks.login.mockResolvedValue({ ok: false, code: "cancelled" });
  const { unmount } = render(<DialogHarness />);
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  await screen.findByRole("alert");
  expect(screen.getByRole("dialog", { name: "Sign in to susu.dev" })).toBeInTheDocument();
  expect(screen.queryByText("Need to create an account?")).not.toBeInTheDocument();
  unmount();

  render(<DialogHarness mode="register" />);
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  expect(screen.getByRole("dialog", { name: "Welcome to susu.dev" })).toBeInTheDocument();
  expect(screen.getByLabelText("Invitation code")).toBeInTheDocument();
  expect(screen.queryByLabelText("Full name")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Create account" })).not.toBeInTheDocument();
  expect(screen.queryByText("Already have an account?")).not.toBeInTheDocument();
  // Opening on the register view doesn't launch a passkey.
  expect(mocks.login).toHaveBeenCalledTimes(1);

  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  expect(screen.getByLabelText("Full name")).toBeInTheDocument();
  const emailInput = screen.getByLabelText("Email");
  expect(emailInput).toHaveAttribute("type", "email");
  expect(emailInput).toHaveAttribute("autocomplete", "email");
  expect(emailInput).toHaveAttribute("inputmode", "email");
  expect(emailInput).toHaveAttribute("spellcheck", "false");
});

async function openRegister() {
  render(<DialogHarness mode="register" />);
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
}

test("register progressively reveals fields once the code matches the token shape, then collapses the code field", async () => {
  await openRegister();
  const codeInput = screen.getByLabelText("Invitation code");

  await userEvent.type(codeInput, "not-a-code");
  expect(screen.getByText(/Invitation codes start with susu_inv_/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Full name")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Create account" })).not.toBeInTheDocument();

  await userEvent.clear(codeInput);
  await userEvent.type(codeInput, CODE);
  expect(screen.queryByText(/Invitation codes start with/)).not.toBeInTheDocument();
  // Still expanded until focus leaves, while details are now revealed.
  expect(screen.getByLabelText("Invitation code")).toBeInTheDocument();
  const submit = screen.getByRole("button", { name: "Create account" });
  expect(submit).toBeEnabled();

  await userEvent.click(screen.getByLabelText("Full name"));
  expect(screen.queryByLabelText("Invitation code")).not.toBeInTheDocument();
  expect(screen.getByText("susu_inv_••••xxxx")).toBeInTheDocument();
  // The full code is never rendered once collapsed.
  expect(screen.queryByText(CODE)).not.toBeInTheDocument();

  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  expect(submit).toBeEnabled();

  // Edit expands it again with the value intact.
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getByLabelText("Invitation code")).toHaveValue(CODE);
});

test("pressing Enter in a valid invitation code moves focus to Full name, and Enter in Full name moves to Email without premature hints", async () => {
  await openRegister();
  const codeInput = screen.getByLabelText("Invitation code");
  await userEvent.type(codeInput, `${CODE}{Enter}`);
  const nameInput = screen.getByLabelText("Full name");
  expect(document.activeElement).toBe(nameInput);
  expect(screen.getByText("susu_inv_••••xxxx")).toBeInTheDocument();
  expect(screen.queryByText(/Enter a valid email address/)).not.toBeInTheDocument();

  await userEvent.type(nameInput, "Ada Lovelace{Enter}");
  const emailInput = screen.getByLabelText("Email");
  expect(document.activeElement).toBe(emailInput);
  expect(screen.queryByText(/Enter a valid email address/)).not.toBeInTheDocument();

  await userEvent.type(emailInput, "ada@ex");
  expect(screen.queryByText(/Enter a valid email address/)).not.toBeInTheDocument();
});

test("pressing Enter on an incomplete invite code shows the hint, and submitting with a broken code or empty name focuses the invalid field", async () => {
  await openRegister();
  const codeInput = screen.getByLabelText("Invitation code");

  // Pressing Enter while empty does nothing.
  await userEvent.keyboard("{Enter}");
  expect(screen.queryByText(/Invitation codes start with/)).not.toBeInTheDocument();

  // Incomplete valid prefix: no hint while typing, Enter triggers the hint.
  await userEvent.type(codeInput, "susu_inv_");
  expect(screen.queryByText(/Invitation codes start with/)).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  expect(screen.getByText(/Invitation codes start with susu_inv_/)).toBeInTheDocument();

  // Enter a valid code, submit with empty name -> focuses Full name and hints.
  await userEvent.clear(codeInput);
  await userEvent.type(codeInput, CODE);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(screen.getByText("Please enter your name.")).toBeInTheDocument();
  expect(document.activeElement).toBe(screen.getByLabelText("Full name"));

  // Fill name and email, then edit the code to be invalid -> hides details and blocks progression.
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  await userEvent.clear(screen.getByLabelText("Invitation code"));
  expect(screen.queryByRole("button", { name: "Create account" })).not.toBeInTheDocument();
  expect(mocks.register).not.toHaveBeenCalled();

  // Re-entering a valid code while Name and Email are filled lets Enter submit.
  mocks.register.mockResolvedValue({ ok: false, code: "cancelled" });
  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await screen.findByLabelText("Full name");
  await userEvent.type(screen.getByLabelText("Invitation code"), "{Enter}");
  expect(mocks.register).toHaveBeenCalledTimes(1);
});

test("a successful register sends the user back to login with a notice and no auto sign-in", async () => {
  mocks.register.mockResolvedValue({ ok: true, userId: "u1", role: "member" });
  await openRegister();

  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(screen.getByLabelText("Full name"), "Ada Lovelace");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));

  expect(mocks.register).toHaveBeenCalledWith({
    code: CODE,
    name: "Ada Lovelace",
    email: EMAIL,
    orgName: "",
  });
  expect(await screen.findByText(/You're all set/)).toBeInTheDocument();
  expect(screen.getByRole("dialog", { name: "Sign in to susu.dev" })).toBeInTheDocument();
  expect(document.querySelector(".landing-dialog-soot-img")).toHaveAttribute(
    "data-variant",
    "cape",
  );
  // Registering doesn't log in.
  expect(mocks.login).not.toHaveBeenCalled();
  expect(mocks.redirectToApp).not.toHaveBeenCalled();
});

test("a rejected invitation shows the error and re-expands the code field", async () => {
  mocks.register.mockResolvedValue({ ok: false, code: "invitation_rejected" });
  await openRegister();

  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  expect(screen.queryByLabelText("Invitation code")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "We couldn't use that invitation code.",
  );
  expect(screen.getByLabelText("Invitation code")).toHaveValue(CODE);
});

test("a passkey failure during register keeps the code collapsed and shows waiting text meanwhile", async () => {
  const pending = deferred<{ ok: false; code: "cancelled" }>();
  mocks.register.mockReturnValue(pending.promise);
  await openRegister();

  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));

  expect(screen.getByText("Confirm on your device…")).toBeInTheDocument();

  await act(async () => pending.resolve({ ok: false, code: "cancelled" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Sign-up was cancelled.");
  expect(screen.queryByLabelText("Invitation code")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
});

test("closing and reopening forgets typed values and resets progressive state", async () => {
  await openRegister();
  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);

  await userEvent.click(screen.getByRole("button", { name: "Close registration dialog" }));
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  expect(screen.getByLabelText("Invitation code")).toHaveValue("");
  expect(screen.queryByLabelText("Full name")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
});

test("the email field waits until submit to hint and focuses the invalid field", async () => {
  await openRegister();
  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  const email = screen.getByLabelText("Email");
  const submit = screen.getByRole("button", { name: "Create account" });
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");

  // While typing (and even after blurring), no premature error hint appears.
  expect(screen.queryByText(/Enter a valid email address/)).not.toBeInTheDocument();
  await userEvent.type(email, "a&b@example.org");
  await userEvent.tab();
  expect(screen.queryByText(/Enter a valid email address/)).not.toBeInTheDocument();

  // Submitting surfaces the hint, focuses email, and does not call register.
  await userEvent.click(submit);
  expect(screen.getByText(/Enter a valid email address like name@example.com/)).toBeInTheDocument();
  expect(document.activeElement).toBe(email);
  expect(mocks.register).not.toHaveBeenCalled();

  await userEvent.clear(email);
  await userEvent.type(email, EMAIL);
  expect(screen.queryByText(/Enter a valid email address/)).not.toBeInTheDocument();
});

test("an invalid email never reaches register; a valid one is sent", async () => {
  mocks.register.mockResolvedValue({ ok: false, code: "cancelled" });
  await openRegister();
  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), "nope");
  const form = screen.getByLabelText("Full name").closest("form") as HTMLFormElement;
  fireEvent.submit(form);
  expect(mocks.register).not.toHaveBeenCalled();

  await userEvent.clear(screen.getByLabelText("Email"));
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(mocks.register).toHaveBeenCalledTimes(1);
  expect(mocks.register).toHaveBeenCalledWith({
    code: CODE,
    name: "Ada",
    email: EMAIL,
    orgName: "",
  });
});

test("an invalid_email answer shows the message and leaves the email editable", async () => {
  mocks.register.mockResolvedValue({ ok: false, code: "invalid_email" });
  await openRegister();
  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "That email address couldn't be used.",
  );
  const email = screen.getByLabelText("Email");
  expect(email).toBeEnabled();
  expect(email).toHaveValue(EMAIL);

  // Editing it dismisses the error.
  await userEvent.type(email, "x");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("a successful register clears the email", async () => {
  mocks.register.mockResolvedValue({ ok: true, userId: "u1", role: "member" });
  mocks.login.mockResolvedValue({ ok: false, code: "cancelled" });
  await openRegister();
  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));
  await screen.findByText(/You're all set/);
  expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
});

test("LoginDialog closes on Escape, native cancel, and backdrop click only", async () => {
  mocks.login.mockResolvedValue({ ok: false, code: "cancelled" });
  const user = userEvent.setup();
  render(<DialogHarness />);
  const trigger = screen.getByRole("button", { name: "Log in" });

  trigger.focus();
  await user.keyboard(" ");
  const dialog = screen.getByRole("dialog", { name: "Sign in to susu.dev" });
  await screen.findByRole("alert");
  fireEvent.keyDown(dialog, { key: "Enter" });
  expect(dialog).toHaveAttribute("open");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(document.activeElement).toBe(trigger);

  await user.click(trigger);
  const second = screen.getByRole("dialog", { name: "Sign in to susu.dev" });
  fireEvent(second, new Event("cancel", { cancelable: true }));
  expect(document.activeElement).toBe(trigger);

  await user.click(trigger);
  const third = screen.getByRole("dialog", { name: "Sign in to susu.dev" });
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(third).toHaveAttribute("open");
  fireEvent.click(third);
  expect(document.activeElement).toBe(trigger);
});

test("LoginDialog gracefully falls back when showModal and close are unavailable", async () => {
  mocks.login.mockResolvedValue({ ok: false, code: "cancelled" });
  const originalShowModal = HTMLDialogElement.prototype.showModal;
  const originalClose = HTMLDialogElement.prototype.close;

  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: undefined,
  });

  try {
    const onClose = rs.fn();
    const { rerender, container } = render(<LoginDialog open={true} onClose={onClose} />);
    const dialog = container.querySelector("dialog");
    expect(dialog).toHaveAttribute("open");
    await screen.findByRole("alert");

    rerender(<LoginDialog open={true} onClose={onClose} triggerRef={{ current: null }} />);
    expect(dialog).toHaveAttribute("open");
    // Re-rendering while open must not restart the passkey.
    expect(mocks.login).toHaveBeenCalledTimes(1);

    rerender(<LoginDialog open={false} onClose={onClose} />);
    expect(dialog).not.toHaveAttribute("open");
  } finally {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true,
      value: originalShowModal,
    });
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
      configurable: true,
      value: originalClose,
    });
  }
});

test("editing the name or code after an error clears the error; invalid names hint on submit", async () => {
  mocks.register.mockResolvedValue({ ok: false, code: "cancelled" });
  await openRegister();

  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(screen.getByLabelText("Full name"), "bad\u200bname");
  expect(screen.queryByText(/Please enter a shorter, plain name/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(screen.getByText(/Please enter a shorter, plain name/)).toBeInTheDocument();
  expect(mocks.register).not.toHaveBeenCalled();
  await userEvent.clear(screen.getByLabelText("Full name"));
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(await screen.findByRole("alert")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  await userEvent.type(screen.getByLabelText("Invitation code"), "y");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  // Editing name also clears an error.
  await userEvent.clear(screen.getByLabelText("Invitation code"));
  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Full name"), "!");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("a second Enter while a ceremony is in flight doesn't start another", async () => {
  const pending = deferred<{ ok: false; code: "cancelled" }>();
  mocks.register.mockReturnValue(pending.promise);
  await openRegister();
  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  const form = screen.getByLabelText("Full name").closest("form") as HTMLFormElement;

  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(mocks.register).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve({ ok: false, code: "cancelled" }));
});

test("a login that finishes after the dialog unmounts does nothing further", async () => {
  const pending = deferred<{ ok: true }>();
  mocks.login.mockReturnValue(pending.promise);
  const { unmount } = render(<LoginDialog open={true} onClose={() => {}} />);
  unmount();
  await act(async () => pending.resolve({ ok: true }));
  expect(mocks.redirectToApp).not.toHaveBeenCalled();
});

test("a register that finishes after the dialog unmounts does nothing further", async () => {
  const pending = deferred<{ ok: true; userId: string; role: string }>();
  mocks.register.mockReturnValue(pending.promise);
  mocks.login.mockResolvedValue({ ok: false, code: "cancelled" });
  const { unmount } = render(<DialogHarness mode="register" />);
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));
  unmount();
  await act(async () => pending.resolve({ ok: true, userId: "u", role: "member" }));
});

test("onSignedIn replaces the default follow-up: no redirect", async () => {
  const onSignedIn = rs.fn();
  mocks.login.mockResolvedValue({ ok: true });
  render(<LoginDialog open mode="login" onClose={() => {}} onSignedIn={onSignedIn} />);

  await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
  expect(mocks.redirectToApp).not.toHaveBeenCalled();
});

test("the register view shows the nehru soot on the right, in the stage's palette", async () => {
  render(
    <div className="landing-stage" data-palette="twilight">
      <DialogHarness mode="register" />
    </div>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  const img = document.querySelector(".landing-dialog-soot-img") as HTMLImageElement;
  expect(img).toHaveAttribute("data-variant", "nehru");
  expect(img.getAttribute("src")).toBe("/soots/twilight/nehru-160.webp");
  expect(img.getAttribute("srcset")).toContain("/soots/twilight/nehru-384.webp 384w");
});

test("the login view shows the cape soot while waiting, then swaps to blazer on error", async () => {
  const pending = deferred<{ ok: false; code: "cancelled" }>();
  mocks.login.mockReturnValue(pending.promise);
  render(<DialogHarness />);
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  const waitingImg = document.querySelector(".landing-dialog-soot-img") as HTMLImageElement;
  expect(waitingImg).toHaveAttribute("data-variant", "cape");
  expect(waitingImg.getAttribute("src")).toBe("/soots/sumi/cape-160.webp");

  await act(async () => pending.resolve({ ok: false, code: "cancelled" }));
  await screen.findByRole("alert");
  const errorImg = document.querySelector(".landing-dialog-soot-img") as HTMLImageElement;
  expect(errorImg).toHaveAttribute("data-variant", "blazer");
  // Outside a .landing-stage the sumi palette is used.
  expect(errorImg.getAttribute("src")).toBe("/soots/sumi/blazer-160.webp");
});

test("a register error swaps nehru for blazer, and an explicit palette wins", async () => {
  mocks.register.mockResolvedValue({ ok: false, code: "network" });
  const user = userEvent.setup();
  render(
    <div className="landing-stage" data-palette="sumi">
      <LoginDialog open mode="register" palette="nocturne" onClose={() => {}} />
    </div>,
  );
  expect(
    (document.querySelector(".landing-dialog-soot-img") as HTMLImageElement).getAttribute("src"),
  ).toBe("/soots/nocturne/nehru-160.webp");

  await user.type(screen.getByLabelText("Invitation code"), CODE);
  await user.type(screen.getByLabelText("Full name"), "Ada");
  await user.type(screen.getByLabelText("Email"), EMAIL);
  await user.click(screen.getByRole("button", { name: "Create account" }));
  await screen.findByRole("alert");
  expect(
    (document.querySelector(".landing-dialog-soot-img") as HTMLImageElement).getAttribute("src"),
  ).toBe("/soots/nocturne/blazer-160.webp");
});

test("opening register with a valid initialCode collapses the code, focuses Full name, and submits it", async () => {
  mocks.register.mockResolvedValue({ ok: true, userId: "u1", role: "member" });
  const user = userEvent.setup();
  render(<LoginDialog open mode="register" initialCode={`  ${CODE}  `} onClose={() => {}} />);

  expect(screen.getByRole("dialog", { name: "Welcome to susu.dev" })).toBeInTheDocument();
  expect(await screen.findByText("susu_inv_••••xxxx")).toBeInTheDocument();
  expect(screen.queryByLabelText("Invitation code")).not.toBeInTheDocument();
  expect(screen.queryByText(CODE)).not.toBeInTheDocument();

  const nameInput = screen.getByLabelText("Full name");
  await waitFor(() => expect(document.activeElement).toBe(nameInput));

  await user.type(nameInput, "Ada Lovelace");
  await user.type(screen.getByLabelText("Email"), EMAIL);
  await user.click(screen.getByRole("button", { name: "Create account" }));

  expect(mocks.register).toHaveBeenCalledWith({
    code: CODE,
    name: "Ada Lovelace",
    email: EMAIL,
    orgName: "",
  });
});

test("opening register with an invalid initialCode keeps the code input expanded with a hint", async () => {
  render(<LoginDialog open mode="register" initialCode="bad-code" onClose={() => {}} />);

  const codeInput = screen.getByLabelText("Invitation code");
  expect(codeInput).toHaveValue("bad-code");
  expect(codeInput).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByText(/Invitation codes start with susu_inv_/)).toBeInTheDocument();
  await waitFor(() => expect(document.activeElement).toBe(codeInput));
});

test("when preRegister rejects a typed invite code, the error is debounced and blocks progression", async () => {
  mocks.preRegister.mockResolvedValue({ ok: false, code: "invitation_rejected" });
  await openRegister();

  const codeInput = screen.getByLabelText("Invitation code");
  await userEvent.type(codeInput, CODE);

  expect(mocks.preRegister).toHaveBeenCalledWith(CODE);
  // Error is debounced while typing so it doesn't bounce per keystroke.
  expect(screen.queryByText(/We couldn't use that invitation code/)).not.toBeInTheDocument();

  expect(await screen.findByText(/We couldn't use that invitation code/)).toBeInTheDocument();
  expect(codeInput).toHaveAttribute("aria-invalid", "true");
  await userEvent.keyboard("{Enter}");
  expect(screen.queryByLabelText("Full name")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Organization name")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Create account" })).not.toBeInTheDocument();
});

test("pasted or pre-filled invalid invite codes show the preRegister error immediately", async () => {
  mocks.preRegister.mockResolvedValue({ ok: false, code: "invitation_rejected" });
  const { unmount } = render(
    <LoginDialog open mode="register" initialCode={CODE} onClose={() => {}} />,
  );

  // Pre-filled code shows the error immediately without waiting for the typing debounce.
  await waitFor(() =>
    expect(screen.getByText(/We couldn't use that invitation code/)).toBeInTheDocument(),
  );
  expect(screen.getByLabelText("Invitation code")).toHaveAttribute("aria-invalid", "true");
  unmount();

  await openRegister();
  const codeInput = screen.getByLabelText("Invitation code");
  await userEvent.click(codeInput);
  await userEvent.paste(CODE);
  await waitFor(() =>
    expect(screen.getByText(/We couldn't use that invitation code/)).toBeInTheDocument(),
  );
  expect(codeInput).toHaveAttribute("aria-invalid", "true");
});

test("pressing Enter on a typed code with a pending preRegister error surfaces the error immediately", async () => {
  mocks.preRegister.mockResolvedValue({ ok: false, code: "invitation_rejected" });
  await openRegister();

  const codeInput = screen.getByLabelText("Invitation code");
  await userEvent.type(codeInput, CODE);
  expect(screen.queryByText(/We couldn't use that invitation code/)).not.toBeInTheDocument();

  await userEvent.keyboard("{Enter}");
  expect(screen.getByText(/We couldn't use that invitation code/)).toBeInTheDocument();
  expect(codeInput).toHaveAttribute("aria-invalid", "true");
});

test("new org flow shows optional Organization name field with (optional) placeholder and passes it through", async () => {
  mocks.preRegister.mockResolvedValue({ ok: true, org: null });
  mocks.register.mockResolvedValue({ ok: true, userId: "u1", role: "admin" });
  await openRegister();

  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  const orgInput = await screen.findByLabelText("Organization name");
  expect(orgInput).toHaveAttribute("placeholder", "(optional)");

  await userEvent.type(screen.getByLabelText("Full name"), "Ada Lovelace");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.type(orgInput, "Analytical Engines");
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));

  expect(mocks.register).toHaveBeenCalledWith({
    code: CODE,
    name: "Ada Lovelace",
    email: EMAIL,
    orgName: "Analytical Engines",
  });
});

test("invalid Organization name hints on submit and focuses the field", async () => {
  mocks.preRegister.mockResolvedValue({ ok: true, org: null });
  await openRegister();

  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(await screen.findByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.type(screen.getByLabelText("Organization name"), "bad\u200borg");
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));

  expect(
    screen.getByText(/Please enter a shorter organization name without invisible characters/),
  ).toBeInTheDocument();
  expect(document.activeElement).toBe(screen.getByLabelText("Organization name"));
  expect(mocks.register).not.toHaveBeenCalled();
});

test("joining an existing org invites the user to join the org as the specified role and omits Organization name", async () => {
  mocks.preRegister.mockResolvedValue({
    ok: true,
    org: { name: "Acme", role: "admin" },
  });
  mocks.register.mockResolvedValue({ ok: true, userId: "u1", role: "admin" });
  await openRegister();

  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  expect(
    await screen.findByText("You've been invited to join Acme as an admin."),
  ).toBeInTheDocument();
  expect(screen.queryByLabelText("Organization name")).not.toBeInTheDocument();

  await userEvent.type(screen.getByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));

  expect(mocks.register).toHaveBeenCalledWith({
    code: CODE,
    name: "Ada",
    email: EMAIL,
  });
});

test("joining an existing org as a member uses the 'a member' wording", async () => {
  mocks.preRegister.mockResolvedValue({
    ok: true,
    org: { name: "Beta", role: "member" },
  });
  await openRegister();

  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  expect(
    await screen.findByText("You've been invited to join Beta as a member."),
  ).toBeInTheDocument();
});

test("blurring while preRegister is checking collapses the code once preRegister succeeds, and submitting before verified focuses code", async () => {
  const pending = deferred<{ ok: true; org: null }>();
  mocks.preRegister.mockReturnValue(pending.promise);
  await openRegister();

  const codeInput = screen.getByLabelText("Invitation code");
  await userEvent.type(codeInput, CODE);
  const form = codeInput.closest("form") as HTMLFormElement;
  fireEvent.submit(form);
  await waitFor(() => expect(document.activeElement).toBe(codeInput));

  fireEvent.blur(codeInput);
  await act(async () => pending.resolve({ ok: true, org: null }));
  expect(await screen.findByText("susu_inv_••••xxxx")).toBeInTheDocument();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Full name")));
});

test("editing Organization name after an error clears the error", async () => {
  mocks.register.mockResolvedValue({ ok: false, code: "invalid_org_name" });
  await openRegister();

  await userEvent.type(screen.getByLabelText("Invitation code"), CODE);
  await userEvent.type(await screen.findByLabelText("Full name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), EMAIL);
  await userEvent.type(screen.getByLabelText("Organization name"), "Acme");
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "That organization name couldn't be used.",
  );
  await userEvent.type(screen.getByLabelText("Organization name"), "2");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
