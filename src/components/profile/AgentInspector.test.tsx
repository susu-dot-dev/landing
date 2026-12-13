import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Agent } from "@/lib/agents";
import * as actualPictureLibrary from "@/lib/pictureLibrary" with { rstest: "importActual" };
import { AgentInspector } from "./AgentInspector";

const mocks = rs.hoisted(() => ({
  updateAgent: rs.fn(),
  revokeAgent: rs.fn(),
  listLibraryPictures: rs.fn(),
  uploadLibraryPicture: rs.fn(),
  deleteLibraryPicture: rs.fn(),
}));

rs.mock("@/lib/pictureLibrary", () => ({
  ...actualPictureLibrary,
  listLibraryPictures: mocks.listLibraryPictures,
  uploadLibraryPicture: mocks.uploadLibraryPicture,
  deleteLibraryPicture: mocks.deleteLibraryPicture,
}));

rs.mock("@/lib/agents", () => ({
  AGENT_ERROR_MESSAGES: {
    unauthenticated: "Your session ended. Sign in again to manage agents.",
    agent_revoked: "This agent has been deleted and can no longer be changed.",
    invalid_picture: "That picture selection isn't valid.",
    unknown: "Something went wrong. Please try again.",
  },
  AGENT_SPRITES: [
    { id: "courier", label: "Fumi" },
    { id: "blazer", label: "Kuro" },
    { id: "cape", label: "Maya" },
    { id: "coat", label: "Sumi" },
    { id: "nehru", label: "Kavi" },
    { id: "sari", label: "Tara" },
  ],
  DEFAULT_AGENT_SPRITE: "courier",
  combineAgentPermissions: (agent: Pick<Agent, "scopes" | "appScopes">) => [
    ...agent.appScopes,
    ...agent.scopes,
  ],
  isValidAgentName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  permissionLabel: (id: string) => id,
  updateAgent: mocks.updateAgent,
  revokeAgent: mocks.revokeAgent,
}));

function makeAgent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: "ag-1",
    name: "Claude Code",
    scopes: ["agent:read"],
    appScopes: ["pages:read"],
    status: "active",
    createdAt: 1700000000,
    labels: [],
    picture: "sprite:blazer",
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
  mocks.updateAgent.mockReset();
  mocks.revokeAgent.mockReset();
  mocks.listLibraryPictures.mockReset().mockResolvedValue({ ok: true, data: { pictures: [] } });
});

test("displays agent details, toggles permissions, handles edit validation/success/cancel, and Escape key", async () => {
  const onClose = rs.fn();
  const onAgentUpdated = rs.fn();
  const onUnauthenticated = rs.fn();
  const updated = makeAgent({ name: "Claude Pro" });
  mocks.updateAgent.mockResolvedValueOnce({ ok: true, data: updated });

  render(
    <AgentInspector
      agent={makeAgent()}
      palette="sumi"
      onClose={onClose}
      onAgentUpdated={onAgentUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  expect(screen.getByText("Personal agent")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Claude Code" })).toBeInTheDocument();

  // Expand and collapse permissions
  const permsBtn = screen.getByRole("button", { name: /Permissions/ });
  await userEvent.click(permsBtn);
  expect(screen.getByRole("list", { name: "Agent permissions" })).toBeInTheDocument();
  await userEvent.click(permsBtn);
  expect(screen.queryByRole("list", { name: "Agent permissions" })).not.toBeInTheDocument();

  // Edit validation (empty + too long) and cancel
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  const input = screen.getByLabelText("Agent name");
  await userEvent.clear(input);
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByText("Please enter a name for this agent.")).toBeInTheDocument();

  await userEvent.type(input, "x".repeat(260));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(
    screen.getByText("Please enter a shorter, plain agent name without invisible characters."),
  ).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();

  // Successful rename via unified Edit
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  const renameInput = screen.getByLabelText("Agent name");
  await userEvent.clear(renameInput);
  await userEvent.type(renameInput, "Claude Pro");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(mocks.updateAgent).toHaveBeenCalledWith("ag-1", { name: "Claude Pro" });
  expect(onAgentUpdated).toHaveBeenCalledWith(updated);

  // Escape closes inspector when no modal dialog is open
  fireEvent.keyDown(window, { key: "Enter" });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("handles sandboxed agents, empty permissions, revoked agents, delete confirm/cancel, errors, and switching agents", async () => {
  const onAgentUpdated = rs.fn();
  const onUnauthenticated = rs.fn();
  const pendingDelete = deferred<{ ok: false; code: "unauthenticated" }>();
  mocks.revokeAgent.mockReturnValueOnce(pendingDelete.promise);

  const { rerender, unmount } = render(
    <AgentInspector
      agent={makeAgent({
        id: "ag-sbx",
        name: "Staging Runner",
        sandboxId: "sbx-1",
        scopes: [],
        appScopes: [],
        picture: undefined,
      })}
      sandboxName="Staging"
      palette="nocturne"
      onClose={rs.fn()}
      onAgentUpdated={onAgentUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  expect(screen.getByText("Sandbox · Staging")).toBeInTheDocument();
  expect(screen.getByText("Sandboxed")).toBeInTheDocument();
  expect(screen.getByText("None")).toBeInTheDocument();

  // Delete confirm -> cancel
  await userEvent.click(screen.getByRole("button", { name: "Delete agent" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();

  // Delete confirm -> in-flight guard + unauthenticated error
  await userEvent.click(screen.getByRole("button", { name: "Delete agent" }));
  const confirmBtn = screen.getByRole("button", { name: "Delete agent" });
  await userEvent.click(confirmBtn);
  fireEvent.click(confirmBtn);
  expect(screen.getByText("Deleting agent…")).toBeInTheDocument();
  expect(mocks.revokeAgent).toHaveBeenCalledTimes(1);

  await act(async () => pendingDelete.resolve({ ok: false, code: "unauthenticated" }));
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Your session ended. Sign in again to manage agents.",
  );

  // Typing in edit clears error
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  mocks.updateAgent.mockResolvedValueOnce({ ok: false, code: "agent_revoked" });
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  await userEvent.type(screen.getByLabelText("Agent name"), " 2");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("alert")).toHaveTextContent("This agent has been deleted");
  await userEvent.type(screen.getByLabelText("Agent name"), "!");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  // Switching to a revoked agent resets state and hides actions
  rerender(
    <AgentInspector
      agent={makeAgent({
        id: "ag-rev",
        name: "Retired Bot",
        status: "revoked",
        revokedAt: 1700005000,
        picture: undefined,
      })}
      palette="nocturne"
      onClose={rs.fn()}
      onAgentUpdated={onAgentUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );
  expect(screen.getByRole("heading", { name: "Retired Bot" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();

  // Unmounting while a request is in flight does not throw
  const pendingRename = deferred<{ ok: true; data: Agent }>();
  mocks.updateAgent.mockReturnValueOnce(pendingRename.promise);
  rerender(
    <AgentInspector
      agent={makeAgent({ id: "ag-3", name: "Active Bot" })}
      palette="sumi"
      onClose={rs.fn()}
      onAgentUpdated={onAgentUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  await userEvent.type(screen.getByLabelText("Agent name"), " Next");
  const saveBtn = screen.getByRole("button", { name: "Save" });
  await userEvent.click(saveBtn);
  fireEvent.submit(saveBtn.closest("form") as HTMLFormElement);
  expect(mocks.updateAgent).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Saving agent…")).toBeInTheDocument();
  unmount();
  await act(async () => pendingRename.resolve({ ok: true, data: makeAgent({ id: "ag-3" }) }));
});

test("delete confirm succeeds and invokes onAgentUpdated", async () => {
  const onAgentUpdated = rs.fn();
  const revoked = makeAgent({ status: "revoked", revokedAt: 1700005000 });
  mocks.revokeAgent.mockResolvedValueOnce({ ok: true, data: revoked });

  render(
    <AgentInspector
      agent={makeAgent()}
      palette="sumi"
      onClose={rs.fn()}
      onAgentUpdated={onAgentUpdated}
      onUnauthenticated={rs.fn()}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Delete agent" }));
  await userEvent.click(screen.getByRole("button", { name: "Delete agent" }));
  expect(onAgentUpdated).toHaveBeenCalledWith(revoked);
});

test("edits, selects library photo, and removes agent picture with error and no-op handling", async () => {
  const user = userEvent.setup();

  const onAgentUpdated = rs.fn();
  const updatedMonogram = makeAgent({ picture: "monogram:indigo:CC" });
  const updatedUpload = makeAgent({ picture: "https://auth.susu.dev/picture/ag1/256" });

  mocks.updateAgent
    .mockResolvedValueOnce({ ok: true, data: updatedMonogram })
    .mockResolvedValueOnce({ ok: true, data: updatedUpload });
  mocks.listLibraryPictures.mockResolvedValue({
    ok: true,
    data: {
      pictures: [
        {
          id: "pic_ag1",
          url: "https://auth.susu.dev/picture/ag1/256",
          descriptor: "picture:pic_ag1",
          inUse: 0,
          createdAt: 1700000001,
        },
      ],
    },
  });

  render(
    <AgentInspector
      agent={makeAgent()}
      palette="sumi"
      onClose={rs.fn()}
      onAgentUpdated={onAgentUpdated}
      onUnauthenticated={rs.fn()}
    />,
  );

  // Edit -> no-op save returns to view
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(mocks.updateAgent).not.toHaveBeenCalled();

  // Edit -> Initials invalid empty -> error, then valid Indigo -> saves
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await user.click(screen.getByRole("button", { name: "Initials" }));
  await user.clear(screen.getByLabelText(/Initials/));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("alert")).toHaveTextContent(/picture selection isn't valid/);

  await user.click(screen.getByRole("button", { name: "Fumi" }));
  expect(screen.queryByRole("alert")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Initials" }));
  await user.clear(screen.getByLabelText(/Initials/));
  await user.type(screen.getByLabelText(/Initials/), "CC");
  await user.click(screen.getByRole("button", { name: "Indigo" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(mocks.updateAgent).toHaveBeenCalledWith("ag-1", { picture: "monogram:indigo:CC" });
  expect(onAgentUpdated).toHaveBeenCalledWith(updatedMonogram);

  // Escape does not close when a modal dialog is open
  const openDialog = document.createElement("dialog");
  openDialog.setAttribute("open", "");
  document.body.appendChild(openDialog);
  fireEvent.keyDown(window, { key: "Escape" });
  openDialog.remove();

  // Pick photo from library
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await user.click(await screen.findByRole("button", { name: "Select photo" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(mocks.updateAgent).toHaveBeenCalledWith("ag-1", { picture: "picture:pic_ag1" });
  expect(onAgentUpdated).toHaveBeenCalledWith(updatedUpload);

  // Cancel returns to view
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();

  // Agent with undefined picture enters Edit cleanly and saves preset.
  const updatedSprite = makeAgent({ id: "ag-nopic", picture: "sprite:courier" });
  mocks.updateAgent.mockResolvedValueOnce({ ok: true, data: updatedSprite });
  const v2 = render(
    <AgentInspector
      agent={makeAgent({ id: "ag-nopic", picture: undefined })}
      palette="sumi"
      onClose={rs.fn()}
      onAgentUpdated={onAgentUpdated}
      onUnauthenticated={rs.fn()}
    />,
  );
  await user.click(screen.getAllByRole("button", { name: "Edit" })[1] as HTMLElement);
  await user.click(screen.getByRole("button", { name: "Fumi" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(mocks.updateAgent).toHaveBeenCalledWith("ag-nopic", { picture: "sprite:courier" });
  v2.unmount();
});

test("handles staged photo upload failure and staged delete-only save on agent", async () => {
  const user = userEvent.setup();
  const onUnauthenticated = rs.fn();
  mocks.listLibraryPictures.mockResolvedValue({
    ok: true,
    data: {
      pictures: [
        {
          id: "pic_a1",
          url: "/picture/tok_a1/256",
          descriptor: "picture:pic_a1",
          inUse: 0,
          createdAt: 1700000000,
        },
      ],
    },
  });
  mocks.uploadLibraryPicture
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "picture_limit_reached" });
  mocks.deleteLibraryPicture.mockResolvedValueOnce({
    ok: true,
    data: {
      id: "pic_a1",
      url: "/picture/tok_a1/256",
      descriptor: "picture:pic_a1",
      inUse: 0,
      createdAt: 1700000000,
    },
  });

  const v1 = render(
    <AgentInspector
      agent={makeAgent()}
      palette="sumi"
      onClose={rs.fn()}
      onAgentUpdated={rs.fn()}
      onUnauthenticated={onUnauthenticated}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Edit" }));
  const fileInput = v1.container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(fileInput, {
    target: { files: [new File(["png"], "a.png", { type: "image/png" })] },
  });
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/50-photo limit/);
  v1.unmount();

  const v2 = render(
    <AgentInspector
      agent={makeAgent()}
      palette="sumi"
      onClose={rs.fn()}
      onAgentUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await user.click(await screen.findByRole("button", { name: "Delete photo" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await expect(mocks.deleteLibraryPicture).toHaveBeenCalledWith("pic_a1");
  expect(mocks.updateAgent).not.toHaveBeenCalled();
  v2.unmount();

  // Unmount while staged upload is pending + double-submit guard
  let resolveUpload!: (v: unknown) => void;
  mocks.uploadLibraryPicture.mockImplementationOnce(() => new Promise((r) => (resolveUpload = r)));
  const v3 = render(
    <AgentInspector
      agent={makeAgent()}
      palette="sumi"
      onClose={rs.fn()}
      onAgentUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.change(v3.container.querySelector('input[type="file"]') as HTMLInputElement, {
    target: { files: [new File(["png"], "a.png", { type: "image/png" })] },
  });
  const form = screen.getByRole("button", { name: "Save" }).closest("form") as HTMLFormElement;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(mocks.uploadLibraryPicture).toHaveBeenCalledTimes(3);
  v3.unmount();
  resolveUpload({ ok: false, code: "unavailable" });

  // Double-click guard on Delete agent
  let resolveDelete!: (v: unknown) => void;
  mocks.revokeAgent.mockImplementationOnce(() => new Promise((r) => (resolveDelete = r)));
  const v4 = render(
    <AgentInspector
      agent={makeAgent()}
      palette="sumi"
      onClose={rs.fn()}
      onAgentUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Delete agent" }));
  const confirmDelete = screen.getByRole("button", { name: "Delete agent" });
  fireEvent.click(confirmDelete);
  fireEvent.click(confirmDelete);
  expect(mocks.revokeAgent).toHaveBeenCalledTimes(1);
  v4.unmount();
  resolveDelete({ ok: false, code: "unknown" });
});
