import type { Approval } from "@/lib/approvals";
import { formatCredentialKind } from "./approvalFormat";

type OriginItem = { key: string; text: string; mono?: boolean };

export function ApprovalOriginStrip({
  approval,
  agentName,
}: {
  approval: Approval;
  agentName?: string;
}) {
  const { requester, approver } = approval;

  const requesterItems: OriginItem[] = [];
  if (agentName) {
    requesterItems.push({ key: "agent", text: `Agent: ${agentName}` });
  }
  requesterItems.push({ key: "kind", text: formatCredentialKind(requester.credentialKind) });
  if (requester.userAgent) {
    requesterItems.push({ key: "ua", text: requester.userAgent, mono: true });
  }
  if (requester.ip) {
    requesterItems.push({
      key: "ip",
      text: requester.country ? `${requester.ip} (${requester.country})` : requester.ip,
      mono: true,
    });
  } else if (requester.country) {
    requesterItems.push({ key: "country", text: requester.country });
  }

  const approverItems: OriginItem[] = [];
  if (approver) {
    if (approver.ip) {
      approverItems.push({
        key: "ip",
        text: approver.country ? `${approver.ip} (${approver.country})` : approver.ip,
        mono: true,
      });
    } else if (approver.country) {
      approverItems.push({ key: "country", text: approver.country });
    }
    if (approver.userAgent) {
      approverItems.push({ key: "ua", text: approver.userAgent, mono: true });
    }
  }

  return (
    <section className="approval-origin" aria-label="Request origin">
      <div className="approval-origin-row">
        <span className="approval-origin-label">Requested by</span>
        <ul className="approval-origin-items">
          {requesterItems.map((item) => (
            <li
              key={item.key}
              className={
                item.mono ? "approval-origin-item approval-origin-mono" : "approval-origin-item"
              }
            >
              {item.text}
            </li>
          ))}
        </ul>
      </div>

      {approverItems.length > 0 && (
        <div className="approval-origin-row">
          <span className="approval-origin-label">Approved from</span>
          <ul className="approval-origin-items">
            {approverItems.map((item) => (
              <li
                key={item.key}
                className={
                  item.mono ? "approval-origin-item approval-origin-mono" : "approval-origin-item"
                }
              >
                {item.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="approval-tech-details">
        <summary className="approval-tech-summary">Technical details</summary>
        <dl className="approval-tech-list">
          <dt className="approval-details-term">Approval ID</dt>
          <dd className="approval-details-value">{approval.id}</dd>
          <dt className="approval-details-term">Credential ID</dt>
          <dd className="approval-details-value">{requester.credentialId}</dd>
          {requester.agentId && (
            <>
              <dt className="approval-details-term">Agent ID</dt>
              <dd className="approval-details-value">{requester.agentId}</dd>
            </>
          )}
          {approval.publicKey && (
            <>
              <dt className="approval-details-term">Sealing key</dt>
              <dd className="approval-details-value">{approval.publicKey}</dd>
            </>
          )}
        </dl>
      </details>
    </section>
  );
}
