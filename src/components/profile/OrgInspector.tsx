import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { PaletteKey } from "@/components/landing/types";
import { runWithApproval } from "@/lib/approvals";
import {
  isValidOrgName,
  ORG_ERROR_MESSAGES,
  type Org,
  type OrgMember,
  type OrgResult,
  renameOrg,
  revokeMember,
  setMemberAdmin,
} from "@/lib/orgs";
import { profileActionErrorMessage } from "@/lib/passkeyMessages";
import { formatUnixDate, memberDisplayName } from "./orgHelpers";
import { PictureAvatar } from "./PictureAvatar";

export type OrgInspectorMode =
  | { kind: "member"; member: OrgMember }
  | { kind: "org"; org: Org; activeMembers: number; adminCount: number; sandboxCount: number };

export interface OrgInspectorProps {
  mode: OrgInspectorMode;
  orgName: string;
  currentUserId: string | null;
  viewerCanAdminister: boolean;
  palette: PaletteKey;
  onClose: () => void;
  onOrgUpdated: (updated: Org) => void;
  onMemberUpdated: (updated: OrgMember) => void;
  onEnterHouse?: () => void;
  onEditProfile?: () => void;
  onUnauthenticated: () => void;
}

type MemberAction = "view" | "toggle-admin" | "revoke";

export function OrgInspector({
  mode,
  orgName,
  currentUserId,
  viewerCanAdminister,
  palette,
  onClose,
  onOrgUpdated,
  onMemberUpdated,
  onEnterHouse,
  onEditProfile,
  onUnauthenticated,
}: OrgInspectorProps) {
  const modeKey = mode.kind === "member" ? `member:${mode.member.id}` : `org:${mode.org.id}`;
  const prevKeyRef = useRef(modeKey);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const orgNameInputRef = useRef<HTMLInputElement | null>(null);
  const orgNameFieldId = useId();

  const [memberAction, setMemberAction] = useState<MemberAction>("view");
  const [renamingOrg, setRenamingOrg] = useState(false);
  const [draftOrgName, setDraftOrgName] = useState(orgName);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (prevKeyRef.current === modeKey) return;
    prevKeyRef.current = modeKey;
    setMemberAction("view");
    setRenamingOrg(false);
    setDraftOrgName(orgName);
    setSubmitAttempted(false);
    setWaiting(false);
    setError("");
  }, [modeKey, orgName]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && document.querySelector("dialog[open]") === null) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const runGuarded = async <T extends Org | OrgMember>(
    request: () => Promise<OrgResult<T>>,
    onSuccess: (data: T) => void,
  ) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setWaiting(true);
    setError("");
    const result = await runWithApproval(request);
    inFlightRef.current = false;
    if (!mountedRef.current) return;
    setWaiting(false);

    if (!result.ok) {
      if (result.code === "unauthenticated") onUnauthenticated();
      setError(profileActionErrorMessage(result.code, ORG_ERROR_MESSAGES));
      return;
    }

    onSuccess(result.data as T);
  };

  const handleToggleAdminConfirm = async (member: OrgMember) => {
    await runGuarded<OrgMember>(
      () => setMemberAdmin(member.id, !member.admin),
      (updated) => {
        setMemberAction("view");
        onMemberUpdated(updated);
      },
    );
  };

  const handleRevokeConfirm = async (member: OrgMember) => {
    await runGuarded<OrgMember>(
      () => revokeMember(member.id),
      (updated) => {
        setMemberAction("view");
        onMemberUpdated(updated);
      },
    );
  };

  const handleOrgRenameSubmit = async (event: FormEvent<HTMLFormElement>, orgId: string) => {
    event.preventDefault();
    setSubmitAttempted(true);
    if (!isValidOrgName(draftOrgName)) {
      orgNameInputRef.current?.focus();
      return;
    }
    await runGuarded<Org>(
      () => renameOrg(orgId, draftOrgName.trim()),
      (updated) => {
        setRenamingOrg(false);
        setSubmitAttempted(false);
        onOrgUpdated(updated);
      },
    );
  };

  if (mode.kind === "member") {
    const { member } = mode;
    const displayName = memberDisplayName(member);
    const isCurrentUser = member.id === currentUserId;

    return (
      <div className="profile-inspector-dock profile-ui-reveal">
        <aside className="landing-dialog-sheet profile-inspector" aria-label={displayName}>
          <div className="landing-dialog-topbar">
            <span className="landing-dialog-brand" aria-hidden="true">
              <span className="landing-dialog-seal" />
              susu.dev
            </span>
            <button
              type="button"
              className="landing-dialog-close"
              aria-label="Close member details"
              onClick={onClose}
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>

          <div className="landing-dialog-hero org-inspector-hero" data-has-soot="true">
            <div className="landing-dialog-heading">
              <p className="profile-inspector-eyebrow">
                {isCurrentUser ? "Your account" : orgName}
              </p>
              <h2 className="profile-inspector-title">{displayName}</h2>
              <div className="profile-member-badges">
                <span className="profile-status-pill" data-status={member.status}>
                  {member.status === "active" ? "Active" : "Deleted"}
                </span>
                <span className="profile-role-pill" data-admin={member.admin ? "true" : undefined}>
                  {member.status === "revoked" ? "Deleted" : member.admin ? "Admin" : "Member"}
                </span>
              </div>
            </div>
            <div className="landing-dialog-soot" aria-hidden="true">
              <PictureAvatar
                picture={member.picture}
                palette={palette}
                fallbackName={member.name}
                size="lg"
                imgClassName="landing-dialog-soot-img"
              />
            </div>
          </div>

          <div className="landing-dialog-body profile-inspector-body">
            <dl className="profile-inspector-meta">
              <div className="profile-inspector-meta-row">
                <dt>Joined</dt>
                <dd>{formatUnixDate(member.createdAt)}</dd>
              </div>
              {member.revokedAt !== undefined && (
                <div className="profile-inspector-meta-row">
                  <dt>Deleted</dt>
                  <dd>{formatUnixDate(member.revokedAt)}</dd>
                </div>
              )}
            </dl>

            {waiting && (
              <p role="status" aria-live="polite" className="landing-dialog-status">
                <span className="landing-dialog-status-row">
                  <span className="landing-dialog-pulse" aria-hidden="true" />
                  {memberAction === "revoke" ? "Deleting member…" : "Updating role…"}
                </span>
              </p>
            )}

            {error !== "" && (
              <p role="alert" className="landing-dialog-alert">
                {error}
              </p>
            )}

            {isCurrentUser && (onEditProfile || onEnterHouse) && memberAction === "view" && (
              <div className="profile-inspector-actions">
                {onEditProfile && (
                  <button type="button" className="profile-action-btn" onClick={onEditProfile}>
                    Edit profile
                  </button>
                )}
                {onEnterHouse && (
                  <button
                    type="button"
                    className="profile-action-btn profile-action-btn-primary"
                    onClick={onEnterHouse}
                  >
                    Manage agents →
                  </button>
                )}
              </div>
            )}

            {viewerCanAdminister && member.status === "active" && memberAction === "view" && (
              <div className="profile-inspector-actions">
                <button
                  type="button"
                  className="profile-action-btn"
                  onClick={() => {
                    setMemberAction("toggle-admin");
                    setError("");
                  }}
                >
                  {member.admin ? "Remove admin" : "Make admin"}
                </button>
                {!isCurrentUser && (
                  <button
                    type="button"
                    className="profile-action-btn profile-action-btn-danger"
                    onClick={() => {
                      setMemberAction("revoke");
                      setError("");
                    }}
                  >
                    Delete member
                  </button>
                )}
              </div>
            )}

            {viewerCanAdminister &&
              member.status === "active" &&
              memberAction === "toggle-admin" && (
                <div className="profile-inspector-revoke">
                  <p className="profile-inspector-confirm">
                    {member.admin
                      ? `Remove administrator access from ${displayName}?`
                      : `Grant ${displayName} administrator access?`}
                  </p>
                  <div className="profile-inspector-actions">
                    <button
                      type="button"
                      className="profile-action-btn profile-action-btn-primary"
                      disabled={waiting}
                      onClick={() => void handleToggleAdminConfirm(member)}
                    >
                      {member.admin ? "Remove admin" : "Make admin"}
                    </button>
                    <button
                      type="button"
                      className="profile-action-btn profile-action-btn-ghost"
                      disabled={waiting}
                      onClick={() => {
                        setMemberAction("view");
                        setError("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

            {viewerCanAdminister &&
              member.status === "active" &&
              !isCurrentUser &&
              memberAction === "revoke" && (
                <div className="profile-inspector-revoke">
                  <p className="profile-inspector-confirm">
                    Delete {displayName}? Their account will be permanently disabled.
                  </p>
                  <div className="profile-inspector-actions">
                    <button
                      type="button"
                      className="profile-action-btn profile-action-btn-danger-solid"
                      disabled={waiting}
                      onClick={() => void handleRevokeConfirm(member)}
                    >
                      Delete member
                    </button>
                    <button
                      type="button"
                      className="profile-action-btn profile-action-btn-ghost"
                      disabled={waiting}
                      onClick={() => {
                        setMemberAction("view");
                        setError("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
          </div>
        </aside>
      </div>
    );
  }

  const { org, activeMembers, adminCount, sandboxCount } = mode;
  const showNameHint = submitAttempted && !isValidOrgName(draftOrgName);

  return (
    <div className="profile-inspector-dock profile-ui-reveal">
      <aside className="landing-dialog-sheet profile-inspector" aria-label={org.name}>
        <div className="landing-dialog-topbar">
          <span className="landing-dialog-brand" aria-hidden="true">
            <span className="landing-dialog-seal" />
            susu.dev
          </span>
          <button
            type="button"
            className="landing-dialog-close"
            aria-label="Close organization details"
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="profile-inspector-header">
          <div className="profile-inspector-title-row">
            <div>
              <p className="profile-inspector-eyebrow">Organization</p>
              <h2 className="profile-inspector-title">{org.name}</h2>
            </div>
            <span className="profile-status-pill" data-status={org.status}>
              Active
            </span>
          </div>
        </div>

        <div className="landing-dialog-body profile-inspector-body">
          <dl className="profile-inspector-meta">
            <div className="profile-inspector-meta-row">
              <dt>Created</dt>
              <dd>{formatUnixDate(org.createdAt)}</dd>
            </div>
            <div className="profile-inspector-meta-row">
              <dt>Members</dt>
              <dd>
                {activeMembers} active · {adminCount} {adminCount === 1 ? "admin" : "admins"}
              </dd>
            </div>
            <div className="profile-inspector-meta-row">
              <dt>Sandboxes</dt>
              <dd>{sandboxCount}</dd>
            </div>
          </dl>

          {waiting && (
            <p role="status" aria-live="polite" className="landing-dialog-status">
              <span className="landing-dialog-status-row">
                <span className="landing-dialog-pulse" aria-hidden="true" />
                Saving organization name…
              </span>
            </p>
          )}

          {error !== "" && (
            <p role="alert" className="landing-dialog-alert">
              {error}
            </p>
          )}

          {viewerCanAdminister && !renamingOrg && (
            <div className="profile-inspector-actions">
              <button
                type="button"
                className="profile-action-btn"
                onClick={() => {
                  setRenamingOrg(true);
                  setDraftOrgName(org.name);
                  setSubmitAttempted(false);
                  setError("");
                  queueMicrotask(() => orgNameInputRef.current?.focus());
                }}
              >
                Rename organization
              </button>
            </div>
          )}

          {viewerCanAdminister && renamingOrg && (
            <form
              className="landing-dialog-form profile-inspector-rename"
              onSubmit={(event) => void handleOrgRenameSubmit(event, org.id)}
              noValidate
            >
              <div className="landing-field">
                <label htmlFor={orgNameFieldId} className="landing-field-label">
                  Organization name
                </label>
                <input
                  ref={orgNameInputRef}
                  id={orgNameFieldId}
                  name="org-name"
                  type="text"
                  autoComplete="off"
                  className="landing-field-input"
                  value={draftOrgName}
                  disabled={waiting}
                  onChange={(event) => {
                    setDraftOrgName(event.target.value);
                    if (error !== "") setError("");
                  }}
                />
                {showNameHint && (
                  <span className="landing-field-hint">
                    Please enter a shorter, plain organization name without invisible characters.
                  </span>
                )}
              </div>
              <div className="profile-inspector-actions">
                <button
                  type="submit"
                  className="profile-action-btn profile-action-btn-primary"
                  disabled={waiting}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="profile-action-btn profile-action-btn-ghost"
                  disabled={waiting}
                  onClick={() => {
                    setRenamingOrg(false);
                    setDraftOrgName(org.name);
                    setSubmitAttempted(false);
                    setError("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </aside>
    </div>
  );
}
