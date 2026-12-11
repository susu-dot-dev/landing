import { Fragment } from "react";
import type { Approval } from "@/lib/approvals";
import {
  describeApprovalRoute,
  formatApprovalLevel,
  formatDetailKey,
  formatDetailValue,
  isDestructiveRoute,
  isPrimitiveArray,
} from "./approvalFormat";

function keyedPrimitives(items: ReadonlyArray<string | number | boolean>) {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const text = String(item);
    const count = seen.get(text) ?? 0;
    seen.set(text, count + 1);
    return { key: `${text}#${count}`, text };
  });
}

export function ApprovalSummaryCard({
  approval,
  remaining,
  urgent,
}: {
  approval: Approval;
  remaining: string | null;
  urgent: boolean;
}) {
  const actionTitle = describeApprovalRoute(approval.route);
  const levelLabel = formatApprovalLevel(approval.level);
  const detailEntries = Object.entries(approval.details);
  const destructive = approval.status === "pending" && isDestructiveRoute(approval.route);

  return (
    <section
      className="approval-card"
      data-status={approval.status}
      data-destructive={destructive ? "true" : undefined}
      aria-label="Requested action details"
    >
      <div className="approval-card-header">
        <div className="approval-action-top">
          <h2 className="approval-action-title">{actionTitle}</h2>
          {destructive && <span className="approval-destructive-tag">Permanent</span>}
        </div>
        <div className="approval-action-meta">
          <code
            className="approval-route-badge"
            data-destructive={destructive ? "true" : undefined}
          >
            {approval.route}
          </code>
          {levelLabel && (
            <span className="approval-level-badge" data-level={approval.level}>
              {levelLabel}
            </span>
          )}
          {remaining && (
            <span
              className="approval-timer"
              data-status={approval.status}
              data-urgent={urgent ? "true" : undefined}
            >
              {approval.status === "approved"
                ? `Valid for ${remaining}`
                : `Expires in ${remaining}`}
            </span>
          )}
        </div>
      </div>

      <div className="approval-card-body">
        {detailEntries.length > 0 ? (
          <dl className="approval-details-list" aria-label="Request parameters">
            {detailEntries.map(([key, value]) => (
              <Fragment key={key}>
                <dt className="approval-details-term">{formatDetailKey(key)}</dt>
                <dd className="approval-details-value">
                  {isPrimitiveArray(value) ? (
                    <ul className="approval-value-pills">
                      {keyedPrimitives(value).map(({ key: itemKey, text }) => (
                        <li key={itemKey} className="approval-value-pill">
                          {text}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    formatDetailValue(value)
                  )}
                </dd>
              </Fragment>
            ))}
          </dl>
        ) : (
          <p className="approval-empty-details">No parameters.</p>
        )}

        {approval.publicKey && (
          <div className="approval-sealed-note">
            <span className="approval-sealed-badge">Encrypted</span>
            <span>Response secret sealed to requester&apos;s public key.</span>
          </div>
        )}
      </div>
    </section>
  );
}
