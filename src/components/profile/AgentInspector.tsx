import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { PaletteKey } from "@/components/landing/types";
import {
  AGENT_ERROR_MESSAGES,
  type Agent,
  combineAgentPermissions,
  isValidAgentName,
  permissionLabel,
  revokeAgent,
  updateAgent,
} from "@/lib/agents";
import { runWithApproval } from "@/lib/approvals";
import { profileActionErrorMessage } from "@/lib/passkeyMessages";
import { PICTURE_LIBRARY_ERROR_MESSAGES } from "@/lib/pictureLibrary";
import { formatUnixDate } from "./orgHelpers";
import { PictureAvatar } from "./PictureAvatar";
import { PicturePicker, type PictureSelection, resolvePictureSelection } from "./PicturePicker";

export interface AgentInspectorProps {
  agent: Agent;
  sandboxName?: string;
  palette: PaletteKey;
  onClose: () => void;
  onAgentUpdated: (updated: Agent) => void;
  onUnauthenticated: () => void;
}

type AgentAction = "view" | "edit" | "delete";

export function AgentInspector({
  agent,
  sandboxName,
  palette,
  onClose,
  onAgentUpdated,
  onUnauthenticated,
}: AgentInspectorProps) {
  const prevIdRef = useRef(agent.id);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const nameFieldId = useId();

  const [action, setAction] = useState<AgentAction>("view");
  const [draftName, setDraftName] = useState(agent.name);
  const [pictureSelection, setPictureSelection] = useState<PictureSelection>(() =>
    agent.picture ? { kind: "descriptor", value: agent.picture } : { kind: "none" },
  );
  const [permissionsExpanded, setPermissionsExpanded] = useState(false);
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
    if (prevIdRef.current === agent.id) return;
    prevIdRef.current = agent.id;
    setAction("view");
    setDraftName(agent.name);
    setPictureSelection(
      agent.picture ? { kind: "descriptor", value: agent.picture } : { kind: "none" },
    );
    setPermissionsExpanded(false);
    setSubmitAttempted(false);
    setWaiting(false);
    setError("");
  }, [agent.id, agent.name, agent.picture]);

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

  const runGuarded = async (
    request: () => ReturnType<typeof updateAgent>,
    onSuccess: (updated: Agent) => void,
  ) => {
    inFlightRef.current = true;
    setWaiting(true);
    setError("");

    const result = await runWithApproval(request);
    inFlightRef.current = false;
    if (!mountedRef.current) return;
    setWaiting(false);

    if (!result.ok) {
      if (result.code === "unauthenticated") onUnauthenticated();
      setError(profileActionErrorMessage(result.code, AGENT_ERROR_MESSAGES));
      return;
    }

    onSuccess(result.data);
  };

  const handleEditSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    if (!isValidAgentName(draftName)) {
      nameInputRef.current?.focus();
      return;
    }

    const trimmedName = draftName.trim();
    const nameChanged = trimmedName !== agent.name;
    const hasPendingDeletes = (pictureSelection.pendingDeletes?.length ?? 0) > 0;
    const pictureMaybeChanged =
      pictureSelection.kind === "pending_upload" ||
      (pictureSelection.kind === "descriptor" && pictureSelection.value !== (agent.picture ?? ""));

    if (pictureSelection.kind === "none" && (!nameChanged || agent.picture !== undefined)) {
      setError(AGENT_ERROR_MESSAGES.invalid_picture);
      return;
    }

    if (!nameChanged && !pictureMaybeChanged && !hasPendingDeletes) {
      setAction("view");
      return;
    }

    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setWaiting(true);
    setError("");

    const resolved = await resolvePictureSelection(pictureSelection);
    if (!mountedRef.current) return;
    if (!resolved.ok) {
      inFlightRef.current = false;
      setWaiting(false);
      if (resolved.code === "unauthenticated") onUnauthenticated();
      setError(PICTURE_LIBRARY_ERROR_MESSAGES[resolved.code]);
      return;
    }

    const nextPicture =
      resolved.descriptor !== null && resolved.descriptor !== (agent.picture ?? "")
        ? resolved.descriptor
        : null;

    if (!nameChanged && nextPicture === null) {
      inFlightRef.current = false;
      setWaiting(false);
      setAction("view");
      setSubmitAttempted(false);
      return;
    }

    const patch: { name?: string; picture?: string | null } = {};
    if (nameChanged) patch.name = trimmedName;
    if (nextPicture !== null) patch.picture = nextPicture;

    inFlightRef.current = false;
    await runGuarded(
      () => updateAgent(agent.id, patch),
      (updated) => {
        setAction("view");
        setSubmitAttempted(false);
        onAgentUpdated(updated);
      },
    );
  };

  const handleDeleteConfirm = async () => {
    await runGuarded(
      () => revokeAgent(agent.id),
      (updated) => {
        setAction("view");
        onAgentUpdated(updated);
      },
    );
  };

  const previewPicture =
    action === "edit"
      ? pictureSelection.kind === "descriptor"
        ? pictureSelection.value
        : null
      : agent.picture;
  const previewSrc =
    action === "edit" &&
    (pictureSelection.kind === "descriptor" || pictureSelection.kind === "pending_upload")
      ? (pictureSelection.previewUrl ?? null)
      : null;
  const permissions = combineAgentPermissions(agent);
  const showNameHint = submitAttempted && !isValidAgentName(draftName);

  return (
    <div className="profile-inspector-dock profile-ui-reveal">
      <aside className="landing-dialog-sheet profile-inspector" aria-label={agent.name}>
        <div className="landing-dialog-topbar">
          <span className="landing-dialog-brand" aria-hidden="true">
            <span className="profile-agent-brand-diamond" />
            susu.dev
          </span>
          <button
            type="button"
            className="landing-dialog-close"
            aria-label="Close agent details"
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="landing-dialog-hero org-inspector-hero" data-has-soot="true">
          <div className="landing-dialog-heading">
            <p className="profile-inspector-eyebrow">
              {sandboxName ? `Sandbox · ${sandboxName}` : "Personal agent"}
            </p>
            <h2 className="profile-inspector-title">{agent.name}</h2>
            <div className="profile-member-badges">
              <span className="profile-status-pill" data-status={agent.status}>
                {agent.status === "active" ? "Active" : "Deleted"}
              </span>
              {agent.sandboxId !== undefined && (
                <span className="profile-role-pill">Sandboxed</span>
              )}
            </div>
          </div>
          <div className="landing-dialog-soot" aria-hidden="true">
            <PictureAvatar
              picture={previewPicture}
              previewSrc={previewSrc}
              palette={palette}
              fallbackName={action === "edit" ? draftName || agent.name : agent.name}
              size="lg"
              imgClassName="landing-dialog-soot-img"
            />
          </div>
        </div>

        <div className="landing-dialog-body profile-inspector-body">
          <dl className="profile-inspector-meta">
            <div className="profile-inspector-meta-row">
              <dt>Created</dt>
              <dd>{formatUnixDate(agent.createdAt)}</dd>
            </div>
            {agent.revokedAt !== undefined && (
              <div className="profile-inspector-meta-row">
                <dt>Deleted</dt>
                <dd>{formatUnixDate(agent.revokedAt)}</dd>
              </div>
            )}
            {sandboxName && (
              <div className="profile-inspector-meta-row">
                <dt>Sandbox</dt>
                <dd>{sandboxName}</dd>
              </div>
            )}
          </dl>

          <div className="landing-field">
            {permissions.length > 0 ? (
              <>
                <button
                  type="button"
                  className="profile-scopes-toggle"
                  aria-expanded={permissionsExpanded}
                  onClick={() => setPermissionsExpanded((prev) => !prev)}
                >
                  <span className="profile-scopes-toggle-label">
                    <span className="landing-field-label">Permissions</span>
                    <span className="profile-scopes-count">{permissions.length}</span>
                  </span>
                  <span className="profile-scopes-chevron" aria-hidden="true">
                    ▾
                  </span>
                </button>
                {permissionsExpanded && (
                  <ul className="profile-inspector-scopes" aria-label="Agent permissions">
                    {permissions.map((permission) => (
                      <li key={permission}>
                        <code>{permissionLabel(permission)}</code>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                <span className="landing-field-label">Permissions</span>
                <p className="landing-field-hint">None</p>
              </>
            )}
          </div>

          {waiting && (
            <p role="status" aria-live="polite" className="landing-dialog-status">
              <span className="landing-dialog-status-row">
                <span className="landing-dialog-pulse" aria-hidden="true" />
                {action === "delete" ? "Deleting agent…" : "Saving agent…"}
              </span>
            </p>
          )}

          {error !== "" && (
            <p role="alert" className="landing-dialog-alert">
              {error}
            </p>
          )}

          {agent.status === "active" && action === "view" && (
            <div className="profile-inspector-actions">
              <button
                type="button"
                className="profile-action-btn"
                onClick={() => {
                  setAction("edit");
                  setDraftName(agent.name);
                  setPictureSelection(
                    agent.picture ? { kind: "descriptor", value: agent.picture } : { kind: "none" },
                  );
                  setSubmitAttempted(false);
                  setError("");
                  queueMicrotask(() => nameInputRef.current?.focus());
                }}
              >
                Edit
              </button>
              <button
                type="button"
                className="profile-action-btn profile-action-btn-danger"
                onClick={() => {
                  setAction("delete");
                  setError("");
                }}
              >
                Delete agent
              </button>
            </div>
          )}

          {agent.status === "active" && action === "edit" && (
            <form
              className="landing-dialog-form profile-inspector-rename"
              onSubmit={(event) => void handleEditSubmit(event)}
              noValidate
            >
              <div className="landing-field">
                <label htmlFor={nameFieldId} className="landing-field-label">
                  Agent name
                </label>
                <input
                  ref={nameInputRef}
                  id={nameFieldId}
                  name="agent-name"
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
                    {draftName.trim() === ""
                      ? "Please enter a name for this agent."
                      : "Please enter a shorter, plain agent name without invisible characters."}
                  </span>
                )}
              </div>
              <fieldset className="landing-field profile-scope-fieldset">
                <legend className="landing-field-label">Picture</legend>
                <PicturePicker
                  initialPicture={agent.picture}
                  palette={palette}
                  nameHint={draftName}
                  disabled={waiting}
                  onSelectionChange={(next) => {
                    setPictureSelection(next);
                    if (error !== "") setError("");
                  }}
                  onUnauthenticated={onUnauthenticated}
                />
              </fieldset>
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
                    setAction("view");
                    setDraftName(agent.name);
                    setPictureSelection(
                      agent.picture
                        ? { kind: "descriptor", value: agent.picture }
                        : { kind: "none" },
                    );
                    setSubmitAttempted(false);
                    setError("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {agent.status === "active" && action === "delete" && (
            <div className="profile-inspector-revoke">
              <p className="profile-inspector-confirm">
                Delete {agent.name}? Its API keys will be deleted and it will stop working.
              </p>
              <div className="profile-inspector-actions">
                <button
                  type="button"
                  className="profile-action-btn profile-action-btn-danger-solid"
                  disabled={waiting}
                  onClick={() => void handleDeleteConfirm()}
                >
                  Delete agent
                </button>
                <button
                  type="button"
                  className="profile-action-btn profile-action-btn-ghost"
                  disabled={waiting}
                  onClick={() => {
                    setAction("view");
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
