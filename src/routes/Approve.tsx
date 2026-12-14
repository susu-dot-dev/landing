import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import type { PaletteKey } from "@/canvas/types";
import { ApprovalOriginStrip } from "@/components/approval/ApprovalOriginStrip";
import { ApprovalSummaryCard } from "@/components/approval/ApprovalSummaryCard";
import "@/components/approval/approval.css";
import {
  describeApprovalHeading,
  describeApprovalRequest,
  formatRemainingTime,
} from "@/components/approval/approvalFormat";
import {
  CliKeyStatusBanner,
  CliReportNotice,
  type CliReportState,
  type KeyCheckState,
  outcomeCopy,
} from "@/components/approval/CliApprovalStatus";
import {
  InkSheetPage,
  resolveInitialPalette,
  type SootVariant,
} from "@/components/landing/InkStage";
import { LoginDialog, type View } from "@/components/landing/LoginDialog";
import { getAgent } from "@/lib/agents";
import {
  type Approval,
  type ApprovalErrorCode,
  approveApproval,
  fetchApproval,
  rejectApproval,
} from "@/lib/approvals";
import {
  type CliApprovalStatus,
  checkCliSealingKey,
  parseCliLoopback,
  reportCliApprovalResult,
} from "@/lib/cliLoopback";
import { APPROVAL_ERROR_MESSAGES } from "@/lib/passkeyMessages";

/**
 * Privileged-operation approval screen (`/approve/:approvalId`).
 *
 * Focuses the account owner on the concrete server-stored action (`GET /api/approval/{id}`):
 * the operation itself is the headline, its exact route and parameters are the single focal
 * card, and requester provenance sits directly beneath as a scannable strip so unexpected
 * origins stand out without visual bloat.
 */

type State =
  | { kind: "missing" }
  | { kind: "loading" }
  | { kind: "signin"; mode: View; dialog: boolean }
  | { kind: "ready"; approval: Approval }
  | { kind: "working"; approval: Approval; decision: "approve" | "reject" }
  | { kind: "approved"; approval: Approval }
  | { kind: "rejected"; approval: Approval }
  | { kind: "expired"; approval: Approval }
  | { kind: "error"; code: ApprovalErrorCode };

const SIGN_IN: State = { kind: "signin", mode: "login", dialog: true };
const AGENT_LOOKUP_TIMEOUT_MS = 800;

async function resolveAgentName(
  agentId: string,
  onLateResolve: (name: string) => void,
): Promise<string | undefined> {
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      resolve(undefined);
    }, AGENT_LOOKUP_TIMEOUT_MS);
  });
  const lookup = getAgent(agentId).then((result) => {
    const name = result.ok ? result.data.name : undefined;
    if (timedOut && name !== undefined) {
      onLateResolve(name);
    }
    return name;
  });
  const name = await Promise.race([lookup, timeout]);
  clearTimeout(timer);
  return name;
}

const TERMINAL_SUBMIT_ERRORS: ReadonlySet<ApprovalErrorCode> = new Set([
  "approval_not_found",
  "approval_decided",
  "forbidden",
  "invalid_id",
]);

export function Approve() {
  const { approvalId } = useParams<{ approvalId?: string }>();
  const location = useLocation();
  const trimmedId = approvalId?.trim() ?? "";
  const [palette] = useState<PaletteKey>(() => resolveInitialPalette());
  const [cliEntry] = useState(() => parseCliLoopback(location.search));
  const cliLoopback = cliEntry.loopback;
  const [state, setState] = useState<State>(() =>
    trimmedId === "" ? { kind: "missing" } : { kind: "loading" },
  );
  const [submitError, setSubmitError] = useState<ApprovalErrorCode | null>(null);
  const [agentName, setAgentName] = useState<string | undefined>(undefined);
  const [keyCheck, setKeyCheck] = useState<KeyCheckState>("not-needed");
  const [cliReport, setCliReport] = useState<CliReportState>("idle");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const mountedRef = useRef(true);
  const decidingRef = useRef(false);
  const reportedRef = useRef(false);
  const keyCheckSeqRef = useRef(0);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!cliEntry.hasCliParams) return;
    const cleanUrl = `${location.pathname}${cliEntry.cleanSearch}${location.hash}`;
    window.history.replaceState(window.history.state, "", cleanUrl);
  }, [cliEntry, location.hash, location.pathname]);

  const reportToCli = useCallback(
    async (status: CliApprovalStatus) => {
      if (!cliLoopback || reportedRef.current) return;
      reportedRef.current = true;
      setCliReport("reporting");
      const result = await reportCliApprovalResult(cliLoopback, status);
      if (!mountedRef.current) return;
      setCliReport(result.ok ? "reported" : "failed");
    },
    [cliLoopback],
  );

  const verifySealingKey = useCallback(
    async (publicKey: string) => {
      if (!cliLoopback) {
        setKeyCheck("missing-cli");
        return;
      }
      const seq = keyCheckSeqRef.current + 1;
      keyCheckSeqRef.current = seq;
      setKeyCheck("checking");
      const result = await checkCliSealingKey(cliLoopback, publicKey);
      if (!mountedRef.current || seq !== keyCheckSeqRef.current) return;
      if (!result.ok) {
        setKeyCheck("unreachable");
        return;
      }
      setKeyCheck(result.holds ? "holds" : "missing-key");
    },
    [cliLoopback],
  );

  const loadApproval = useCallback(async () => {
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    if (trimmedId === "") {
      setState({ kind: "missing" });
      return;
    }
    setSubmitError(null);
    setAgentName(undefined);
    setState({ kind: "loading" });
    const result = await fetchApproval(trimmedId);
    if (!mountedRef.current || seq !== loadSeqRef.current) return;

    if (!result.ok) {
      if (result.code === "unauthenticated") {
        setState(SIGN_IN);
        return;
      }
      setState({ kind: "error", code: result.code });
      if (result.code !== "network" && result.code !== "unavailable") {
        void reportToCli("failed");
      }
      return;
    }

    const now = Date.now();
    if (result.data.status !== "approved" && result.data.expiresAt * 1000 <= now) {
      setNowMs(now);
      setState({ kind: "expired", approval: result.data });
      void reportToCli("failed");
      return;
    }

    const resolvedAgentName = result.data.requester.agentId
      ? await resolveAgentName(result.data.requester.agentId, (name) => {
          if (mountedRef.current && seq === loadSeqRef.current) {
            setAgentName(name);
          }
        })
      : undefined;
    if (!mountedRef.current || seq !== loadSeqRef.current) return;

    setAgentName(resolvedAgentName);
    setNowMs(Date.now());
    if (result.data.status === "approved") {
      setState({ kind: "approved", approval: result.data });
      void reportToCli("approved");
      return;
    }
    setState({ kind: "ready", approval: result.data });
  }, [reportToCli, trimmedId]);

  useEffect(() => {
    void loadApproval();
  }, [loadApproval]);

  const sealedPublicKey =
    state.kind === "ready" || state.kind === "working" ? (state.approval.publicKey ?? null) : null;

  useEffect(() => {
    if (!sealedPublicKey) {
      setKeyCheck("not-needed");
      return;
    }
    void verifySealingKey(sealedPublicKey);
  }, [sealedPublicKey, verifySealingKey]);

  const activeApproval =
    state.kind === "ready" || state.kind === "approved" ? state.approval : null;
  const activeKind = state.kind === "ready" || state.kind === "approved" ? state.kind : null;

  useEffect(() => {
    if (!activeApproval || !activeKind) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      // Only a pending approval times out; an approved one simply finishes its validity countdown.
      if (activeKind === "ready" && activeApproval.expiresAt * 1000 <= current) {
        setState({ kind: "expired", approval: activeApproval });
        void reportToCli("failed");
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeApproval, activeKind, reportToCli]);

  const handleDecisionFailure = (currentApproval: Approval, code: ApprovalErrorCode) => {
    if (code === "unauthenticated") {
      setState(SIGN_IN);
      return;
    }
    if (TERMINAL_SUBMIT_ERRORS.has(code)) {
      setState({ kind: "error", code });
      void reportToCli("failed");
      return;
    }
    setSubmitError(code);
    setState({ kind: "ready", approval: currentApproval });
    if (code !== "cancelled") {
      void reportToCli("failed");
    }
  };

  const decide = async (currentApproval: Approval, decision: "approve" | "reject") => {
    if (decidingRef.current) return;
    decidingRef.current = true;
    setSubmitError(null);
    setState({ kind: "working", approval: currentApproval, decision });

    if (decision === "approve") {
      const result = await approveApproval(currentApproval.id);
      if (!mountedRef.current) return;
      decidingRef.current = false;
      if (result.ok) {
        setNowMs(Date.now());
        setState({ kind: "approved", approval: result.data });
        void reportToCli("approved");
        return;
      }
      handleDecisionFailure(currentApproval, result.code);
      return;
    }

    const result = await rejectApproval(currentApproval.id);
    if (!mountedRef.current) return;
    decidingRef.current = false;
    if (result.ok) {
      setState({ kind: "rejected", approval: currentApproval });
      void reportToCli("rejected");
      return;
    }
    handleDecisionFailure(currentApproval, result.code);
  };

  const signedOut = state.kind === "signin";
  const isError = state.kind === "error" || state.kind === "missing" || state.kind === "expired";
  const currentApproval =
    state.kind === "ready" ||
    state.kind === "working" ||
    state.kind === "approved" ||
    state.kind === "rejected" ||
    state.kind === "expired"
      ? state.approval
      : null;

  const isWide = currentApproval !== null;

  const heroSoot: SootVariant =
    isError || state.kind === "rejected"
      ? "blazer"
      : state.kind === "ready" || state.kind === "working"
        ? "coat"
        : "courier";

  const sheetTitle =
    state.kind === "ready" || state.kind === "working"
      ? describeApprovalHeading(state.approval.route)
      : state.kind === "approved"
        ? "Approved"
        : state.kind === "rejected"
          ? "Rejected"
          : state.kind === "expired"
            ? "Expired"
            : state.kind === "missing"
              ? "Invalid approval link"
              : state.kind === "error"
                ? "Approval unavailable"
                : signedOut
                  ? "Sign in to approve"
                  : "Approve action";

  const sheetDescription = signedOut
    ? "Passkey sign-in required."
    : state.kind === "ready" || state.kind === "working"
      ? describeApprovalRequest(state.approval, agentName)
      : undefined;

  const remaining = activeApproval ? formatRemainingTime(activeApproval.expiresAt, nowMs) : null;
  const urgent =
    activeApproval !== null &&
    activeApproval.status === "pending" &&
    activeApproval.expiresAt * 1000 - nowMs <= 60_000;

  return (
    <InkSheetPage
      initialPalette={palette}
      title={sheetTitle}
      description={sheetDescription}
      soot={heroSoot}
      wide={isWide}
    >
      <div aria-live="polite" className="landing-dialog-form">
        {state.kind === "missing" && (
          <>
            <p role="alert" className="landing-dialog-alert">
              Missing approval ID. Open the full link from the CLI or app that started this request.
            </p>
            <div className="approval-footer-links">
              <Link to="/profile" className="landing-dialog-link">
                Go to profile
              </Link>
            </div>
          </>
        )}

        {state.kind === "loading" && (
          <p role="status" className="landing-dialog-status">
            <span className="landing-dialog-status-row">
              <span className="landing-dialog-pulse" aria-hidden="true" />
              Loading approval…
            </span>
          </p>
        )}

        {signedOut && (
          <div className="ink-sheet-actions">
            <button
              type="button"
              className="landing-dialog-submit"
              onClick={() => setState({ kind: "signin", mode: "login", dialog: true })}
            >
              Sign in
            </button>
          </div>
        )}

        {(state.kind === "ready" || state.kind === "working") && (
          <>
            <ApprovalSummaryCard approval={state.approval} remaining={remaining} urgent={urgent} />
            <ApprovalOriginStrip approval={state.approval} agentName={agentName} />

            {state.kind === "ready" && (
              <CliKeyStatusBanner
                approvalId={state.approval.id}
                keyCheck={keyCheck}
                onRetry={() => void verifySealingKey(state.approval.publicKey as string)}
              />
            )}

            {submitError && (
              <p role="alert" className="landing-dialog-alert">
                {APPROVAL_ERROR_MESSAGES[submitError]}
              </p>
            )}

            {state.kind === "working" ? (
              <p role="status" className="landing-dialog-status">
                <span className="landing-dialog-status-row">
                  <span className="landing-dialog-pulse" aria-hidden="true" />
                  {state.decision === "approve" ? "Confirm with your passkey…" : "Rejecting…"}
                </span>
              </p>
            ) : (
              <div className="approval-actions">
                <button
                  type="button"
                  className="landing-dialog-submit"
                  disabled={state.approval.publicKey !== undefined && keyCheck !== "holds"}
                  onClick={() => void decide(state.approval, "approve")}
                >
                  Approve with passkey
                </button>
                <button
                  type="button"
                  className="landing-dialog-link approval-reject-btn"
                  onClick={() => void decide(state.approval, "reject")}
                >
                  Reject
                </button>
              </div>
            )}
          </>
        )}

        {state.kind === "approved" && (
          <>
            <p role="status" className="approval-outcome-banner">
              {outcomeCopy("approved", cliReport)}
            </p>
            <ApprovalSummaryCard approval={state.approval} remaining={remaining} urgent={false} />
            <ApprovalOriginStrip approval={state.approval} agentName={agentName} />
          </>
        )}

        {state.kind === "rejected" && (
          <>
            <p role="status" className="approval-outcome-banner" data-tone="rejected">
              {outcomeCopy("rejected", cliReport)}
            </p>
            <ApprovalSummaryCard approval={state.approval} remaining={null} urgent={false} />
          </>
        )}

        {state.kind === "expired" && (
          <>
            <p role="alert" className="landing-dialog-alert">
              This approval timed out. Retry from the requester to create a new one.
            </p>
            <CliReportNotice cliReport={cliReport} />
            <ApprovalSummaryCard approval={state.approval} remaining={null} urgent={false} />
          </>
        )}

        {state.kind === "error" && (
          <>
            <p role="alert" className="landing-dialog-alert">
              {APPROVAL_ERROR_MESSAGES[state.code]}
            </p>
            <CliReportNotice cliReport={cliReport} />
            <div className="approval-footer-links">
              {(state.code === "network" || state.code === "unavailable") && (
                <button
                  type="button"
                  className="landing-dialog-link"
                  onClick={() => void loadApproval()}
                >
                  Try again
                </button>
              )}
              <Link to="/profile" className="landing-dialog-link">
                Go to profile
              </Link>
            </div>
          </>
        )}
      </div>

      <LoginDialog
        open={signedOut && state.dialog}
        mode={signedOut ? state.mode : "login"}
        onClose={() => setState({ kind: "signin", mode: "login", dialog: false })}
        onSignedIn={() => void loadApproval()}
      />
    </InkSheetPage>
  );
}
