import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import * as actualKeys from "@/lib/keys" with { rstest: "importActual" };
import {
  ADMIN_KEY_SCOPES,
  type CreatedApiKey,
  DEFAULT_KEY_SCOPE,
  KEY_SCOPE_PRESETS,
  USER_KEY_SCOPES,
} from "@/lib/keys";
import { CreateKeyDialog } from "./CreateKeyDialog";

const mocks = rs.hoisted(() => ({
  createKey: rs.fn(),
}));

rs.mock("@/lib/keys", () => ({
  ...actualKeys,
  createKey: mocks.createKey,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const CREATED: CreatedApiKey = {
  id: "key_1",
  name: "Laptop CLI",
  scopes: [DEFAULT_KEY_SCOPE],
  status: "active",
  expiresAt: 1_800_000_000,
  createdAt: 1_700_000_000,
  token: "susu_key_secret_123",
};

function DialogHarness({
  onCreated = () => {},
  onUnauthenticated,
}: {
  onCreated?: (created: CreatedApiKey) => void;
  onUnauthenticated?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <div>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
        New key
      </button>
      <CreateKeyDialog
        open={open}
        onClose={() => setOpen(false)}
        onCreated={onCreated}
        onUnauthenticated={onUnauthenticated}
        triggerRef={triggerRef}
      />
    </div>
  );
}

beforeEach(() => {
  mocks.createKey.mockReset();
});

test("renders form defaults, focuses key name, and creates a standard-access key", async () => {
  const onCreated = rs.fn();
  const pending = deferred<{ ok: true; data: CreatedApiKey }>();
  mocks.createKey.mockReturnValue(pending.promise);

  render(<DialogHarness onCreated={onCreated} />);
  await userEvent.click(screen.getByRole("button", { name: "New key" }));

  expect(screen.getByRole("dialog", { name: "Create API key" })).toBeInTheDocument();
  const nameInput = screen.getByLabelText("Key name");
  await waitFor(() => expect(document.activeElement).toBe(nameInput));
  expect(screen.getByLabelText("Expiration")).toHaveValue("90");
  expect(screen.getByRole("button", { name: "Standard" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Read-only" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  expect(screen.getByRole("button", { name: "Admin" })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByRole("button", { name: "Custom" })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText(/default:user/)).toBeInTheDocument();

  await userEvent.type(nameInput, "  Laptop CLI  ");
  await userEvent.selectOptions(screen.getByLabelText("Expiration"), "180");
  await userEvent.click(screen.getByRole("button", { name: "Create API key" }));

  expect(mocks.createKey).toHaveBeenCalledWith({
    name: "Laptop CLI",
    scopes: [DEFAULT_KEY_SCOPE],
    lifetimeDays: 180,
  });
  expect(screen.getByRole("status")).toHaveTextContent("Creating API key…");
  expect(screen.getByRole("button", { name: "Create API key" })).toBeDisabled();

  await act(async () => pending.resolve({ ok: true, data: CREATED }));

  expect(onCreated).toHaveBeenCalledWith(CREATED);
  expect(screen.getByRole("dialog", { name: "API key created" })).toBeInTheDocument();
  expect(screen.getByText(CREATED.name)).toBeInTheDocument();
  expect(screen.getByText(CREATED.token)).toBeInTheDocument();
  expect(
    screen.getByText("Copy this key now. For security, you won't be able to view it again."),
  ).toBeInTheDocument();
  expect(document.querySelector(".landing-dialog-soot-img")).toHaveAttribute(
    "data-variant",
    "cape",
  );
});

test("supports selecting read-only and admin scope presets", async () => {
  const adminPreset = KEY_SCOPE_PRESETS.find((preset) => preset.id === "admin");
  const readOnlyPreset = KEY_SCOPE_PRESETS.find((preset) => preset.id === "read_only");
  mocks.createKey.mockResolvedValue({
    ok: true,
    data: { ...CREATED, scopes: [...(adminPreset?.scopes ?? [])] },
  });

  render(<DialogHarness />);
  await userEvent.click(screen.getByRole("button", { name: "New key" }));
  await userEvent.type(screen.getByLabelText("Key name"), "Admin automation");

  await userEvent.click(screen.getByRole("button", { name: "Read-only" }));
  expect(screen.getByRole("button", { name: "Read-only" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("list", { name: "Read-only scopes" })).toHaveTextContent(
    readOnlyPreset?.scopes[0] ?? "",
  );

  await userEvent.click(screen.getByRole("button", { name: "Admin" }));
  expect(screen.getByRole("button", { name: "Admin" })).toHaveAttribute("aria-pressed", "true");
  const adminList = screen.getByRole("list", { name: "Admin scopes" });
  expect(adminList).toHaveTextContent("default:admin");

  await userEvent.click(screen.getByRole("button", { name: "Create API key" }));
  expect(mocks.createKey).toHaveBeenCalledWith({
    name: "Admin automation",
    scopes: ["default:admin"],
    lifetimeDays: 90,
  });
  await screen.findByText(CREATED.token);
});

test("validates key name and custom scopes before submitting", async () => {
  render(<DialogHarness />);
  await userEvent.click(screen.getByRole("button", { name: "New key" }));

  const submit = screen.getByRole("button", { name: "Create API key" });
  await userEvent.click(submit);
  expect(screen.getByText("Please enter a name for this API key.")).toBeInTheDocument();
  expect(document.activeElement).toBe(screen.getByLabelText("Key name"));
  expect(mocks.createKey).not.toHaveBeenCalled();

  await userEvent.type(screen.getByLabelText("Key name"), "x".repeat(257));
  await userEvent.click(submit);
  expect(
    screen.getByText("Please enter a shorter, plain key name without invisible characters."),
  ).toBeInTheDocument();
  expect(mocks.createKey).not.toHaveBeenCalled();

  await userEvent.clear(screen.getByLabelText("Key name"));
  await userEvent.type(screen.getByLabelText("Key name"), "Scoped key");
  await userEvent.click(screen.getByRole("button", { name: "Custom" }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(
    USER_KEY_SCOPES.length + ADMIN_KEY_SCOPES.length,
  );

  await userEvent.click(submit);
  expect(screen.getByText("Select at least one scope, or choose a preset.")).toBeInTheDocument();
  expect(mocks.createKey).not.toHaveBeenCalled();

  await userEvent.click(screen.getByLabelText(/Read API keys/));
  await userEvent.click(screen.getByLabelText(/Create API keys/));
  await userEvent.click(screen.getByLabelText(/Create API keys/));
  mocks.createKey.mockResolvedValue({ ok: true, data: { ...CREATED, scopes: ["key:read"] } });
  await userEvent.click(submit);

  expect(mocks.createKey).toHaveBeenCalledWith({
    name: "Scoped key",
    scopes: ["key:read"],
    lifetimeDays: 90,
  });
});

test("shows server errors with blazer soot, clears errors on edits, and handles unauthenticated", async () => {
  const onUnauthenticated = rs.fn();
  mocks.createKey
    .mockResolvedValueOnce({ ok: false, code: "key_limit_reached" })
    .mockResolvedValueOnce({ ok: false, code: "invalid_scope" })
    .mockResolvedValueOnce({ ok: false, code: "invalid_key_name" })
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" });

  render(<DialogHarness onUnauthenticated={onUnauthenticated} />);
  await userEvent.click(screen.getByRole("button", { name: "New key" }));

  const soot = document.querySelector(".landing-dialog-soot-img") as HTMLImageElement;
  expect(soot).toHaveAttribute("data-variant", "coat");

  await userEvent.type(screen.getByLabelText("Key name"), "My key");
  await userEvent.click(screen.getByRole("button", { name: "Create API key" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(/maximum number of API keys/);
  expect(document.querySelector(".landing-dialog-soot-img")).toHaveAttribute(
    "data-variant",
    "blazer",
  );

  // Editing name clears the error
  await userEvent.type(screen.getByLabelText("Key name"), " 2");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  // Switch to custom scopes, submit and get error, then toggle a checkbox to clear error
  await userEvent.click(screen.getByRole("button", { name: "Custom" }));
  await userEvent.click(screen.getByLabelText(/Read API keys/));
  await userEvent.click(screen.getByRole("button", { name: "Create API key" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/selected scopes/);
  await userEvent.click(screen.getByLabelText(/Create API keys/));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  // Submit again -> error, then switch scope mode to clear error
  await userEvent.click(screen.getByRole("button", { name: "Create API key" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/plain key name/i);
  await userEvent.click(screen.getByRole("button", { name: "Standard" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  // Unauthenticated invokes callback
  await userEvent.click(screen.getByRole("button", { name: "Create API key" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);
});

test("copy button writes token and toggles label, tolerating missing or failing clipboard", async () => {
  mocks.createKey.mockResolvedValue({ ok: true, data: CREATED });
  const writeText = rs.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("no"));
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });

  try {
    render(<DialogHarness />);
    await userEvent.click(screen.getByRole("button", { name: "New key" }));
    await userEvent.type(screen.getByLabelText("Key name"), "Laptop CLI");
    await userEvent.click(screen.getByRole("button", { name: "Create API key" }));
    await screen.findByText(CREATED.token);

    // Succeeds
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(CREATED.token);
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();

    // Close with Done and verify state resets on reopen
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    await userEvent.click(screen.getByRole("button", { name: "New key" }));
    expect(screen.getByLabelText("Key name")).toHaveValue("");
    await userEvent.type(screen.getByLabelText("Key name"), "Laptop CLI");
    await userEvent.click(screen.getByRole("button", { name: "Create API key" }));
    await screen.findByText(CREATED.token);

    // Fails silently when writeText rejects
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();

    // Missing clipboard does nothing
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  } finally {
    if (originalClipboard) {
      Object.defineProperty(navigator, "clipboard", originalClipboard);
    }
  }
});

test("closes on Escape, cancel event, close button, and backdrop click only, restoring focus", async () => {
  render(<DialogHarness />);
  const trigger = screen.getByRole("button", { name: "New key" });

  await userEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Create API key" });
  fireEvent.keyDown(dialog, { key: "Enter" });
  expect(dialog).toHaveAttribute("open");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(document.activeElement).toBe(trigger);

  await userEvent.click(trigger);
  fireEvent(
    screen.getByRole("dialog", { name: "Create API key" }),
    new Event("cancel", { cancelable: true }),
  );
  expect(document.activeElement).toBe(trigger);

  await userEvent.click(trigger);
  const openDialog = screen.getByRole("dialog", { name: "Create API key" });
  fireEvent.click(screen.getByLabelText("Key name"));
  expect(openDialog).toHaveAttribute("open");
  fireEvent.click(openDialog);
  expect(document.activeElement).toBe(trigger);

  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole("button", { name: "Close create API key dialog" }));
  expect(document.activeElement).toBe(trigger);
});

test("supports stage palette, explicit palette prop, showModal/close fallbacks, double-submit guard, and unmount safety", async () => {
  const pending = deferred<{ ok: true; data: CreatedApiKey }>();
  mocks.createKey.mockReturnValue(pending.promise);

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
    const { rerender, container, unmount } = render(
      <div className="landing-stage" data-palette="twilight">
        <CreateKeyDialog open={true} onClose={() => {}} onCreated={() => {}} />
      </div>,
    );
    const dialog = container.querySelector("dialog");
    expect(dialog).toHaveAttribute("open");
    expect(
      (document.querySelector(".landing-dialog-soot-img") as HTMLImageElement).getAttribute("src"),
    ).toBe("/soots/twilight/coat-160.webp");

    rerender(
      <div className="landing-stage" data-palette="twilight">
        <CreateKeyDialog open={true} palette="nocturne" onClose={() => {}} onCreated={() => {}} />
      </div>,
    );
    expect(
      (document.querySelector(".landing-dialog-soot-img") as HTMLImageElement).getAttribute("src"),
    ).toBe("/soots/nocturne/coat-160.webp");

    await userEvent.type(screen.getByLabelText("Key name"), "Concurrent");
    const form = screen.getByLabelText("Key name").closest("form") as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mocks.createKey).toHaveBeenCalledTimes(1);

    rerender(
      <div className="landing-stage" data-palette="twilight">
        <CreateKeyDialog open={false} onClose={() => {}} onCreated={() => {}} />
      </div>,
    );
    expect(dialog).not.toHaveAttribute("open");

    unmount();
    await act(async () => pending.resolve({ ok: true, data: CREATED }));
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

test("copy after unmount does not update state", async () => {
  const writeDeferred = deferred<void>();
  mocks.createKey.mockResolvedValue({ ok: true, data: CREATED });
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: () => writeDeferred.promise },
  });

  try {
    const { unmount } = render(
      <CreateKeyDialog open={true} onClose={() => {}} onCreated={() => {}} />,
    );
    await userEvent.type(screen.getByLabelText("Key name"), "Key");
    await userEvent.click(screen.getByRole("button", { name: "Create API key" }));
    await screen.findByText(CREATED.token);
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));
    unmount();
    await act(async () => writeDeferred.resolve());
  } finally {
    if (originalClipboard) {
      Object.defineProperty(navigator, "clipboard", originalClipboard);
    }
  }
});
