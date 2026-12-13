import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Org } from "@/lib/orgs";
import { SandboxDialog } from "./SandboxDialog";

const mocks = rs.hoisted(() => ({
  createSandbox: rs.fn(),
  renameOrg: rs.fn(),
  deleteSandbox: rs.fn(),
}));

rs.mock("@/lib/orgs", () => ({
  ORG_ERROR_MESSAGES: {
    unauthenticated: "Your session ended.",
    sandbox_limit_reached: "Sandbox limit reached.",
    org_admin_required: "Admin required.",
    unknown: "Something went wrong.",
  },
  isValidOrgName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  createSandbox: mocks.createSandbox,
  renameOrg: mocks.renameOrg,
  deleteSandbox: mocks.deleteSandbox,
}));

const SANDBOX_ORG: Org = {
  id: "sbx-1",
  kind: "sandbox",
  name: "Staging",
  createdBy: "u-1",
  createdAt: 1700000000,
  expiresAt: Math.floor(Date.now() / 1000) + 86400 * 10,
  status: "active",
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mocks.createSandbox.mockReset();
  mocks.renameOrg.mockReset();
  mocks.deleteSandbox.mockReset();
});

test("creates a sandbox with validation, error handling, and success", async () => {
  const onClose = rs.fn();
  const onCreated = rs.fn();
  const onUnauthenticated = rs.fn();
  const createdDef = deferred<{ ok: false; code: "unauthenticated" }>();
  mocks.createSandbox
    .mockReturnValueOnce(createdDef.promise)
    .mockResolvedValueOnce({ ok: false, code: "sandbox_limit_reached" })
    .mockResolvedValueOnce({ ok: true, data: SANDBOX_ORG });

  render(
    <SandboxDialog
      mode={{ kind: "create" }}
      palette="sumi"
      onClose={onClose}
      onCreated={onCreated}
      onUpdated={rs.fn()}
      onDeleted={rs.fn()}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Create sandbox" }));
  expect(screen.getByText(/shorter, plain sandbox name/)).toBeInTheDocument();

  const input = screen.getByLabelText("Sandbox name");
  await userEvent.type(input, "Staging");
  fireEvent.click(screen.getByRole("button", { name: "Create sandbox" }));
  await act(async () => createdDef.resolve({ ok: false, code: "unauthenticated" }));
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("alert")).toHaveTextContent("Your session ended.");

  await userEvent.type(input, " 2");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Create sandbox" }));
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("Sandbox limit reached."),
  );

  fireEvent.click(screen.getByRole("button", { name: "Create sandbox" }));
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith(SANDBOX_ORG));
  expect(onClose).toHaveBeenCalledTimes(1);

  const dialog = screen.getByRole("dialog");
  fireEvent(dialog, new Event("cancel"));
  fireEvent.keyDown(dialog, { key: "Escape" });
  fireEvent.keyDown(dialog, { key: "Enter" });
  fireEvent.click(dialog);
  expect(onClose).toHaveBeenCalledTimes(4);
});

test("views, renames, and deletes a sandbox and handles dialog dismissal", async () => {
  const onClose = rs.fn();
  const onUpdated = rs.fn();
  const onDeleted = rs.fn();
  const onUnauthenticated = rs.fn();

  mocks.renameOrg
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "org_admin_required" })
    .mockResolvedValueOnce({ ok: true, data: { ...SANDBOX_ORG, name: "Staging 2" } });
  mocks.deleteSandbox
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "unknown" })
    .mockResolvedValueOnce({ ok: true, data: { ...SANDBOX_ORG, status: "deleted" } });

  const { rerender } = render(
    <SandboxDialog
      mode={{ kind: "detail", org: SANDBOX_ORG }}
      palette="twilight"
      onClose={onClose}
      onCreated={rs.fn()}
      onUpdated={onUpdated}
      onDeleted={onDeleted}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
  const input = screen.getByLabelText("Sandbox name");
  await userEvent.clear(input);
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByText(/shorter, plain sandbox name/)).toBeInTheDocument();

  await userEvent.type(input, "Staging 2");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  await userEvent.type(input, "!");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Admin required.");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onUpdated).toHaveBeenCalledWith({ ...SANDBOX_ORG, name: "Staging 2" });

  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

  // Switching to a different sandbox resets state
  rerender(
    <SandboxDialog
      mode={{ kind: "detail", org: { ...SANDBOX_ORG, id: "sbx-2", name: "Docs Preview" } }}
      palette="nocturne"
      onClose={onClose}
      onCreated={rs.fn()}
      onUpdated={onUpdated}
      onDeleted={onDeleted}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
  await userEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
  expect(onUnauthenticated).toHaveBeenCalledTimes(2);
  await userEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
  await userEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
  expect(onDeleted).toHaveBeenCalledWith({ ...SANDBOX_ORG, status: "deleted" });

  const inspector = screen.getByRole("complementary", { name: "Docs Preview" });
  expect(inspector).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.keyDown(window, { key: "Enter" });
  const openDialog = document.createElement("dialog");
  openDialog.setAttribute("open", "");
  document.body.appendChild(openDialog);
  fireEvent.keyDown(window, { key: "Escape" });
  openDialog.remove();
  await userEvent.click(screen.getByRole("button", { name: "Close sandbox details" }));
});

test("handles non-showModal dialog fallback, expired sandbox, and unmount during async calls", async () => {
  const origShowModal = HTMLDialogElement.prototype.showModal;
  const origClose = HTMLDialogElement.prototype.close;
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    value: undefined,
    configurable: true,
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    value: undefined,
    configurable: true,
  });

  try {
    const createDef = deferred<{ ok: true; data: Org }>();
    mocks.createSandbox.mockReturnValueOnce(createDef.promise);
    const v1 = render(
      <SandboxDialog
        mode={{ kind: "create" }}
        palette="sumi"
        onClose={rs.fn()}
        onCreated={rs.fn()}
        onUpdated={rs.fn()}
        onDeleted={rs.fn()}
      />,
    );
    await userEvent.type(screen.getByLabelText("Sandbox name"), "Temp");
    fireEvent.click(screen.getByRole("button", { name: "Create sandbox" }));
    v1.unmount();
    await act(async () => createDef.resolve({ ok: true, data: SANDBOX_ORG }));

    const renameDef = deferred<{ ok: true; data: Org }>();
    mocks.renameOrg.mockReturnValueOnce(renameDef.promise);
    const v2 = render(
      <SandboxDialog
        mode={{ kind: "detail", org: SANDBOX_ORG }}
        palette="sumi"
        onClose={rs.fn()}
        onCreated={rs.fn()}
        onUpdated={rs.fn()}
        onDeleted={rs.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    const renameForm = screen.getByLabelText("Sandbox name").closest("form") as HTMLFormElement;
    fireEvent.submit(renameForm);
    fireEvent.submit(renameForm);
    expect(mocks.renameOrg).toHaveBeenCalledTimes(1);
    v2.unmount();
    await act(async () => renameDef.resolve({ ok: true, data: SANDBOX_ORG }));

    const deleteDef = deferred<{ ok: true; data: Org }>();
    mocks.deleteSandbox.mockReturnValueOnce(deleteDef.promise);
    const v3 = render(
      <SandboxDialog
        mode={{
          kind: "detail",
          org: { ...SANDBOX_ORG, status: "expired", expiresAt: undefined },
        }}
        palette="sumi"
        onClose={rs.fn()}
        onCreated={rs.fn()}
        onUpdated={rs.fn()}
        onDeleted={rs.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Rename" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete sandbox" }));
    v3.unmount();
    await act(async () =>
      deleteDef.resolve({ ok: true, data: { ...SANDBOX_ORG, status: "deleted" } }),
    );
  } finally {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      value: origShowModal,
      configurable: true,
    });
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
      value: origClose,
      configurable: true,
    });
  }
});
