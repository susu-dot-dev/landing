import {
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { PaletteKey } from "@/canvas/types";
import { type SootVariant, sootSrc, sootSrcSet } from "@/components/landing/InkStage";
import {
  AGENT_ERROR_MESSAGES,
  AGENT_PERMISSIONS,
  AGENT_SCOPE_PRESETS,
  AGENT_SPRITES,
  type AgentScopePreset,
  type AgentScopePresetId,
  type CreatedAgent,
  createAgent,
  DEFAULT_AGENT_SCOPE_PRESET,
  DEFAULT_AGENT_SPRITE,
  isValidAgentName,
  permissionLabel,
  resolveStandardPermissions,
  splitAgentPermissions,
} from "@/lib/agents";
import { runWithApproval } from "@/lib/approvals";
import type { Org } from "@/lib/orgs";
import { profileActionErrorMessage } from "@/lib/passkeyMessages";

export interface CreateAgentDialogProps {
  open: boolean;
  palette?: PaletteKey;
  sandboxes?: readonly Org[];
  initialSandboxId?: string;
  onClose: () => void;
  onCreated: (created: CreatedAgent) => void;
  onUnauthenticated?: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
}

type Status = { kind: "idle" } | { kind: "waiting" } | { kind: "error"; message: string };
type ScopeMode = AgentScopePresetId | "custom";

const IDLE: Status = { kind: "idle" };
const PALETTES: readonly PaletteKey[] = ["sumi", "twilight", "nocturne"];

export function CreateAgentDialog({
  open,
  palette: paletteProp,
  sandboxes = [],
  initialSandboxId = "",
  onClose,
  onCreated,
  onUnauthenticated,
  triggerRef,
}: CreateAgentDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  const triggerRefRef = useRef(triggerRef);
  triggerRefRef.current = triggerRef;
  const onCreatedRef = useRef(onCreated);
  onCreatedRef.current = onCreated;
  const onUnauthenticatedRef = useRef(onUnauthenticated);
  onUnauthenticatedRef.current = onUnauthenticated;

  const titleId = useId();
  const descId = useId();
  const nameId = useId();
  const sandboxIdField = useId();

  const [stagePalette, setStagePalette] = useState<PaletteKey>("sumi");
  const [name, setName] = useState("");
  const [sprite, setSprite] = useState<SootVariant>(DEFAULT_AGENT_SPRITE);
  const [sandboxId, setSandboxId] = useState(initialSandboxId);
  const [scopeMode, setScopeMode] = useState<ScopeMode>(DEFAULT_AGENT_SCOPE_PRESET);
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>(() =>
    resolveStandardPermissions(),
  );
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [status, setStatus] = useState<Status>(IDLE);
  const [created, setCreated] = useState<CreatedAgent | null>(null);
  const [copied, setCopied] = useState(false);

  const activeSandboxes = sandboxes.filter((org) => org.status === "active");
  const activePreset =
    scopeMode === "custom"
      ? null
      : (AGENT_SCOPE_PRESETS.find((preset) => preset.id === scopeMode) as AgentScopePreset);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current as HTMLDialogElement;

    if (open) {
      wasOpenRef.current = true;
      const stage = dialog.closest<HTMLElement>(".landing-stage")?.dataset.palette;
      setStagePalette(PALETTES.find((key) => key === stage) ?? "sumi");
      setSandboxId(initialSandboxId);
      setStatus(IDLE);
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
      queueMicrotask(() => nameInputRef.current?.focus());
    } else {
      if (dialog.open) {
        if (typeof dialog.close === "function") {
          dialog.close();
        } else {
          dialog.removeAttribute("open");
        }
      }
      setName("");
      setSprite(DEFAULT_AGENT_SPRITE);
      setSandboxId("");
      setScopeMode(DEFAULT_AGENT_SCOPE_PRESET);
      setSelectedPermissions(resolveStandardPermissions());
      setSubmitAttempted(false);
      setStatus(IDLE);
      setCreated(null);
      setCopied(false);
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        triggerRefRef.current?.current?.focus();
      }
    }
  }, [open, initialSandboxId]);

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

  const handleNameChange = (value: string) => {
    setName(value);
    if (status.kind === "error") setStatus(IDLE);
  };

  const handleScopeModeChange = (mode: ScopeMode) => {
    if (mode === "custom" && activePreset) {
      setSelectedPermissions([...activePreset.permissions]);
    }
    setScopeMode(mode);
    if (status.kind === "error") setStatus(IDLE);
  };

  const togglePermission = (permissionId: string) => {
    setSelectedPermissions((prev) =>
      prev.includes(permissionId)
        ? prev.filter((id) => id !== permissionId)
        : [...prev, permissionId],
    );
    if (status.kind === "error") setStatus(IDLE);
  };

  const runCreate = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus({ kind: "waiting" });

    const chosenPermissions = activePreset ? [...activePreset.permissions] : selectedPermissions;
    const { scopes, appScopes } = splitAgentPermissions(chosenPermissions);
    const result = await runWithApproval(() =>
      createAgent({
        name: name.trim(),
        scopes,
        appScopes,
        profile: { sprite },
        ...(sandboxId !== "" ? { sandboxId } : {}),
      }),
    );

    inFlightRef.current = false;
    if (!mountedRef.current) return;

    if (!result.ok) {
      if (result.code === "unauthenticated") {
        onUnauthenticatedRef.current?.();
      }
      setStatus({
        kind: "error",
        message: profileActionErrorMessage(result.code, AGENT_ERROR_MESSAGES),
      });
      return;
    }

    setStatus(IDLE);
    setCreated(result.data);
    onCreatedRef.current(result.data);
  }, [activePreset, name, sandboxId, selectedPermissions, sprite]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    if (!isValidAgentName(name)) {
      nameInputRef.current?.focus();
      return;
    }
    void runCreate();
  };

  const handleCopy = async () => {
    if (!created || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(created.key.token);
      if (mountedRef.current) setCopied(true);
    } catch {
      // Clipboard write may be denied in restricted browsing contexts.
    }
  };

  const waiting = status.kind === "waiting";
  const showNameHint = submitAttempted && !isValidAgentName(name);
  const sootPalette = paletteProp ?? stagePalette;
  const heroSoot: SootVariant = created ? (created.agent.profile.sprite ?? sprite) : sprite;

  const title = created ? "Agent created" : "New agent";
  const description = created
    ? "Your new agent is ready with its first API key."
    : "Create an agent identity with scoped permissions for tools and automation.";

  return (
    <dialog
      ref={dialogRef}
      className="landing-dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={handleCancel}
      onKeyDown={handleKeyDown}
      onClick={handleBackdropClick}
    >
      <div className="landing-dialog-sheet">
        <div className="landing-dialog-topbar">
          <span className="landing-dialog-brand" aria-hidden="true">
            <span className="profile-agent-brand-diamond" />
            susu.dev
          </span>
          <button
            type="button"
            className="landing-dialog-close"
            aria-label="Close new agent dialog"
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="landing-dialog-hero" data-has-soot="true">
          <div className="landing-dialog-heading">
            <h2 id={titleId} className="landing-dialog-title">
              {title}
            </h2>
            <p id={descId} className="landing-dialog-desc">
              {description}
            </p>
          </div>

          <div className="landing-dialog-soot" aria-hidden="true">
            <img
              key={heroSoot}
              className="landing-dialog-soot-img"
              src={sootSrc(sootPalette, heroSoot)}
              srcSet={sootSrcSet(sootPalette, heroSoot)}
              sizes="(max-width: 480px) 84px, 112px"
              alt=""
              data-variant={heroSoot}
            />
          </div>
        </div>

        <div className="landing-dialog-body">
          {created ? (
            <div className="landing-dialog-form">
              <div className="landing-field">
                <span className="landing-field-label">Agent name</span>
                <p className="profile-token-name">{created.agent.name}</p>
              </div>

              <div className="landing-field">
                <span className="landing-field-label">Agent API key</span>
                <div className="profile-token-box">
                  <code className="profile-token-value">{created.key.token}</code>
                  <button
                    type="button"
                    className="landing-dialog-link profile-token-copy"
                    onClick={handleCopy}
                  >
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>

              <p role="status" className="landing-dialog-notice">
                Copy this key now. For security, you won't be able to view it again.
              </p>

              <button type="button" className="landing-dialog-submit" onClick={onClose}>
                Done
              </button>
            </div>
          ) : (
            <form className="landing-dialog-form" onSubmit={handleSubmit} noValidate>
              <div className="landing-field">
                <label htmlFor={nameId} className="landing-field-label">
                  Agent name
                </label>
                <input
                  ref={nameInputRef}
                  id={nameId}
                  name="agent-name"
                  type="text"
                  autoComplete="off"
                  placeholder="e.g. Claude Code"
                  className="landing-field-input"
                  value={name}
                  disabled={waiting}
                  onChange={(event) => handleNameChange(event.target.value)}
                />
                {showNameHint && (
                  <span className="landing-field-hint">
                    {name.trim() === ""
                      ? "Please enter a name for this agent."
                      : "Agent names must be 256 characters or fewer without control characters."}
                  </span>
                )}
              </div>

              <fieldset className="landing-field profile-scope-fieldset">
                <legend className="landing-field-label">Avatar</legend>
                <div className="profile-sprite-picker">
                  {AGENT_SPRITES.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className="profile-sprite-option"
                      aria-pressed={sprite === option.id}
                      disabled={waiting}
                      onClick={() => setSprite(option.id)}
                    >
                      <img
                        className="profile-sprite-thumb"
                        src={sootSrc(sootPalette, option.id)}
                        srcSet={sootSrcSet(sootPalette, option.id)}
                        sizes="36px"
                        alt=""
                      />
                      <span className="profile-sprite-label">{option.label}</span>
                    </button>
                  ))}
                </div>
              </fieldset>

              {activeSandboxes.length > 0 && (
                <div className="landing-field">
                  <label htmlFor={sandboxIdField} className="landing-field-label">
                    Sandbox (optional)
                  </label>
                  <select
                    id={sandboxIdField}
                    name="sandbox"
                    className="landing-field-input"
                    value={sandboxId}
                    disabled={waiting}
                    onChange={(event) => setSandboxId(event.target.value)}
                  >
                    <option value="">None (personal)</option>
                    {activeSandboxes.map((sbx) => (
                      <option key={sbx.id} value={sbx.id}>
                        {sbx.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <fieldset className="landing-field profile-scope-fieldset">
                <legend className="landing-field-label">Permissions</legend>
                <div className="profile-scope-toggle profile-scope-toggle-3">
                  {AGENT_SCOPE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="profile-scope-mode"
                      aria-pressed={scopeMode === preset.id}
                      disabled={waiting}
                      onClick={() => handleScopeModeChange(preset.id)}
                    >
                      {preset.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="profile-scope-mode"
                    aria-pressed={scopeMode === "custom"}
                    disabled={waiting}
                    onClick={() => handleScopeModeChange("custom")}
                  >
                    Custom
                  </button>
                </div>

                {activePreset ? (
                  <>
                    <p className="landing-field-hint">{activePreset.description}</p>
                    <ul
                      className="profile-preset-scopes"
                      aria-label={`${activePreset.label} permissions`}
                    >
                      {activePreset.permissions.map((permission) => (
                        <li key={permission}>
                          <code>{permissionLabel(permission)}</code>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <>
                    <p className="landing-field-hint">
                      Choose what this agent is allowed to access.
                    </p>
                    <div className="profile-scope-list">
                      {AGENT_PERMISSIONS.map((permission) => (
                        <label key={permission.id} className="profile-scope-option">
                          <input
                            type="checkbox"
                            checked={selectedPermissions.includes(permission.id)}
                            disabled={waiting}
                            onChange={() => togglePermission(permission.id)}
                          />
                          <span className="profile-scope-meta">
                            <span className="profile-scope-name">{permission.label}</span>
                            <code className="profile-scope-id">{permission.id}</code>
                            <span className="profile-scope-desc">{permission.description}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </>
                )}
              </fieldset>

              {waiting && (
                <p role="status" aria-live="polite" className="landing-dialog-status">
                  <span className="landing-dialog-status-row">
                    <span className="landing-dialog-pulse" aria-hidden="true" />
                    Creating agent…
                  </span>
                </p>
              )}

              {status.kind === "error" && (
                <p role="alert" className="landing-dialog-alert">
                  {status.message}
                </p>
              )}

              <button type="submit" className="landing-dialog-submit" disabled={waiting}>
                Create agent
              </button>
            </form>
          )}
        </div>
      </div>
    </dialog>
  );
}
