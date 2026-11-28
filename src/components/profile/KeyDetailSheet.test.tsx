import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as actualKeys from "@/lib/keys" with { rstest: "importActual" };
import type { ApiKey } from "@/lib/keys";
import { KeyDetailSheet } from "./KeyDetailSheet";

const mocks = rs.hoisted(() => ({
  renameKey: rs.fn(),
  revokeKey: rs.fn(),
}));

rs.mock("@/lib/keys", () => ({
  ...actualKeys,
  renameKey: mocks.renameKey,
  revokeKey: mocks.revokeKey,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const formatExpected = (unixSeconds: number) =>
  new Date(unixSeconds * 1000).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

const ACTIVE_KEY: ApiKey = {
  id: "key_1",
  name: "Laptop CLI",
  scopes: ["default:user", "key:read"],
  status: "active",
  createdAt: 1_700_000_000,
  expiresAt: 1_707_776_000,
};

beforeEach(() => {
  mocks.renameKey.mockReset();
  mocks.revokeKey.mockReset();
});

test("displays active key modal, collapsible scopes, and dismiss controls", async () => {
  const onClose = rs.fn();
  render(<KeyDetailSheet apiKey={ACTIVE_KEY} onClose={onClose} onUpdated={() => {}} />);

  const dialog = screen.getByRole("dialog", { name: "Laptop CLI" });
  expect(dialog).toBeInTheDocument();
  expect(screen.getByText("API Key")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Laptop CLI" })).toBeInTheDocument();
  expect(screen.getByText("Active")).toBeInTheDocument();
  expect(screen.getByText(formatExpected(ACTIVE_KEY.createdAt))).toBeInTheDocument();
  expect(screen.getByText(formatExpected(ACTIVE_KEY.expiresAt))).toBeInTheDocument();

  // Scopes are collapsed by default so primary actions stay visible
  const scopesToggle = screen.getByRole("button", { name: /Scopes/ });
  expect(scopesToggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("default:user")).not.toBeInTheDocument();

  await userEvent.click(scopesToggle);
  expect(scopesToggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("default:user")).toBeInTheDocument();
  expect(screen.getByText("key:read")).toBeInTheDocument();

  await userEvent.click(scopesToggle);
  expect(scopesToggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("default:user")).not.toBeInTheDocument();

  expect(screen.getByRole("button", { name: "Rename" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Revoke key" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Close key details" }));
  fireEvent.keyDown(dialog, { key: "Enter" });
  fireEvent.keyDown(dialog, { key: "Escape" });
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  fireEvent.click(screen.getByRole("heading", { name: "Laptop CLI" }));
  fireEvent.click(dialog);
  expect(onClose).toHaveBeenCalledTimes(4);
});

test("falls back to open attribute when showModal and close are unavailable", () => {
  const origShowModal = HTMLDialogElement.prototype.showModal;
  const origClose = HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.showModal = undefined as unknown as typeof origShowModal;
  HTMLDialogElement.prototype.close = undefined as unknown as typeof origClose;

  try {
    const { unmount } = render(
      <KeyDetailSheet apiKey={ACTIVE_KEY} onClose={() => {}} onUpdated={() => {}} />,
    );
    const dialog = screen.getByRole("dialog", { name: "Laptop CLI" });
    expect(dialog).toHaveAttribute("open");
    unmount();
    expect(dialog).not.toHaveAttribute("open");
  } finally {
    HTMLDialogElement.prototype.showModal = origShowModal;
    HTMLDialogElement.prototype.close = origClose;
  }
});

test("renders revoked and expired keys without rename or revoke actions", () => {
  const revoked: ApiKey = {
    ...ACTIVE_KEY,
    id: "key_2",
    status: "revoked",
    revokedAt: 1_705_000_000,
    scopes: [],
  };
  const { rerender } = render(
    <KeyDetailSheet apiKey={revoked} onClose={() => {}} onUpdated={() => {}} />,
  );
  expect(screen.getByText("Revoked", { selector: ".profile-status-pill" })).toBeInTheDocument();
  expect(screen.getByText(formatExpected(1_705_000_000))).toBeInTheDocument();
  expect(screen.getByText("None")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Rename" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Revoke key" })).not.toBeInTheDocument();

  rerender(
    <KeyDetailSheet
      apiKey={{ ...ACTIVE_KEY, id: "key_3", status: "expired" }}
      onClose={() => {}}
      onUpdated={() => {}}
    />,
  );
  expect(screen.getByText("Expired")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Rename" })).not.toBeInTheDocument();
});

test("renames an active key inline with validation, cancel, and error handling", async () => {
  const onUpdated = rs.fn();
  const onUnauthenticated = rs.fn();
  const pending = deferred<{ ok: true; data: ApiKey }>();
  mocks.renameKey
    .mockResolvedValueOnce({ ok: false, code: "invalid_key_name" })
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockReturnValueOnce(pending.promise);

  render(
    <KeyDetailSheet
      apiKey={ACTIVE_KEY}
      onClose={() => {}}
      onUpdated={onUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
  const input = screen.getByLabelText("Key name");
  await waitFor(() => expect(document.activeElement).toBe(input));
  expect(input).toHaveValue("Laptop CLI");

  // Cancel returns to view mode
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByLabelText("Key name")).not.toBeInTheDocument();

  // Reopen rename and test empty + invalid name validation
  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
  await userEvent.clear(screen.getByLabelText("Key name"));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByText("Please enter a name for this API key.")).toBeInTheDocument();
  expect(mocks.renameKey).not.toHaveBeenCalled();

  await userEvent.type(screen.getByLabelText("Key name"), "x".repeat(257));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(
    screen.getByText("Key names must be 256 characters or fewer without control characters."),
  ).toBeInTheDocument();

  // Server error and edit clearing
  await userEvent.clear(screen.getByLabelText("Key name"));
  await userEvent.type(screen.getByLabelText("Key name"), "Valid Name");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/1 and 256/);

  await userEvent.type(screen.getByLabelText("Key name"), "!");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  // Unauthenticated error calls callback
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);

  // Success + double-submit guard
  const form = screen.getByLabelText("Key name").closest("form") as HTMLFormElement;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(mocks.renameKey).toHaveBeenCalledTimes(3);
  expect(screen.getByRole("status")).toHaveTextContent("Saving key name…");

  const updated: ApiKey = { ...ACTIVE_KEY, name: "Valid Name!" };
  await act(async () => pending.resolve({ ok: true, data: updated }));

  expect(onUpdated).toHaveBeenCalledWith(updated);
  expect(screen.queryByLabelText("Key name")).not.toBeInTheDocument();
});

test("revokes an active key after inline confirmation and handles errors", async () => {
  const onUpdated = rs.fn();
  const onUnauthenticated = rs.fn();
  const pending = deferred<{ ok: true; data: ApiKey }>();
  mocks.revokeKey
    .mockResolvedValueOnce({ ok: false, code: "network" })
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockReturnValueOnce(pending.promise);

  render(
    <KeyDetailSheet
      apiKey={ACTIVE_KEY}
      onClose={() => {}}
      onUpdated={onUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Revoke key" }));
  expect(
    screen.getByText("Revoke this key? Any app or script using it will stop working."),
  ).toBeInTheDocument();

  // Cancel returns to view mode
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(
    screen.queryByText("Revoke this key? Any app or script using it will stop working."),
  ).not.toBeInTheDocument();

  // Confirm -> network error
  await userEvent.click(screen.getByRole("button", { name: "Revoke key" }));
  await userEvent.click(screen.getByRole("button", { name: "Revoke key" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/Can't reach the server/);

  // Confirm -> unauthenticated
  await userEvent.click(screen.getByRole("button", { name: "Revoke key" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);

  // Confirm -> waiting + double-click guard + success
  const confirmBtn = screen.getByRole("button", { name: "Revoke key" });
  act(() => {
    confirmBtn.click();
    confirmBtn.click();
  });
  expect(mocks.revokeKey).toHaveBeenCalledTimes(3);
  expect(screen.getByRole("status")).toHaveTextContent("Revoking API key…");

  const revoked: ApiKey = { ...ACTIVE_KEY, status: "revoked", revokedAt: 1_706_000_000 };
  await act(async () => pending.resolve({ ok: true, data: revoked }));
  expect(onUpdated).toHaveBeenCalledWith(revoked);
});

test("resets mode when switching keys and ignores completions after unmount", async () => {
  const renamePending = deferred<{ ok: true; data: ApiKey }>();
  const revokePending = deferred<{ ok: true; data: ApiKey }>();
  mocks.renameKey.mockReturnValue(renamePending.promise);
  mocks.revokeKey.mockReturnValue(revokePending.promise);

  const onUpdated = rs.fn();
  const { rerender, unmount } = render(
    <KeyDetailSheet apiKey={ACTIVE_KEY} onClose={() => {}} onUpdated={onUpdated} />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
  expect(screen.getByLabelText("Key name")).toBeInTheDocument();

  // Selecting a different key resets back to view mode
  rerender(
    <KeyDetailSheet
      apiKey={{ ...ACTIVE_KEY, id: "key_2", name: "Other key" }}
      onClose={() => {}}
      onUpdated={onUpdated}
    />,
  );
  expect(screen.queryByLabelText("Key name")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Other key" })).toBeInTheDocument();

  // Unmount during rename
  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  unmount();
  await act(async () => renamePending.resolve({ ok: true, data: ACTIVE_KEY }));
  expect(onUpdated).not.toHaveBeenCalled();

  // Unmount during revoke
  const second = render(
    <KeyDetailSheet apiKey={ACTIVE_KEY} onClose={() => {}} onUpdated={onUpdated} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Revoke key" }));
  await userEvent.click(screen.getByRole("button", { name: "Revoke key" }));
  second.unmount();
  await act(async () => revokePending.resolve({ ok: true, data: ACTIVE_KEY }));
  expect(onUpdated).not.toHaveBeenCalled();
});
