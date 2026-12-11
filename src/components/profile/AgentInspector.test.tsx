import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Agent } from "@/lib/agents";
import { AgentInspector } from "./AgentInspector";

const mocks = rs.hoisted(() => ({
  renameAgent: rs.fn(),
  revokeAgent: rs.fn(),
}));

rs.mock("@/lib/agents", () => ({
  AGENT_ERROR_MESSAGES: {
    unauthenticated: "Your session ended. Sign in again to manage agents.",
    agent_revoked: "This agent has been deleted and can no longer be changed.",
    unknown: "Something went wrong. Please try again.",
  },
  DEFAULT_AGENT_SPRITE: "courier",
  combineAgentPermissions: (agent: Pick<Agent, "scopes" | "appScopes">) => [
    ...agent.appScopes,
    ...agent.scopes,
  ],
  isValidAgentName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  permissionLabel: (id: string) => id,
  renameAgent: mocks.renameAgent,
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
    profile: { sprite: "blazer" },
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
  mocks.renameAgent.mockReset();
  mocks.revokeAgent.mockReset();
});

test("displays agent details, toggles permissions, handles rename validation/success/cancel, and Escape key", async () => {
  const onClose = rs.fn();
  const onAgentUpdated = rs.fn();
  const onUnauthenticated = rs.fn();
  const updated = makeAgent({ name: "Claude Pro" });
  mocks.renameAgent.mockResolvedValueOnce({ ok: true, data: updated });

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

  // Rename validation (empty + too long) and cancel
  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
  const input = screen.getByLabelText("Agent name");
  await userEvent.clear(input);
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByText("Please enter a name for this agent.")).toBeInTheDocument();

  await userEvent.type(input, "x".repeat(260));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(
    screen.getByText("Agent names must be 256 characters or fewer without control characters."),
  ).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("button", { name: "Rename" })).toBeInTheDocument();

  // Successful rename
  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
  const renameInput = screen.getByLabelText("Agent name");
  await userEvent.clear(renameInput);
  await userEvent.type(renameInput, "Claude Pro");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(mocks.renameAgent).toHaveBeenCalledWith("ag-1", "Claude Pro");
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
        profile: {},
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
  expect(screen.getByRole("button", { name: "Rename" })).toBeInTheDocument();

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

  // Typing in rename clears error
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  mocks.renameAgent.mockResolvedValueOnce({ ok: false, code: "agent_revoked" });
  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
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
      })}
      palette="nocturne"
      onClose={rs.fn()}
      onAgentUpdated={onAgentUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );
  expect(screen.getByRole("heading", { name: "Retired Bot" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Rename" })).not.toBeInTheDocument();

  // Unmounting while a request is in flight does not throw
  const pendingRename = deferred<{ ok: true; data: Agent }>();
  mocks.renameAgent.mockReturnValueOnce(pendingRename.promise);
  rerender(
    <AgentInspector
      agent={makeAgent({ id: "ag-3", name: "Active Bot" })}
      palette="sumi"
      onClose={rs.fn()}
      onAgentUpdated={onAgentUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Rename" }));
  const saveBtn = screen.getByRole("button", { name: "Save" });
  await userEvent.click(saveBtn);
  fireEvent.submit(saveBtn.closest("form") as HTMLFormElement);
  expect(mocks.renameAgent).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Saving agent name…")).toBeInTheDocument();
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
