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
import { runWithApproval } from "@/lib/approvals";
import {
  ADMIN_KEY_SCOPES,
  type CreatedApiKey,
  createKey,
  DEFAULT_KEY_LIFETIME_DAYS,
  DEFAULT_KEY_SCOPE_PRESET,
  isValidKeyName,
  KEY_ERROR_MESSAGES,
  KEY_SCOPE_PRESETS,
  type KeyScopePreset,
  type KeyScopePresetId,
  USER_KEY_SCOPES,
} from "@/lib/keys";
import { profileActionErrorMessage } from "@/lib/passkeyMessages";

export interface CreateKeyDialogProps {
  open: boolean;
  palette?: PaletteKey;
  onClose: () => void;
  onCreated: (created: CreatedApiKey) => void;
  onUnauthenticated?: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
}

type Status = { kind: "idle" } | { kind: "waiting" } | { kind: "error"; message: string };
type ScopeMode = KeyScopePresetId | "custom";

const IDLE: Status = { kind: "idle" };
const PALETTES: readonly PaletteKey[] = ["sumi", "twilight", "nocturne"];

const LIFETIME_OPTIONS = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days (default)" },
  { days: 180, label: "180 days" },
  { days: 365, label: "1 year" },
] as const;

export function CreateKeyDialog({
  open,
  palette: paletteProp,
  onClose,
  onCreated,
  onUnauthenticated,
  triggerRef,
}: CreateKeyDialogProps) {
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
  const lifetimeId = useId();

  const [stagePalette, setStagePalette] = useState<PaletteKey>("sumi");
  const [name, setName] = useState("");
  const [lifetimeDays, setLifetimeDays] = useState<number>(DEFAULT_KEY_LIFETIME_DAYS);
  const [scopeMode, setScopeMode] = useState<ScopeMode>(DEFAULT_KEY_SCOPE_PRESET);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [status, setStatus] = useState<Status>(IDLE);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [copied, setCopied] = useState(false);

  const activePreset =
    scopeMode === "custom"
      ? null
      : (KEY_SCOPE_PRESETS.find((preset) => preset.id === scopeMode) as KeyScopePreset);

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
      setLifetimeDays(DEFAULT_KEY_LIFETIME_DAYS);
      setScopeMode(DEFAULT_KEY_SCOPE_PRESET);
      setSelectedScopes([]);
      setSubmitAttempted(false);
      setStatus(IDLE);
      setCreated(null);
      setCopied(false);
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        triggerRefRef.current?.current?.focus();
      }
    }
  }, [open]);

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
    setScopeMode(mode);
    if (status.kind === "error") setStatus(IDLE);
  };

  const toggleScope = (scopeId: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((id) => id !== scopeId) : [...prev, scopeId],
    );
    if (status.kind === "error") setStatus(IDLE);
  };

  const runCreate = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus({ kind: "waiting" });

    const scopes = activePreset ? [...activePreset.scopes] : selectedScopes;
    const result = await runWithApproval(() =>
      createKey({
        name: name.trim(),
        scopes,
        lifetimeDays,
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
        message: profileActionErrorMessage(result.code, KEY_ERROR_MESSAGES),
      });
      return;
    }

    setStatus(IDLE);
    setCreated(result.data);
    onCreatedRef.current(result.data);
  }, [activePreset, lifetimeDays, name, selectedScopes]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    if (!isValidKeyName(name)) {
      nameInputRef.current?.focus();
      return;
    }
    if (scopeMode === "custom" && selectedScopes.length === 0) {
      return;
    }
    void runCreate();
  };

  const handleCopy = async () => {
    if (!created || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(created.token);
      if (mountedRef.current) setCopied(true);
    } catch {
      // Clipboard write may be denied in restricted browsing contexts.
    }
  };

  const waiting = status.kind === "waiting";
  const nameValid = isValidKeyName(name);
  const showNameHint = submitAttempted && !nameValid;
  const showScopeHint = submitAttempted && scopeMode === "custom" && selectedScopes.length === 0;

  const sootPalette = paletteProp ?? stagePalette;
  const sootVariant: SootVariant = created ? "cape" : status.kind === "error" ? "blazer" : "coat";

  const title = created ? "API key created" : "Create API key";
  const description = created
    ? "Your new key is ready to use."
    : "Issue a personal token for scripts, CLI tools, or automation.";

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
            <span className="landing-dialog-seal" />
            susu.dev
          </span>
          <button
            type="button"
            className="landing-dialog-close"
            aria-label="Close create API key dialog"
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
              key={sootVariant}
              className="landing-dialog-soot-img"
              src={sootSrc(sootPalette, sootVariant)}
              srcSet={sootSrcSet(sootPalette, sootVariant)}
              sizes="(max-width: 480px) 84px, 112px"
              alt=""
              data-variant={sootVariant}
            />
          </div>
        </div>

        <div className="landing-dialog-body">
          {created ? (
            <div className="landing-dialog-form">
              <div className="landing-field">
                <span className="landing-field-label">Key name</span>
                <p className="profile-token-name">{created.name}</p>
              </div>

              <div className="landing-field">
                <span className="landing-field-label">Secret token</span>
                <div className="profile-token-box">
                  <code className="profile-token-value">{created.token}</code>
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
                  Key name
                </label>
                <input
                  ref={nameInputRef}
                  id={nameId}
                  name="key-name"
                  type="text"
                  autoComplete="off"
                  placeholder="e.g. Laptop CLI"
                  className="landing-field-input"
                  value={name}
                  disabled={waiting}
                  onChange={(event) => handleNameChange(event.target.value)}
                />
                {showNameHint && (
                  <span className="landing-field-hint">
                    {name.trim() === ""
                      ? "Please enter a name for this API key."
                      : "Key names must be 256 characters or fewer without control characters."}
                  </span>
                )}
              </div>

              <div className="landing-field">
                <label htmlFor={lifetimeId} className="landing-field-label">
                  Expiration
                </label>
                <select
                  id={lifetimeId}
                  name="expiration"
                  className="landing-field-input"
                  value={lifetimeDays}
                  disabled={waiting}
                  onChange={(event) => setLifetimeDays(Number(event.target.value))}
                >
                  {LIFETIME_OPTIONS.map((option) => (
                    <option key={option.days} value={option.days}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <fieldset className="landing-field profile-scope-fieldset">
                <legend className="landing-field-label">Permissions</legend>
                <div className="profile-scope-toggle">
                  {KEY_SCOPE_PRESETS.map((preset) => (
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
                      aria-label={`${activePreset.label} scopes`}
                    >
                      {activePreset.scopes.map((scope) => (
                        <li key={scope}>
                          <code>{scope}</code>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <>
                    <p className="landing-field-hint">
                      Choose the specific scopes this key is allowed to use.
                    </p>
                    <div className="profile-scope-list">
                      {[...USER_KEY_SCOPES, ...ADMIN_KEY_SCOPES].map((scope) => (
                        <label key={scope.id} className="profile-scope-option">
                          <input
                            type="checkbox"
                            checked={selectedScopes.includes(scope.id)}
                            disabled={waiting}
                            onChange={() => toggleScope(scope.id)}
                          />
                          <span className="profile-scope-meta">
                            <span className="profile-scope-name">{scope.label}</span>
                            <code className="profile-scope-id">{scope.id}</code>
                            <span className="profile-scope-desc">{scope.description}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                    {showScopeHint && (
                      <span className="landing-field-hint">
                        Select at least one scope, or choose a preset.
                      </span>
                    )}
                  </>
                )}
              </fieldset>

              {waiting && (
                <p role="status" aria-live="polite" className="landing-dialog-status">
                  <span className="landing-dialog-status-row">
                    <span className="landing-dialog-pulse" aria-hidden="true" />
                    Creating API key…
                  </span>
                </p>
              )}

              {status.kind === "error" && (
                <p role="alert" className="landing-dialog-alert">
                  {status.message}
                </p>
              )}

              <button type="submit" className="landing-dialog-submit" disabled={waiting}>
                Create API key
              </button>
            </form>
          )}
        </div>
      </div>
    </dialog>
  );
}
