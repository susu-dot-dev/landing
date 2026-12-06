export type KeyCheckState =
  | "not-needed"
  | "missing-cli"
  | "checking"
  | "holds"
  | "missing-key"
  | "unreachable";

export type CliReportState = "idle" | "reporting" | "reported" | "failed";

export function outcomeCopy(kind: "approved" | "rejected", cliReport: CliReportState): string {
  if (cliReport === "reporting") {
    return kind === "approved"
      ? "Approved on the server. Notifying the susu CLI…"
      : "Pending approval deleted. Notifying the susu CLI…";
  }
  if (cliReport === "reported") {
    return kind === "approved"
      ? "The susu CLI has finished and will continue automatically. You can close this tab."
      : "Pending approval deleted and the susu CLI has finished. You can close this tab.";
  }
  if (cliReport === "failed") {
    return kind === "approved"
      ? "Approved on the server, but couldn't reach the susu CLI. Return to your terminal to check its status."
      : "Pending approval deleted, but couldn't reach the susu CLI. Return to your terminal to check its status.";
  }
  return kind === "approved" ? "Ready for the requester to retry." : "Pending approval deleted.";
}

export function CliKeyStatusBanner({
  approvalId,
  keyCheck,
  onRetry,
}: {
  approvalId: string;
  keyCheck: KeyCheckState;
  onRetry: () => void;
}) {
  if (keyCheck === "not-needed") return null;

  if (keyCheck === "checking") {
    return (
      <div role="status" className="approval-cli-banner" data-tone="checking">
        <span className="landing-dialog-status-row">
          <span className="landing-dialog-pulse" aria-hidden="true" />
          Checking for the sealing key with the local susu CLI…
        </span>
        <p className="approval-cli-hint">
          Your browser may ask for permission to connect to your local network (127.0.0.1).
        </p>
      </div>
    );
  }

  if (keyCheck === "holds") {
    return (
      <div role="status" className="approval-cli-banner" data-tone="verified">
        <p className="approval-cli-copy">Sealing key verified on this machine.</p>
      </div>
    );
  }

  if (keyCheck === "missing-cli") {
    return (
      <div role="alert" className="approval-cli-banner" data-tone="blocked">
        <p className="approval-cli-copy">
          Run <code className="approval-cli-cmd">susu approve {approvalId}</code> to approve this
          request.
        </p>
      </div>
    );
  }

  if (keyCheck === "missing-key") {
    return (
      <div role="alert" className="approval-cli-banner" data-tone="blocked">
        <p className="approval-cli-copy">
          The sealing key isn&apos;t on this machine. Run{" "}
          <code className="approval-cli-cmd">susu approve {approvalId}</code> on the machine that
          started this request.
        </p>
      </div>
    );
  }

  return (
    <div role="alert" className="approval-cli-banner" data-tone="blocked">
      <p className="approval-cli-copy">
        Can&apos;t reach the susu CLI. Make sure{" "}
        <code className="approval-cli-cmd">susu approve</code> is running and allow local network
        access if your browser prompted for it.
      </p>
      <button type="button" className="landing-dialog-link approval-cli-retry" onClick={onRetry}>
        Retry CLI check
      </button>
    </div>
  );
}

export function CliReportNotice({ cliReport }: { cliReport: CliReportState }) {
  if (cliReport === "idle") return null;
  if (cliReport === "reporting") {
    return (
      <p role="status" className="approval-cli-report">
        <span className="landing-dialog-status-row">
          <span className="landing-dialog-pulse" aria-hidden="true" />
          Notifying the susu CLI…
        </span>
      </p>
    );
  }
  if (cliReport === "reported") {
    return (
      <p role="status" className="approval-cli-report" data-tone="reported">
        The susu CLI has finished. You can close this tab.
      </p>
    );
  }
  return (
    <p role="status" className="approval-cli-report" data-tone="failed">
      Couldn&apos;t reach the susu CLI. Return to your terminal to check its status.
    </p>
  );
}
