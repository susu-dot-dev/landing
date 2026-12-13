import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import type { CreatedAgent } from "@/lib/agents";
import type { Org } from "@/lib/orgs";
import * as actualPictureLibrary from "@/lib/pictureLibrary" with { rstest: "importActual" };
import { CreateAgentDialog } from "./CreateAgentDialog";

const mocks = rs.hoisted(() => ({
  createAgent: rs.fn(),
  listLibraryPictures: rs.fn(),
  uploadLibraryPicture: rs.fn(),
}));

rs.mock("@/lib/pictureLibrary", () => ({
  ...actualPictureLibrary,
  listLibraryPictures: mocks.listLibraryPictures,
  uploadLibraryPicture: mocks.uploadLibraryPicture,
}));

rs.mock("@/lib/agents", () => ({
  AGENT_ERROR_MESSAGES: {
    unauthenticated: "Your session ended.",
    agent_limit_reached: "Agent limit reached.",
    invalid_picture: "That picture selection isn't valid.",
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
    {
      id: "agent:read",
      label: "Inspect agents",
      shortLabel: "Inspect agents",
      description: "List agents.",
      target: "auth",
      group: "workspace",
    },
  ],
  AGENT_SCOPE_PRESETS: [
    {
      id: "standard",
      label: "Standard",
      description: "Standard access.",
      permissions: ["pages:read", "agent:read"],
    },
    {
      id: "read_only",
      label: "Read-only",
      description: "Read-only access.",
      permissions: ["pages:read"],
    },
  ],
  AGENT_SPRITES: [
    { id: "courier", label: "Fumi" },
    { id: "sari", label: "Tara" },
  ],
  DEFAULT_AGENT_SCOPE_PRESET: "standard",
  DEFAULT_AGENT_SPRITE: "courier",
  isValidAgentName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  permissionLabel: (id: string) => (id === "pages:read" ? "Read pages" : "Inspect agents"),
  resolveStandardPermissions: () => ["pages:read", "agent:read"],
  splitAgentPermissions: (ids: readonly string[]) => ({
    scopes: ids.filter((id) => id === "agent:read"),
    appScopes: ids.filter((id) => id === "pages:read"),
  }),
  createAgent: mocks.createAgent,
}));

function makeSandbox(id: string, name: string, status: "active" | "expired" = "active"): Org {
  return {
    id,
    kind: "sandbox",
    name,
    createdBy: "u-1",
    createdAt: 1700000000,
    expiresAt: 1800000000,
    status,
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
  mocks.createAgent.mockReset();
  mocks.listLibraryPictures.mockReset().mockResolvedValue({ ok: true, data: { pictures: [] } });
});

test("validates name, picks sprite/sandbox/custom permissions, creates agent, and copies one-time key", async () => {
  const created: CreatedAgent = {
    agent: {
      id: "ag-new",
      name: "Docs Helper",
      scopes: [],
      appScopes: ["pages:read"],
      status: "active",
      createdAt: 1700000000,
      labels: [],
      sandboxId: "sbx-1",
      picture: "sprite:sari",
    },
    key: {
      id: "k-1",
      token: "susu_agent_secret_123",
      scopes: [],
      expiresAt: 1800000000,
    },
  };
  mocks.createAgent.mockResolvedValueOnce({ ok: true, data: created });

  const writeText = rs.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });

  const onCreated = rs.fn();
  const onClose = rs.fn();
  const triggerRef = createRef<HTMLButtonElement>();

  const { rerender, unmount } = render(
    <div className="landing-stage" data-palette="twilight">
      <button ref={triggerRef} type="button">
        Trigger
      </button>
      <CreateAgentDialog
        open
        sandboxes={[makeSandbox("sbx-1", "Staging"), makeSandbox("sbx-old", "Expired", "expired")]}
        triggerRef={triggerRef}
        onClose={onClose}
        onCreated={onCreated}
      />
    </div>,
  );

  // Default name is "Agent" and hidden under Customize; clearing it shows validation hints
  await userEvent.click(screen.getByRole("button", { name: "Customize" }));
  const nameInput = screen.getByLabelText("Agent name");
  expect(nameInput).toHaveValue("Agent");
  await userEvent.clear(nameInput);
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(screen.getByText("Please enter a name for this agent.")).toBeInTheDocument();

  await userEvent.type(screen.getByLabelText("Agent name"), "x".repeat(260));
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(
    screen.getByText("Please enter a shorter, plain agent name without invisible characters."),
  ).toBeInTheDocument();

  await userEvent.clear(screen.getByLabelText("Agent name"));
  await userEvent.type(screen.getByLabelText("Agent name"), "Docs Helper");

  // Shuffle, pick Tara sprite and Staging sandbox
  await userEvent.click(screen.getByRole("button", { name: "Shuffle" }));
  await userEvent.click(screen.getByRole("button", { name: "Tara" }));
  await userEvent.selectOptions(screen.getByLabelText("Sandbox (optional)"), "sbx-1");

  // Switch presets and toggle custom permissions
  await userEvent.click(screen.getByRole("button", { name: "Read-only" }));
  await userEvent.click(screen.getByRole("button", { name: "Custom" }));
  const readPagesCheckbox = screen.getByRole("checkbox", { name: /Read pages/ });
  expect(readPagesCheckbox).toBeChecked();
  await userEvent.click(readPagesCheckbox);
  expect(readPagesCheckbox).not.toBeChecked();
  await userEvent.click(readPagesCheckbox);

  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(mocks.createAgent).toHaveBeenCalledWith({
    name: "Docs Helper",
    scopes: [],
    appScopes: ["pages:read"],
    picture: "sprite:sari",
    sandboxId: "sbx-1",
  });
  expect(onCreated).toHaveBeenCalledWith(created);

  // One-time token reveal + Copy
  expect(screen.getByText("susu_agent_secret_123")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Copy" }));
  expect(writeText).toHaveBeenCalledWith("susu_agent_secret_123");
  expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();

  // Clipboard error is silently swallowed, and unmounting mid-copy does not update state
  writeText.mockRejectedValueOnce(new Error("denied"));
  await userEvent.click(screen.getByRole("button", { name: "Copied" }));

  const pendingCopy = deferred<void>();
  writeText.mockReturnValueOnce(pendingCopy.promise);
  await userEvent.click(screen.getByRole("button", { name: "Copied" }));

  // Closing restores focus to triggerRef
  rerender(
    <div className="landing-stage" data-palette="twilight">
      <button ref={triggerRef} type="button">
        Trigger
      </button>
      <CreateAgentDialog
        open={false}
        triggerRef={triggerRef}
        onClose={onClose}
        onCreated={onCreated}
      />
    </div>,
  );
  expect(document.activeElement).toBe(triggerRef.current);
  unmount();
  await act(async () => pendingCopy.resolve(undefined));
});

test("handles API errors, unauthenticated callback, in-flight guard, dialog dismiss events, and fallback dialog methods", async () => {
  const onClose = rs.fn();
  const onUnauthenticated = rs.fn();
  const pending = deferred<{ ok: false; code: "unauthenticated" }>();
  mocks.createAgent.mockReturnValueOnce(pending.promise);

  const { container, unmount } = render(
    <CreateAgentDialog
      open
      palette="nocturne"
      onClose={onClose}
      onCreated={rs.fn()}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  const dialog = container.querySelector("dialog") as HTMLDialogElement;
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(onClose).toHaveBeenCalledTimes(1);

  fireEvent.keyDown(dialog, { key: "Enter" });
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(2);

  fireEvent.click(dialog);
  expect(onClose).toHaveBeenCalledTimes(3);

  await userEvent.click(screen.getByRole("button", { name: "Customize" }));
  await userEvent.clear(screen.getByLabelText("Agent name"));
  await userEvent.type(screen.getByLabelText("Agent name"), "Bot");
  const submitBtn = screen.getByRole("button", { name: "Create agent" });
  await userEvent.click(submitBtn);
  fireEvent.submit(submitBtn.closest("form") as HTMLFormElement);
  expect(screen.getByText("Creating agent…")).toBeInTheDocument();
  expect(mocks.createAgent).toHaveBeenCalledTimes(1);

  await act(async () => pending.resolve({ ok: false, code: "unauthenticated" }));
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("alert")).toHaveTextContent("Your session ended.");

  // Error clears when editing name, changing scope mode, or toggling a custom permission
  await userEvent.type(screen.getByLabelText("Agent name"), "2");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  mocks.createAgent.mockResolvedValueOnce({ ok: false, code: "agent_limit_reached" });
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Agent limit reached.");
  await userEvent.click(screen.getByRole("button", { name: "Custom" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  mocks.createAgent.mockResolvedValueOnce({ ok: false, code: "agent_limit_reached" });
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Agent limit reached.");
  await userEvent.click(screen.getByRole("checkbox", { name: /Read pages/ }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  // Unmount during in-flight request
  const pending2 = deferred<{ ok: false; code: "unknown" }>();
  mocks.createAgent.mockReturnValueOnce(pending2.promise);
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  unmount();
  await act(async () => pending2.resolve({ ok: false, code: "unknown" }));
});

test("supports environments without showModal/close and missing clipboard", async () => {
  const origShowModal = HTMLDialogElement.prototype.showModal;
  const origClose = HTMLDialogElement.prototype.close;
  // @ts-expect-error testing fallback when showModal/close are absent
  HTMLDialogElement.prototype.showModal = undefined;
  // @ts-expect-error testing fallback when showModal/close are absent
  HTMLDialogElement.prototype.close = undefined;

  Object.defineProperty(navigator, "clipboard", {
    value: undefined,
    configurable: true,
  });

  const created: CreatedAgent = {
    agent: {
      id: "ag-fb",
      name: "Fallback",
      scopes: ["agent:read"],
      appScopes: ["pages:read"],
      status: "active",
      createdAt: 1700000000,
      labels: [],
    },
    key: { id: "k-fb", token: "tok", scopes: ["agent:read"], expiresAt: 1800000000 },
  };
  mocks.createAgent.mockResolvedValueOnce({ ok: true, data: created });

  const { rerender } = render(<CreateAgentDialog open onClose={rs.fn()} onCreated={rs.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  await userEvent.click(screen.getByRole("button", { name: "Copy" }));

  rerender(<CreateAgentDialog open={false} onClose={rs.fn()} onCreated={rs.fn()} />);

  HTMLDialogElement.prototype.showModal = origShowModal;
  HTMLDialogElement.prototype.close = origClose;
});

test("rejects invalid empty monogram and allows creating an agent with a monogram", async () => {
  const created: CreatedAgent = {
    agent: {
      id: "ag-mono",
      name: "Mono Bot",
      scopes: ["agent:read"],
      appScopes: ["pages:read"],
      status: "active",
      createdAt: 1700000000,
      labels: [],
      picture: "monogram:moss:MB",
    },
    key: { id: "k-m", token: "tok", scopes: ["agent:read"], expiresAt: 1800000000 },
  };
  mocks.createAgent.mockResolvedValueOnce({ ok: true, data: created });

  render(<CreateAgentDialog open onClose={rs.fn()} onCreated={rs.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Customize" }));
  await userEvent.clear(screen.getByLabelText("Agent name"));
  await userEvent.type(screen.getByLabelText("Agent name"), "Mono Bot");
  await userEvent.click(screen.getByRole("button", { name: "Initials" }));
  await userEvent.clear(screen.getByLabelText(/Initials/));
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(screen.getByRole("alert")).toHaveTextContent(/picture selection isn't valid/);

  await userEvent.click(screen.getByRole("button", { name: "Shuffle" }));
  expect(screen.queryByRole("alert")).toBeNull();

  await userEvent.click(screen.getByRole("button", { name: "Initials" }));
  await userEvent.clear(screen.getByLabelText(/Initials/));
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(screen.getByRole("alert")).toHaveTextContent(/picture selection isn't valid/);
  await userEvent.click(screen.getByRole("button", { name: "Initials" }));
  expect(screen.queryByRole("alert")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Initials" }));
  await userEvent.clear(screen.getByLabelText(/Initials/));
  await userEvent.type(screen.getByLabelText(/Initials/), "MB");
  await userEvent.click(screen.getByRole("button", { name: "Moss" }));
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(mocks.createAgent).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Mono Bot", picture: "monogram:moss:MB" }),
  );
});

test("handles staged photo upload failure on create", async () => {
  const onUnauthenticated = rs.fn();
  let resolveUpload!: (v: unknown) => void;
  mocks.uploadLibraryPicture
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "picture_limit_reached" })
    .mockImplementationOnce(() => new Promise((r) => (resolveUpload = r)));

  const { container, unmount } = render(
    <CreateAgentDialog
      open
      onClose={rs.fn()}
      onCreated={rs.fn()}
      onUnauthenticated={onUnauthenticated}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Customize" }));
  const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(fileInput, {
    target: { files: [new File(["png"], "a.png", { type: "image/png" })] },
  });
  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);

  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/50-photo limit/);

  await userEvent.click(screen.getByRole("button", { name: "Create agent" }));
  unmount();
  resolveUpload({ ok: false, code: "unavailable" });
});
