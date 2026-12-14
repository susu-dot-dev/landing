import { afterEach, beforeEach, expect, rs, test } from "@rstest/core";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "react-router";
import * as actualAgents from "@/lib/agents" with { rstest: "importActual" };
import * as actualApprovals from "@/lib/approvals" with { rstest: "importActual" };
import * as actualCliLoopback from "@/lib/cliLoopback" with { rstest: "importActual" };
import { createTestRouter } from "@/router";

type DialogProps = { open: boolean; mode: string; onSignedIn: () => void; onClose: () => void };

function FakeDialog(props: DialogProps) {
  return props.open ? (
    <div role="dialog" aria-label={`dialog-${props.mode}`}>
      <button type="button" onClick={props.onSignedIn}>
        finish sign-in
      </button>
      <button type="button" onClick={props.onClose}>
        close dialog
      </button>
    </div>
  ) : null;
}

const mocks = rs.hoisted(() => ({
  fetchApproval: rs.fn<typeof actualApprovals.fetchApproval>(),
  approveApproval: rs.fn<typeof actualApprovals.approveApproval>(),
  rejectApproval: rs.fn<typeof actualApprovals.rejectApproval>(),
  checkCliSealingKey: rs.fn<typeof actualCliLoopback.checkCliSealingKey>(),
  reportCliApprovalResult: rs.fn<typeof actualCliLoopback.reportCliApprovalResult>(),
  getAgent: rs.fn<typeof actualAgents.getAgent>(),
}));

rs.mock("@/lib/agents", () => ({
  ...actualAgents,
  getAgent: mocks.getAgent,
}));

rs.mock("@/lib/approvals", () => ({
  ...actualApprovals,
  fetchApproval: mocks.fetchApproval,
  approveApproval: mocks.approveApproval,
  rejectApproval: mocks.rejectApproval,
}));
rs.mock("@/lib/cliLoopback", () => ({
  ...actualCliLoopback,
  checkCliSealingKey: mocks.checkCliSealingKey,
  reportCliApprovalResult: mocks.reportCliApprovalResult,
}));
rs.mock("@/components/landing/LoginDialog", () => ({ LoginDialog: FakeDialog }));

const NOW_MS = 1_700_000_000_000;
const NOW_SEC = Math.floor(NOW_MS / 1000);
const CLI_QUERY = "?port=54321&token=0123456789abcdef0123456789abcdef";

const PENDING_APPROVAL: actualApprovals.Approval = {
  id: "apr_1",
  route: "DELETE /api/user/{id}",
  status: "pending",
  level: "platform_admin",
  target: { kind: "platform" },
  details: {
    userId: "usr_123",
    scopes: ["org:read", "sandbox:create", "org:read"],
  },
  requester: {
    credentialKind: "api_key",
    credentialId: "key_123",
    agentId: "ag_123",
    ip: "203.0.113.7",
    userAgent: "susu-cli/1.0",
    country: "US",
  },
  createdAt: NOW_SEC - 30,
  expiresAt: NOW_SEC + 300,
};

const SEALED_APPROVAL: actualApprovals.Approval = {
  ...PENDING_APPROVAL,
  route: "POST /api/key",
  publicKey: "MCowBQYDK2VwAyEAmockkey",
};

const APPROVED_APPROVAL: actualApprovals.Approval = {
  ...PENDING_APPROVAL,
  status: "approved",
  approvedAt: NOW_SEC,
  expiresAt: NOW_SEC + 300,
  approver: {
    ip: "198.51.100.9",
    userAgent: "Browser/2",
    country: "DE",
  },
};

function renderApprove(path: string) {
  const router = createTestRouter([path]);
  return { ...render(<RouterProvider router={router} />), router };
}

beforeEach(() => {
  rs.spyOn(Date, "now").mockReturnValue(NOW_MS);
  mocks.fetchApproval.mockReset();
  mocks.approveApproval.mockReset();
  mocks.rejectApproval.mockReset();
  mocks.checkCliSealingKey.mockReset();
  mocks.reportCliApprovalResult.mockReset();
  mocks.getAgent.mockReset();
  mocks.getAgent.mockResolvedValue({ ok: false, code: "agent_not_found" });
});

afterEach(() => {
  rs.useRealTimers();
  rs.restoreAllMocks();
});

test("renders missing state when /approve has no approval id", async () => {
  renderApprove("/approve");
  expect(
    screen.getByRole("heading", { level: 1, name: "Invalid approval link" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("Missing approval ID");
  expect(screen.getByRole("link", { name: "Go to profile" })).toHaveAttribute("href", "/profile");
  expect(mocks.fetchApproval).not.toHaveBeenCalled();
});

test("renders pending approval with Approve action H1, action H2, permanent cue, pills, origin strip, and technical details", async () => {
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  renderApprove("/approve/apr_1");

  expect(
    await screen.findByRole("heading", { level: 1, name: "Approve deletion" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "The susu CLI is requesting to delete a user account. Check the details below, then approve to continue.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { level: 2, name: "Delete user account" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Permanent")).toBeInTheDocument();
  expect(screen.getByText("DELETE /api/user/{id}")).toHaveAttribute("data-destructive", "true");
  expect(screen.getByText("Requires platform admin")).toBeInTheDocument();
  expect(screen.getByText("Expires in 5m 00s")).toBeInTheDocument();
  expect(screen.getByText("usr_123")).toBeInTheDocument();
  expect(screen.getAllByText("org:read")).toHaveLength(2);
  expect(screen.getByText("sandbox:create")).toBeInTheDocument();
  expect(screen.getByText("API key")).toBeInTheDocument();
  expect(screen.getByText("susu-cli/1.0")).toBeInTheDocument();
  expect(screen.getByText("203.0.113.7 (US)")).toBeInTheDocument();

  await userEvent.click(screen.getByText("Technical details"));
  expect(screen.getByText("apr_1")).toBeInTheDocument();
  expect(screen.getByText("key_123")).toBeInTheDocument();
  expect(screen.getByText("ag_123")).toBeInTheDocument();
});

test("resolves agent name via getAgent for oauth_access and falls back gracefully on lookup failure", async () => {
  mocks.fetchApproval
    .mockResolvedValueOnce({
      ok: true,
      data: {
        ...PENDING_APPROVAL,
        requester: {
          credentialKind: "oauth_access",
          credentialId: "tok_1",
          agentId: "ag_1",
          country: "TW",
        },
      },
    })
    .mockResolvedValueOnce({
      ok: true,
      data: {
        ...PENDING_APPROVAL,
        requester: {
          credentialKind: "oauth_access",
          credentialId: "tok_2",
          agentId: "ag_2",
          country: "TW",
        },
      },
    });

  mocks.getAgent
    .mockResolvedValueOnce({
      ok: true,
      data: {
        id: "ag_1",
        name: "claude-code",
        scopes: [],
        appScopes: [],
        status: "active",
        createdAt: NOW_SEC - 100,
        labels: [],
      },
    })
    .mockResolvedValueOnce({ ok: false, code: "unavailable" });

  const first = renderApprove("/approve/apr_1");
  expect(await screen.findByText("Agent: claude-code")).toBeInTheDocument();
  expect(mocks.getAgent).toHaveBeenCalledWith("ag_1");
  expect(screen.getByText("Connected app")).toBeInTheDocument();
  expect(screen.getByText("TW")).toBeInTheDocument();
  expect(
    screen.getByText(
      'Agent "claude-code" is requesting to delete a user account. Check the details below, then approve to continue.',
    ),
  ).toBeInTheDocument();
  first.unmount();

  renderApprove("/approve/apr_2");
  expect(await screen.findByText("Delete user account")).toBeInTheDocument();
  expect(mocks.getAgent).toHaveBeenCalledWith("ag_2");
  expect(screen.queryByText(/Agent:/)).not.toBeInTheDocument();
  expect(screen.getByText("Connected app")).toBeInTheDocument();
});

test("falls back without agent name if getAgent times out, then updates if it resolves later", async () => {
  rs.useFakeTimers({ now: NOW_MS });
  let resolveSlow!: (v: actualAgents.AgentResult<actualAgents.Agent>) => void;
  mocks.fetchApproval.mockResolvedValueOnce({
    ok: true,
    data: {
      ...PENDING_APPROVAL,
      requester: {
        credentialKind: "oauth_access",
        credentialId: "tok_1",
        agentId: "ag_slow",
        country: "TW",
      },
    },
  });
  mocks.getAgent.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveSlow = resolve;
      }),
  );

  renderApprove("/approve/apr_slow");
  await act(async () => {
    await rs.advanceTimersByTimeAsync(1000);
  });

  expect(screen.getByText("Delete user account")).toBeInTheDocument();
  expect(screen.queryByText(/Agent:/)).not.toBeInTheDocument();
  expect(screen.getByText("Connected app")).toBeInTheDocument();

  await act(async () => {
    resolveSlow({
      ok: true,
      data: {
        id: "ag_slow",
        name: "claude-code",
        scopes: [],
        appScopes: [],
        status: "active",
        createdAt: NOW_SEC - 100,
        labels: [],
      },
    });
  });

  expect(screen.getByText("Agent: claude-code")).toBeInTheDocument();
});

test("ignores getAgent completion if unmounted mid-lookup or after timeout", async () => {
  rs.useFakeTimers({ now: NOW_MS });
  let resolveLookup!: (v: actualAgents.AgentResult<actualAgents.Agent>) => void;
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  mocks.getAgent.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveLookup = resolve;
      }),
  );

  const view = renderApprove("/approve/apr_unmount");
  await act(async () => {
    await rs.advanceTimersByTimeAsync(1000);
  });
  view.unmount();
  await act(async () => {
    resolveLookup({
      ok: true,
      data: {
        id: "ag_123",
        name: "claude-code",
        scopes: [],
        appScopes: [],
        status: "active",
        createdAt: NOW_SEC - 100,
        labels: [],
      },
    });
  });

  let resolveMid!: (v: actualAgents.AgentResult<actualAgents.Agent>) => void;
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  mocks.getAgent.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveMid = resolve;
      }),
  );

  const midView = renderApprove("/approve/apr_unmount_mid");
  await act(async () => {
    await Promise.resolve();
  });
  midView.unmount();
  resolveMid({ ok: false, code: "unavailable" });
});

test("renders empty details, urgent timer, and partial requester origins (ip-only, country-only, and neither)", async () => {
  mocks.fetchApproval
    .mockResolvedValueOnce({
      ok: true,
      data: {
        ...PENDING_APPROVAL,
        route: "POST /api/key",
        details: {},
        requester: { credentialKind: "session", credentialId: "sess_1", ip: "198.51.100.1" },
        expiresAt: NOW_SEC + 30,
      },
    })
    .mockResolvedValueOnce({
      ok: true,
      data: {
        ...PENDING_APPROVAL,
        details: {},
        requester: { credentialKind: "session", credentialId: "sess_2", country: "JP" },
        expiresAt: NOW_SEC + 120,
      },
    })
    .mockResolvedValueOnce({
      ok: true,
      data: {
        ...PENDING_APPROVAL,
        details: {},
        requester: { credentialKind: "session", credentialId: "sess_3" },
        expiresAt: NOW_SEC + 120,
      },
    });

  const first = renderApprove("/approve/apr_1");
  expect(
    await screen.findByRole("heading", { level: 2, name: "Create API key" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("Permanent")).not.toBeInTheDocument();
  expect(screen.getByText("No parameters.")).toBeInTheDocument();
  expect(screen.getByText("Expires in 30s")).toHaveAttribute("data-urgent", "true");
  expect(screen.getByText("198.51.100.1")).toBeInTheDocument();
  first.unmount();

  const second = renderApprove("/approve/apr_1");
  expect(await screen.findByText("JP")).toBeInTheDocument();
  second.unmount();

  renderApprove("/approve/apr_1");
  expect(await screen.findByText("Browser session")).toBeInTheDocument();
});

test("approves a pending request and transitions to approved state", async () => {
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  let resolveApprove!: (value: actualApprovals.ApprovalResult<actualApprovals.Approval>) => void;
  mocks.approveApproval.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveApprove = resolve;
      }),
  );

  renderApprove("/approve/apr_1");
  const approveBtn = await screen.findByRole("button", { name: "Approve with passkey" });
  act(() => {
    approveBtn.click();
    approveBtn.click();
  });

  expect(mocks.approveApproval).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Confirm with your passkey…")).toBeInTheDocument();

  await act(async () => {
    resolveApprove({ ok: true, data: APPROVED_APPROVAL });
  });

  expect(await screen.findByRole("heading", { level: 1, name: "Approved" })).toBeInTheDocument();
  expect(screen.getByText("Approved. Ready for the requester to continue.")).toBeInTheDocument();
  expect(screen.getByText("Approved from")).toBeInTheDocument();
  expect(screen.getByText("198.51.100.9 (DE)")).toBeInTheDocument();
  expect(screen.getByText("Browser/2")).toBeInTheDocument();
});

test("shows retryable error on cancelled passkey and terminal error on approval_decided", async () => {
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  mocks.approveApproval
    .mockResolvedValueOnce({ ok: false, code: "cancelled" })
    .mockResolvedValueOnce({ ok: false, code: "approval_decided" });

  renderApprove("/approve/apr_1");
  await userEvent.click(await screen.findByRole("button", { name: "Approve with passkey" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Passkey verification was cancelled");
  expect(screen.getByRole("button", { name: "Approve with passkey" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Approve with passkey" }));
  expect(
    await screen.findByRole("heading", { level: 1, name: "Approval unavailable" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("already been decided");
});

test("re-prompts sign-in if approve returns unauthenticated", async () => {
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  mocks.approveApproval.mockResolvedValueOnce({ ok: false, code: "unauthenticated" });

  renderApprove("/approve/apr_1");
  await userEvent.click(await screen.findByRole("button", { name: "Approve with passkey" }));

  expect(await screen.findByRole("dialog", { name: "dialog-login" })).toBeInTheDocument();
});

test("rejects a pending request and handles reject errors and unauthenticated", async () => {
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  mocks.rejectApproval
    .mockResolvedValueOnce({ ok: false, code: "network" })
    .mockResolvedValueOnce({ ok: true, data: { id: "apr_1", status: "rejected" } });

  renderApprove("/approve/apr_1");
  await userEvent.click(await screen.findByRole("button", { name: "Reject" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");

  await userEvent.click(screen.getByRole("button", { name: "Reject" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Rejected" })).toBeInTheDocument();
  expect(screen.getByText("Request rejected.")).toBeInTheDocument();
});

test("reject handles terminal error and unauthenticated", async () => {
  mocks.fetchApproval
    .mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL })
    .mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  mocks.rejectApproval
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "approval_not_found" });

  renderApprove("/approve/apr_1");
  await userEvent.click(await screen.findByRole("button", { name: "Reject" }));
  expect(await screen.findByRole("dialog", { name: "dialog-login" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  await userEvent.click(await screen.findByRole("button", { name: "Reject" }));
  expect(
    await screen.findByRole("heading", { level: 1, name: "Approval unavailable" }),
  ).toBeInTheDocument();
});

test("shows Sign in dialog when signed out, allows dismissing and reopening, and reloads on sign-in", async () => {
  mocks.fetchApproval
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: true, data: APPROVED_APPROVAL });

  renderApprove("/approve/apr_1");
  expect(await screen.findByRole("dialog", { name: "dialog-login" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "close dialog" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(screen.getByRole("dialog", { name: "dialog-login" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Approved" })).toBeInTheDocument();
  expect(screen.getByText("Delete user account")).toBeInTheDocument();
});

test("renders expired state immediately when loaded past expiresAt and transitions live on tick", async () => {
  mocks.fetchApproval.mockResolvedValueOnce({
    ok: true,
    data: { ...PENDING_APPROVAL, expiresAt: NOW_SEC - 1 },
  });
  const { unmount } = renderApprove("/approve/apr_1");
  expect(await screen.findByRole("heading", { level: 1, name: "Expired" })).toBeInTheDocument();
  unmount();

  rs.useFakeTimers({ now: NOW_MS });
  mocks.fetchApproval.mockResolvedValueOnce({
    ok: true,
    data: { ...PENDING_APPROVAL, expiresAt: NOW_SEC + 2 },
  });
  renderApprove("/approve/apr_1");
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByText("Expires in 2s")).toBeInTheDocument();

  await act(async () => {
    await rs.advanceTimersByTimeAsync(3000);
  });
  expect(screen.getByRole("heading", { level: 1, name: "Expired" })).toBeInTheDocument();
  rs.useRealTimers();
});

test("renders Try again button on transient load errors and reloads", async () => {
  mocks.fetchApproval
    .mockResolvedValueOnce({ ok: false, code: "unavailable" })
    .mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });

  renderApprove("/approve/apr_1");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Approvals aren't available right now",
  );

  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(
    await screen.findByRole("heading", { level: 2, name: "Delete user account" }),
  ).toBeInTheDocument();
});

test("renders approved state cleanly when approver metadata is empty, ip-only, country-only, or ua-only", async () => {
  mocks.fetchApproval
    .mockResolvedValueOnce({
      ok: true,
      data: { ...APPROVED_APPROVAL, approver: {} },
    })
    .mockResolvedValueOnce({
      ok: true,
      data: { ...APPROVED_APPROVAL, approver: { ip: "198.51.100.2" } },
    })
    .mockResolvedValueOnce({
      ok: true,
      data: { ...APPROVED_APPROVAL, approver: { country: "NL" } },
    })
    .mockResolvedValueOnce({
      ok: true,
      data: { ...APPROVED_APPROVAL, approver: { userAgent: "MobileSafari" } },
    });

  const first = renderApprove("/approve/apr_1");
  expect(
    await screen.findByText("Approved. Ready for the requester to continue."),
  ).toBeInTheDocument();
  expect(screen.queryByText("Approved from")).not.toBeInTheDocument();
  first.unmount();

  const second = renderApprove("/approve/apr_1");
  expect(await screen.findByText("198.51.100.2")).toBeInTheDocument();
  second.unmount();

  const third = renderApprove("/approve/apr_1");
  expect(await screen.findByText("NL")).toBeInTheDocument();
  third.unmount();

  renderApprove("/approve/apr_1");
  expect(await screen.findByText("MobileSafari")).toBeInTheDocument();
});

test("handles sealed approvals with missing CLI, checking, missing key, unreachable retry, and verified holds", async () => {
  // Missing CLI params blocks Approve button and shows CLI command.
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: SEALED_APPROVAL });
  const withoutCli = renderApprove("/approve/apr_1");
  expect(await screen.findByRole("alert")).toHaveTextContent("susu approve apr_1");
  expect(screen.getByText("Encrypted")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Approve with passkey" })).toBeDisabled();
  await userEvent.click(screen.getByText("Technical details"));
  expect(screen.getByText("MCowBQYDK2VwAyEAmockkey")).toBeInTheDocument();
  withoutCli.unmount();

  // With CLI params: unreachable -> retry -> missing-key -> holds.
  let resolveCheck!: (value: actualCliLoopback.CliKeyCheckResult) => void;
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: SEALED_APPROVAL });
  mocks.checkCliSealingKey
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCheck = resolve;
        }),
    )
    .mockResolvedValueOnce({ ok: true, holds: false })
    .mockResolvedValueOnce({ ok: true, holds: true });

  const replaceSpy = rs.spyOn(window.history, "replaceState");
  const withCli = renderApprove(`/approve/apr_1${CLI_QUERY}`);
  expect(await screen.findByText("Checking connection to the local susu CLI…")).toBeInTheDocument();
  expect(replaceSpy).toHaveBeenCalled();

  await act(async () => {
    resolveCheck({ ok: false, kind: "unreachable" });
  });
  expect(await screen.findByRole("button", { name: "Retry CLI check" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Retry CLI check" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This request was started on a different machine.",
  );
  withCli.unmount();

  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: SEALED_APPROVAL });
  renderApprove(`/approve/apr_1${CLI_QUERY}`);
  expect(await screen.findByText("Connected to the susu CLI on this machine.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Approve with passkey" })).toBeEnabled();
});

test("reports approval, rejection, and errors back to the CLI loopback", async () => {
  // Approved -> reporting -> reported
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  mocks.approveApproval.mockResolvedValueOnce({ ok: true, data: APPROVED_APPROVAL });
  let resolveReport!: (value: actualCliLoopback.CliReportResult) => void;
  mocks.reportCliApprovalResult.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveReport = resolve;
      }),
  );

  const approveRun = renderApprove(`/approve/apr_1${CLI_QUERY}`);
  await userEvent.click(await screen.findByRole("button", { name: "Approve with passkey" }));
  expect(await screen.findByText("Approved. Notifying the susu CLI…")).toBeInTheDocument();

  await act(async () => {
    resolveReport({ ok: true });
  });
  expect(
    await screen.findByText(
      "The susu CLI has finished and will continue automatically. You can close this tab.",
    ),
  ).toBeInTheDocument();
  approveRun.unmount();

  // Approved -> failed report
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: APPROVED_APPROVAL });
  mocks.reportCliApprovalResult.mockResolvedValueOnce({ ok: false });
  const approveFailRun = renderApprove(`/approve/apr_1${CLI_QUERY}`);
  expect(
    await screen.findByText(
      "Approved, but couldn't reach the susu CLI. Return to your terminal to check its status.",
    ),
  ).toBeInTheDocument();
  approveFailRun.unmount();

  // Rejected -> reporting -> reported, and rejected -> failed
  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  mocks.rejectApproval.mockResolvedValueOnce({
    ok: true,
    data: { id: "apr_1", status: "rejected" },
  });
  mocks.reportCliApprovalResult.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveReport = resolve;
      }),
  );
  const rejectRun = renderApprove(`/approve/apr_1${CLI_QUERY}`);
  await userEvent.click(await screen.findByRole("button", { name: "Reject" }));
  expect(await screen.findByText("Request rejected. Notifying the susu CLI…")).toBeInTheDocument();
  await act(async () => {
    resolveReport({ ok: true });
  });
  expect(
    await screen.findByText(
      "Request rejected and the susu CLI has finished. You can close this tab.",
    ),
  ).toBeInTheDocument();
  rejectRun.unmount();

  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  mocks.rejectApproval.mockResolvedValueOnce({
    ok: true,
    data: { id: "apr_1", status: "rejected" },
  });
  mocks.reportCliApprovalResult.mockResolvedValueOnce({ ok: false });
  const rejectFailRun = renderApprove(`/approve/apr_1${CLI_QUERY}`);
  await userEvent.click(await screen.findByRole("button", { name: "Reject" }));
  expect(
    await screen.findByText(
      "Request rejected, but couldn't reach the susu CLI. Return to your terminal to check its status.",
    ),
  ).toBeInTheDocument();
  rejectFailRun.unmount();

  // Error -> reporting -> reported, and error -> failed
  mocks.fetchApproval.mockResolvedValueOnce({ ok: false, code: "approval_not_found" });
  mocks.reportCliApprovalResult.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveReport = resolve;
      }),
  );
  const errRun = renderApprove(`/approve/apr_1${CLI_QUERY}`);
  expect(await screen.findByText("Notifying the susu CLI…")).toBeInTheDocument();
  await act(async () => {
    resolveReport({ ok: true });
  });
  expect(
    await screen.findByText("The susu CLI has finished. You can close this tab."),
  ).toBeInTheDocument();
  errRun.unmount();

  mocks.fetchApproval.mockResolvedValueOnce({ ok: false, code: "approval_not_found" });
  mocks.reportCliApprovalResult.mockResolvedValueOnce({ ok: false });
  renderApprove(`/approve/apr_1${CLI_QUERY}`);
  expect(
    await screen.findByText(
      "Couldn't reach the susu CLI. Return to your terminal to check its status.",
    ),
  ).toBeInTheDocument();
});

test("ignores late responses after unmount during load, decision, key check, and CLI report", async () => {
  let resolveFetch!: (value: actualApprovals.ApprovalResult<actualApprovals.Approval>) => void;
  mocks.fetchApproval.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
  );

  const first = renderApprove("/approve/apr_1");
  first.unmount();
  await act(async () => {
    resolveFetch({ ok: true, data: PENDING_APPROVAL });
  });
  await waitFor(() => expect(mocks.fetchApproval).toHaveBeenCalledTimes(1));

  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  let resolveReject!: (
    value: actualApprovals.ApprovalResult<{ id: string; status: "rejected" }>,
  ) => void;
  mocks.rejectApproval.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveReject = resolve;
      }),
  );

  const second = renderApprove("/approve/apr_1");
  await userEvent.click(await screen.findByRole("button", { name: "Reject" }));
  expect(screen.getByText("Rejecting…")).toBeInTheDocument();
  second.unmount();
  await act(async () => {
    resolveReject({ ok: true, data: { id: "apr_1", status: "rejected" } });
  });
  expect(mocks.rejectApproval).toHaveBeenCalledTimes(1);

  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: PENDING_APPROVAL });
  let resolveApprove!: (value: actualApprovals.ApprovalResult<actualApprovals.Approval>) => void;
  mocks.approveApproval.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveApprove = resolve;
      }),
  );

  const approveMount = renderApprove("/approve/apr_1");
  await userEvent.click(await screen.findByRole("button", { name: "Approve with passkey" }));
  expect(screen.getByText("Confirm with your passkey…")).toBeInTheDocument();
  approveMount.unmount();
  await act(async () => {
    resolveApprove({ ok: true, data: APPROVED_APPROVAL });
  });
  expect(mocks.approveApproval).toHaveBeenCalledTimes(1);

  mocks.fetchApproval.mockResolvedValueOnce({ ok: true, data: SEALED_APPROVAL });
  let resolveKeyCheck!: (value: actualCliLoopback.CliKeyCheckResult) => void;
  mocks.checkCliSealingKey.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveKeyCheck = resolve;
      }),
  );
  const third = renderApprove(`/approve/apr_1${CLI_QUERY}`);
  expect(await screen.findByText("Checking connection to the local susu CLI…")).toBeInTheDocument();
  third.unmount();
  await act(async () => {
    resolveKeyCheck({ ok: true, holds: true });
  });

  mocks.fetchApproval.mockResolvedValueOnce({ ok: false, code: "approval_not_found" });
  let resolveReport!: (value: actualCliLoopback.CliReportResult) => void;
  mocks.reportCliApprovalResult.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveReport = resolve;
      }),
  );
  const fourth = renderApprove(`/approve/apr_1${CLI_QUERY}`);
  expect(await screen.findByText("Notifying the susu CLI…")).toBeInTheDocument();
  fourth.unmount();
  await act(async () => {
    resolveReport({ ok: true });
  });
});

test("keeps an already-approved approval in approved state after its validity countdown ends", async () => {
  rs.useFakeTimers({ now: NOW_MS });
  mocks.fetchApproval.mockResolvedValueOnce({
    ok: true,
    data: { ...APPROVED_APPROVAL, expiresAt: NOW_SEC + 2 },
  });
  renderApprove("/approve/apr_1");
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByRole("heading", { level: 1, name: "Approved" })).toBeInTheDocument();
  expect(screen.getByText("Valid for 2s")).toBeInTheDocument();

  await act(async () => {
    await rs.advanceTimersByTimeAsync(3000);
  });
  expect(screen.getByRole("heading", { level: 1, name: "Approved" })).toBeInTheDocument();
  expect(screen.queryByText(/Valid for/)).not.toBeInTheDocument();
  rs.useRealTimers();
});
