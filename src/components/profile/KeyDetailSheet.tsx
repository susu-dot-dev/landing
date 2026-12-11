import {
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { runWithApproval } from "@/lib/approvals";
import {
  type ApiKey,
  type ApiKeyStatus,
  isValidKeyName,
  KEY_ERROR_MESSAGES,
  renameKey,
  revokeKey,
} from "@/lib/keys";
import { profileActionErrorMessage } from "@/lib/passkeyMessages";
import { formatUnixDate } from "./orgHelpers";

export interface KeyDetailSheetProps {
  apiKey: ApiKey;
  onClose: () => void;
  onUpdated: (updated: ApiKey) => void;
  onUnauthenticated?: () => void;
}

type InspectorMode = "view" | "rename" | "revoke";

const STATUS_LABELS: Record<ApiKeyStatus, string> = {
  active: "Active",
  revoked: "Revoked",
  expired: "Expired",
};

export function KeyDetailSheet({
  apiKey,
  onClose,
  onUpdated,
  onUnauthenticated,
}: KeyDetailSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const renameId = useId();
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  const onUpdatedRef = useRef(onUpdated);
  onUpdatedRef.current = onUpdated;
  const onUnauthenticatedRef = useRef(onUnauthenticated);
  onUnauthenticatedRef.current = onUnauthenticated;
  const apiKeyNameRef = useRef(apiKey.name);
  apiKeyNameRef.current = apiKey.name;
  const prevKeyIdRef = useRef(apiKey.id);

  const [mode, setMode] = useState<InspectorMode>("view");
  const [scopesExpanded, setScopesExpanded] = useState(false);
  const [draftName, setDraftName] = useState(apiKey.name);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    mountedRef.current = true;
    const dialog = dialogRef.current as HTMLDialogElement;
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
    return () => {
      mountedRef.current = false;
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    };
  }, []);

  // Reset inline action state when switching to a different key.
  useEffect(() => {
    if (prevKeyIdRef.current === apiKey.id) return;
    prevKeyIdRef.current = apiKey.id;
    setMode("view");
    setScopesExpanded(false);
    setDraftName(apiKeyNameRef.current);
    setSubmitAttempted(false);
    setWaiting(false);
    setError("");
  }, [apiKey.id]);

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

  const startRename = () => {
    setMode("rename");
    setDraftName(apiKey.name);
    setSubmitAttempted(false);
    setError("");
    queueMicrotask(() => renameInputRef.current?.focus());
  };

  const startRevoke = () => {
    setMode("revoke");
    setError("");
  };

  const cancelAction = () => {
    setMode("view");
    setDraftName(apiKey.name);
    setSubmitAttempted(false);
    setError("");
  };

  const runRename = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setWaiting(true);
    setError("");

    const result = await runWithApproval(() => renameKey(apiKey.id, draftName.trim()));

    inFlightRef.current = false;
    if (!mountedRef.current) return;
    setWaiting(false);

    if (!result.ok) {
      if (result.code === "unauthenticated") {
        onUnauthenticatedRef.current?.();
      }
      setError(profileActionErrorMessage(result.code, KEY_ERROR_MESSAGES));
      return;
    }

    setMode("view");
    setSubmitAttempted(false);
    onUpdatedRef.current(result.data);
  }, [apiKey.id, draftName]);

  const handleRenameSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    if (!isValidKeyName(draftName)) {
      renameInputRef.current?.focus();
      return;
    }
    void runRename();
  };

  const handleRevokeConfirm = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setWaiting(true);
    setError("");

    const result = await runWithApproval(() => revokeKey(apiKey.id));

    inFlightRef.current = false;
    if (!mountedRef.current) return;
    setWaiting(false);

    if (!result.ok) {
      if (result.code === "unauthenticated") {
        onUnauthenticatedRef.current?.();
      }
      setError(profileActionErrorMessage(result.code, KEY_ERROR_MESSAGES));
      return;
    }

    setMode("view");
    onUpdatedRef.current(result.data);
  };

  const showRenameHint = submitAttempted && !isValidKeyName(draftName);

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
            aria-label="Close key details"
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="profile-inspector-header profile-key-dialog-header">
          <div className="profile-inspector-title-row">
            <div>
              <p className="profile-inspector-eyebrow">API Key</p>
              <h2 id={titleId} className="profile-inspector-title">
                {apiKey.name}
              </h2>
            </div>
            <span className="profile-status-pill" data-status={apiKey.status}>
              {STATUS_LABELS[apiKey.status]}
            </span>
          </div>
        </div>

        <div className="landing-dialog-body profile-key-dialog-body">
          <dl className="profile-inspector-meta">
            <div className="profile-inspector-meta-row">
              <dt>Created</dt>
              <dd>{formatUnixDate(apiKey.createdAt)}</dd>
            </div>
            <div className="profile-inspector-meta-row">
              <dt>Expires</dt>
              <dd>{formatUnixDate(apiKey.expiresAt)}</dd>
            </div>
            {apiKey.revokedAt !== undefined && (
              <div className="profile-inspector-meta-row">
                <dt>Revoked</dt>
                <dd>{formatUnixDate(apiKey.revokedAt)}</dd>
              </div>
            )}
          </dl>

          <div className="landing-field">
            {apiKey.scopes.length > 0 ? (
              <>
                <button
                  type="button"
                  className="profile-scopes-toggle"
                  aria-expanded={scopesExpanded}
                  onClick={() => setScopesExpanded((prev) => !prev)}
                >
                  <span className="profile-scopes-toggle-label">
                    <span className="landing-field-label">Scopes</span>
                    <span className="profile-scopes-count">{apiKey.scopes.length}</span>
                  </span>
                  <span className="profile-scopes-chevron" aria-hidden="true">
                    ▾
                  </span>
                </button>
                {scopesExpanded && (
                  <ul className="profile-inspector-scopes">
                    {apiKey.scopes.map((scope) => (
                      <li key={scope}>
                        <code>{scope}</code>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                <span className="landing-field-label">Scopes</span>
                <p className="landing-field-hint">None</p>
              </>
            )}
          </div>

          {waiting && (
            <p role="status" aria-live="polite" className="landing-dialog-status">
              <span className="landing-dialog-status-row">
                <span className="landing-dialog-pulse" aria-hidden="true" />
                {mode === "rename" ? "Saving key name…" : "Revoking API key…"}
              </span>
            </p>
          )}

          {error !== "" && (
            <p role="alert" className="landing-dialog-alert">
              {error}
            </p>
          )}

          {apiKey.status === "active" && mode === "view" && (
            <div className="profile-inspector-actions">
              <button type="button" className="profile-action-btn" onClick={startRename}>
                Rename
              </button>
              <button
                type="button"
                className="profile-action-btn profile-action-btn-danger"
                onClick={startRevoke}
              >
                Revoke key
              </button>
            </div>
          )}

          {apiKey.status === "active" && mode === "rename" && (
            <form
              className="landing-dialog-form profile-inspector-rename"
              onSubmit={handleRenameSubmit}
              noValidate
            >
              <div className="landing-field">
                <label htmlFor={renameId} className="landing-field-label">
                  Key name
                </label>
                <input
                  ref={renameInputRef}
                  id={renameId}
                  name="key-name"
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
                {showRenameHint && (
                  <span className="landing-field-hint">
                    {draftName.trim() === ""
                      ? "Please enter a name for this API key."
                      : "Key names must be 256 characters or fewer without control characters."}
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
                  onClick={cancelAction}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {apiKey.status === "active" && mode === "revoke" && (
            <div className="profile-inspector-revoke">
              <p className="profile-inspector-confirm">
                Revoke this key? Any app or script using it will stop working.
              </p>
              <div className="profile-inspector-actions">
                <button
                  type="button"
                  className="profile-action-btn profile-action-btn-danger-solid"
                  disabled={waiting}
                  onClick={handleRevokeConfirm}
                >
                  Revoke key
                </button>
                <button
                  type="button"
                  className="profile-action-btn profile-action-btn-ghost"
                  disabled={waiting}
                  onClick={cancelAction}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
