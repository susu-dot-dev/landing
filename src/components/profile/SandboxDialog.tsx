import {
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { sootSrc, sootSrcSet } from "@/components/landing/InkStage";
import type { PaletteKey } from "@/components/landing/types";
import { runWithApproval } from "@/lib/approvals";
import {
  createSandbox,
  deleteSandbox,
  isValidOrgName,
  ORG_ERROR_MESSAGES,
  type Org,
  renameOrg,
} from "@/lib/orgs";
import { profileActionErrorMessage } from "@/lib/passkeyMessages";
import { formatSandboxTimeLeft, formatUnixDate } from "./orgHelpers";

export type SandboxDialogMode = { kind: "create" } | { kind: "detail"; org: Org };

export interface SandboxDialogProps {
  mode: SandboxDialogMode;
  palette: PaletteKey;
  onClose: () => void;
  onCreated: (created: Org) => void;
  onUpdated: (updated: Org) => void;
  onDeleted: (deleted: Org) => void;
  onUnauthenticated?: () => void;
}

type ActionMode = "view" | "rename" | "delete";

export function SandboxDialog({
  mode,
  palette,
  onClose,
  onCreated,
  onUpdated,
  onDeleted,
  onUnauthenticated,
}: SandboxDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const nameId = useId();
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);

  const modeKey = mode.kind === "create" ? "create" : mode.org.id;
  const prevKeyRef = useRef(modeKey);
  const initialName = mode.kind === "create" ? "" : mode.org.name;

  const [actionMode, setActionMode] = useState<ActionMode>("view");
  const [draftName, setDraftName] = useState(initialName);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    mountedRef.current = true;
    const dialog = dialogRef.current;
    if (mode.kind === "create" && dialog) {
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
      queueMicrotask(() => nameInputRef.current?.focus());
    }
    return () => {
      mountedRef.current = false;
      if (mode.kind === "create" && dialog) {
        if (typeof dialog.close === "function") {
          dialog.close();
        } else {
          dialog.removeAttribute("open");
        }
      }
    };
  }, [mode.kind]);

  useEffect(() => {
    if (mode.kind !== "detail") return;
    const handleDetailKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && document.querySelector("dialog[open]") === null) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleDetailKeyDown);
    return () => window.removeEventListener("keydown", handleDetailKeyDown);
  }, [mode.kind, onClose]);

  useEffect(() => {
    if (prevKeyRef.current === modeKey) return;
    prevKeyRef.current = modeKey;
    setActionMode("view");
    setDraftName(initialName);
    setSubmitAttempted(false);
    setWaiting(false);
    setError("");
  }, [modeKey, initialName]);

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    onClose();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === dialogRef.current) {
      onClose();
    }
  };

  const runGuarded = async (
    request: () => ReturnType<typeof createSandbox>,
    onSuccess: (org: Org) => void,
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
      if (result.code === "unauthenticated") onUnauthenticated?.();
      setError(profileActionErrorMessage(result.code, ORG_ERROR_MESSAGES));
      return;
    }

    onSuccess(result.data);
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    if (!isValidOrgName(draftName)) {
      nameInputRef.current?.focus();
      return;
    }
    await runGuarded(
      () => createSandbox(draftName.trim()),
      (created) => {
        onCreated(created);
        onClose();
      },
    );
  };

  const handleRenameSubmit = async (event: FormEvent<HTMLFormElement>, orgId: string) => {
    event.preventDefault();
    setSubmitAttempted(true);
    if (!isValidOrgName(draftName)) {
      nameInputRef.current?.focus();
      return;
    }
    await runGuarded(
      () => renameOrg(orgId, draftName.trim()),
      (updated) => {
        setActionMode("view");
        setSubmitAttempted(false);
        onUpdated(updated);
      },
    );
  };

  const handleDeleteConfirm = async (orgId: string) => {
    await runGuarded(
      () => deleteSandbox(orgId),
      (deleted) => {
        onDeleted(deleted);
        onClose();
      },
    );
  };

  const showNameHint = submitAttempted && !isValidOrgName(draftName);

  if (mode.kind === "create") {
    return (
      <dialog
        ref={dialogRef}
        className="landing-dialog profile-key-dialog"
        aria-labelledby={titleId}
        onCancel={handleCancel}
        onKeyDown={handleKeyDown}
        onClick={handleBackdropClick}
      >
        <div className="landing-dialog-sheet">
          <div className="landing-dialog-topbar">
            <span className="landing-dialog-brand" aria-hidden="true">
              <span className="landing-dialog-seal" />
              susu.dev
            </span>
            <button
              type="button"
              className="landing-dialog-close"
              aria-label="Close new sandbox dialog"
              onClick={onClose}
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>

          <div className="landing-dialog-hero" data-has-soot="true">
            <div className="landing-dialog-heading">
              <p className="profile-inspector-eyebrow">Sandbox</p>
              <h2 id={titleId} className="profile-inspector-title">
                New sandbox
              </h2>
              <p className="landing-dialog-desc">
                Create a temporary, isolated environment for testing and agents.
              </p>
            </div>
            <div className="landing-dialog-soot" aria-hidden="true">
              <img
                className="landing-dialog-soot-img"
                src={sootSrc(palette, "cape")}
                srcSet={sootSrcSet(palette, "cape")}
                sizes="112px"
                alt=""
                data-variant="cape"
              />
            </div>
          </div>

          <div className="landing-dialog-body profile-key-dialog-body">
            <form
              className="landing-dialog-form"
              onSubmit={(event) => void handleCreateSubmit(event)}
              noValidate
            >
              <div className="landing-field">
                <label htmlFor={nameId} className="landing-field-label">
                  Sandbox name
                </label>
                <input
                  ref={nameInputRef}
                  id={nameId}
                  name="sandbox-name"
                  type="text"
                  autoComplete="off"
                  placeholder="e.g. Staging"
                  className="landing-field-input"
                  value={draftName}
                  disabled={waiting}
                  onChange={(event) => {
                    setDraftName(event.target.value);
                    if (error !== "") setError("");
                  }}
                />
                {showNameHint && (
                  <span className="landing-field-hint">
                    Please enter a shorter, plain sandbox name without invisible characters.
                  </span>
                )}
              </div>

              {waiting && (
                <p role="status" aria-live="polite" className="landing-dialog-status">
                  <span className="landing-dialog-status-row">
                    <span className="landing-dialog-pulse" aria-hidden="true" />
                    Creating sandbox…
                  </span>
                </p>
              )}

              {error !== "" && (
                <p role="alert" className="landing-dialog-alert">
                  {error}
                </p>
              )}

              <div className="profile-inspector-actions">
                <button
                  type="submit"
                  className="profile-action-btn profile-action-btn-primary"
                  disabled={waiting}
                >
                  Create sandbox
                </button>
                <button
                  type="button"
                  className="profile-action-btn profile-action-btn-ghost"
                  disabled={waiting}
                  onClick={onClose}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      </dialog>
    );
  }

  const org = mode.org;
  const canRename = org.status === "active";

  return (
    <div className="profile-inspector-dock profile-ui-reveal">
      <aside className="landing-dialog-sheet profile-inspector" aria-labelledby={titleId}>
        <div className="landing-dialog-topbar">
          <span className="landing-dialog-brand" aria-hidden="true">
            <span className="landing-dialog-seal" />
            susu.dev
          </span>
          <button
            type="button"
            className="landing-dialog-close"
            aria-label="Close sandbox details"
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="profile-inspector-header">
          <div className="profile-inspector-title-row">
            <div>
              <p className="profile-inspector-eyebrow">Sandbox</p>
              <h2 id={titleId} className="profile-inspector-title">
                {org.name}
              </h2>
            </div>
            <span className="profile-status-pill" data-status={org.status}>
              {formatSandboxTimeLeft(org)}
            </span>
          </div>
        </div>

        <div className="landing-dialog-body profile-inspector-body">
          <dl className="profile-inspector-meta">
            <div className="profile-inspector-meta-row">
              <dt>Created</dt>
              <dd>{formatUnixDate(org.createdAt)}</dd>
            </div>
            {org.expiresAt !== undefined && (
              <div className="profile-inspector-meta-row">
                <dt>Expires</dt>
                <dd>{formatUnixDate(org.expiresAt)}</dd>
              </div>
            )}
          </dl>

          {waiting && (
            <p role="status" aria-live="polite" className="landing-dialog-status">
              <span className="landing-dialog-status-row">
                <span className="landing-dialog-pulse" aria-hidden="true" />
                {actionMode === "delete" ? "Deleting sandbox…" : "Saving sandbox name…"}
              </span>
            </p>
          )}

          {error !== "" && (
            <p role="alert" className="landing-dialog-alert">
              {error}
            </p>
          )}

          {actionMode === "view" && (
            <div className="profile-inspector-actions">
              {canRename && (
                <button
                  type="button"
                  className="profile-action-btn"
                  onClick={() => {
                    setActionMode("rename");
                    setDraftName(org.name);
                    setSubmitAttempted(false);
                    setError("");
                    queueMicrotask(() => nameInputRef.current?.focus());
                  }}
                >
                  Rename
                </button>
              )}
              <button
                type="button"
                className="profile-action-btn profile-action-btn-danger"
                onClick={() => {
                  setActionMode("delete");
                  setError("");
                }}
              >
                Delete sandbox
              </button>
            </div>
          )}

          {actionMode === "rename" && (
            <form
              className="landing-dialog-form profile-inspector-rename"
              onSubmit={(event) => void handleRenameSubmit(event, org.id)}
              noValidate
            >
              <div className="landing-field">
                <label htmlFor={nameId} className="landing-field-label">
                  Sandbox name
                </label>
                <input
                  ref={nameInputRef}
                  id={nameId}
                  name="sandbox-name"
                  type="text"
                  autoComplete="off"
                  className="landing-field-input"
                  value={draftName}
                  disabled={waiting}
                  onChange={(event) => {
                    setDraftName(event.target.value);
                    if (error !== "") setError("");
                  }}
                />
                {showNameHint && (
                  <span className="landing-field-hint">
                    Please enter a shorter, plain sandbox name without invisible characters.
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
                    setActionMode("view");
                    setDraftName(org.name);
                    setSubmitAttempted(false);
                    setError("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {actionMode === "delete" && (
            <div className="profile-inspector-revoke">
              <p className="profile-inspector-confirm">
                Delete {org.name}? Any agents confined to this sandbox will lose access.
              </p>
              <div className="profile-inspector-actions">
                <button
                  type="button"
                  className="profile-action-btn profile-action-btn-danger-solid"
                  disabled={waiting}
                  onClick={() => void handleDeleteConfirm(org.id)}
                >
                  Delete sandbox
                </button>
                <button
                  type="button"
                  className="profile-action-btn profile-action-btn-ghost"
                  disabled={waiting}
                  onClick={() => {
                    setActionMode("view");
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
