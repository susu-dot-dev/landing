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
import { redirectToApp } from "@/lib/app";
import { login } from "@/lib/login";
import { LOGIN_ERROR_MESSAGES, REGISTER_ERROR_MESSAGES } from "@/lib/passkeyMessages";
import {
  INVITE_CODE_PREFIX,
  type InvitedOrg,
  isValidCode,
  isValidEmail,
  isValidName,
  isValidOrgName,
  preRegister,
  type RegisterErrorCode,
  register,
} from "@/lib/register";
import { type SootVariant, sootSrc, sootSrcSet } from "./InkStage";

export interface LoginDialogProps {
  open: boolean;
  /** Which view to open on. "login" starts the passkey ceremony at once; "register" does not. */
  mode?: View;
  /** Optional invitation code to pre-fill when opening on the register view. */
  initialCode?: string;
  onClose: () => void;
  /**
   * Called once a passkey login succeeded and the dialog's own work is done. When given, it
   * replaces the default (redirect to the app's /api/auth/login): the caller decides where the user goes
   * next, e.g. /oauth/login resuming its sealed request.
   */
  onSignedIn?: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  /** Palette of the soot sprite. Defaults to the enclosing stage's palette, else sumi. */
  palette?: PaletteKey;
}

export type View = "login" | "register";

/** `idle` is only seen in the login view before the ceremony starts, or after a register. */
type Status = { kind: "idle" } | { kind: "waiting" } | { kind: "error"; message: string };

type PreRegisterState =
  | { kind: "idle" }
  | { kind: "checking"; code: string }
  | { kind: "valid"; code: string; org: InvitedOrg | null }
  | { kind: "invalid"; code: string; codeError: RegisterErrorCode };

const IDLE: Status = { kind: "idle" };
const PRE_REGISTER_IDLE: PreRegisterState = { kind: "idle" };
const PRE_REGISTER_ERROR_DELAY_MS = 300;

function roleWithArticle(role: string): string {
  return `${/^[aeiou]/i.test(role) ? "an" : "a"} ${role}`;
}

const PALETTES: readonly PaletteKey[] = ["sumi", "twilight", "nocturne"];

/** The code is shown as a prefix and a few trailing characters, never in full. */
function maskCode(code: string): string {
  const tail = code.trim().slice(-4);
  return `${INVITE_CODE_PREFIX}••••${tail}`;
}

function CheckIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.25 8.5 6.5 11.75 13 4.75"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LoginDialog({
  open,
  mode = "login",
  initialCode,
  onClose,
  onSignedIn,
  triggerRef,
  palette: paletteProp,
}: LoginDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const codeInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const orgNameInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);
  // Guards against starting a second ceremony while one is in flight.
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  // Whether to collapse the code field and focus Full name once preRegister succeeds.
  const autoCollapseRef = useRef(false);
  const focusNameRef = useRef(false);
  // Pre-filled and pasted codes surface pre-register errors immediately; typing debounces them.
  const immediateErrorRef = useRef(false);
  const justPastedRef = useRef(false);
  const pendingErrorRef = useRef<{ code: string; codeError: RegisterErrorCode } | null>(null);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const triggerRefRef = useRef(triggerRef);
  triggerRefRef.current = triggerRef;
  const onSignedInRef = useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;
  // Read when the dialog opens; changing them while open must not restart anything.
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const initialCodeRef = useRef(initialCode);
  initialCodeRef.current = initialCode;

  const titleId = useId();
  const descId = useId();
  const codeId = useId();
  const nameId = useId();
  const emailId = useId();
  const orgNameId = useId();

  const [view, setView] = useState<View>("login");
  const [stagePalette, setStagePalette] = useState<PaletteKey>("sumi");
  const [status, setStatus] = useState<Status>(IDLE);
  const [notice, setNotice] = useState("");

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [orgName, setOrgName] = useState("");
  const [preRegisterState, setPreRegisterState] = useState<PreRegisterState>(PRE_REGISTER_IDLE);
  // Whether the code field is expanded. It collapses once preRegister confirms the code.
  const [editingCode, setEditingCode] = useState(true);
  const [codeTouched, setCodeTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Only reachable when nothing is in flight: the open effect fires on a transition and the
  // "Try again" button isn't rendered while waiting.
  const runLogin = useCallback(async () => {
    inFlightRef.current = true;
    setNotice("");
    setStatus({ kind: "waiting" });
    const result = await login();
    inFlightRef.current = false;
    if (!mountedRef.current) return;
    if (!result.ok) {
      setStatus({ kind: "error", message: LOGIN_ERROR_MESSAGES[result.code] });
      return;
    }
    setStatus(IDLE);
    if (onSignedInRef.current) {
      onSignedInRef.current();
      return;
    }
    redirectToApp();
  }, []);

  const runRegister = useCallback(async () => {
    const trimmed = code.trim();
    if (
      inFlightRef.current ||
      preRegisterState.kind !== "valid" ||
      preRegisterState.code !== trimmed ||
      !isValidName(name) ||
      !isValidEmail(email) ||
      (preRegisterState.org === null && !isValidOrgName(orgName))
    ) {
      return;
    }
    inFlightRef.current = true;
    setStatus({ kind: "waiting" });
    const result = await register(
      preRegisterState.org === null ? { code, name, email, orgName } : { code, name, email },
    );
    inFlightRef.current = false;
    if (!mountedRef.current) return;
    if (!result.ok) {
      // A bad code needs the field back; everything else is a retry of the passkey.
      if (result.code === "invitation_rejected" || result.code === "invalid_invitation") {
        setEditingCode(true);
        setPreRegisterState({ kind: "invalid", code: trimmed, codeError: result.code });
      }
      setStatus({ kind: "error", message: REGISTER_ERROR_MESSAGES[result.code] });
      return;
    }
    // The code is spent. Registering does not sign in: send them to log in.
    setCode("");
    setName("");
    setEmail("");
    setOrgName("");
    setPreRegisterState(PRE_REGISTER_IDLE);
    autoCollapseRef.current = false;
    setEditingCode(true);
    setCodeTouched(false);
    setSubmitAttempted(false);
    setStatus(IDLE);
    setNotice("You're all set! Sign in to continue.");
    setView("login");
  }, [code, name, email, orgName, preRegisterState]);

  // Open/close the native dialog, and kick off the passkey as soon as the dialog opens.
  useEffect(() => {
    const dialog = dialogRef.current as HTMLDialogElement;

    if (open) {
      wasOpenRef.current = true;
      const stage = dialog.closest<HTMLElement>(".landing-stage")?.dataset.palette;
      setStagePalette(PALETTES.find((key) => key === stage) ?? "sumi");
      setView(modeRef.current);
      setNotice("");
      setStatus(IDLE);
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
      if (modeRef.current === "login") {
        void runLogin();
      } else {
        const prefilled = (initialCodeRef.current ?? "").trim();
        const valid = isValidCode(prefilled);
        autoCollapseRef.current = valid;
        immediateErrorRef.current = valid;
        justPastedRef.current = false;
        setCode(prefilled);
        setEditingCode(true);
        setCodeTouched(prefilled !== "" && !valid);
        if (!valid) {
          queueMicrotask(() => codeInputRef.current?.focus());
        }
      }
    } else {
      if (dialog.open) {
        if (typeof dialog.close === "function") {
          dialog.close();
        } else {
          dialog.removeAttribute("open");
        }
      }
      autoCollapseRef.current = false;
      immediateErrorRef.current = false;
      justPastedRef.current = false;
      pendingErrorRef.current = null;
      clearTimeout(errorTimerRef.current);
      setCode("");
      setName("");
      setEmail("");
      setOrgName("");
      setPreRegisterState(PRE_REGISTER_IDLE);
      setEditingCode(true);
      setCodeTouched(false);
      setSubmitAttempted(false);
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        triggerRefRef.current?.current?.focus();
      }
    }
  }, [open, runLogin]);

  // Validate the invitation code with POST /api/pre-register as soon as it has a valid shape.
  useEffect(() => {
    clearTimeout(errorTimerRef.current);
    pendingErrorRef.current = null;
    if (!open || view !== "register") return;
    const trimmed = code.trim();
    if (!isValidCode(trimmed)) {
      setPreRegisterState(PRE_REGISTER_IDLE);
      return;
    }
    let cancelled = false;
    setPreRegisterState({ kind: "checking", code: trimmed });
    void preRegister(trimmed).then((result) => {
      if (cancelled || !mountedRef.current) return;
      if (result.ok) {
        setPreRegisterState({ kind: "valid", code: trimmed, org: result.org });
        if (autoCollapseRef.current) {
          autoCollapseRef.current = false;
          focusNameRef.current = true;
          setEditingCode(false);
        }
        return;
      }
      autoCollapseRef.current = false;
      setEditingCode(true);
      if (immediateErrorRef.current) {
        setPreRegisterState({ kind: "invalid", code: trimmed, codeError: result.code });
        return;
      }
      pendingErrorRef.current = { code: trimmed, codeError: result.code };
      errorTimerRef.current = setTimeout(() => {
        pendingErrorRef.current = null;
        setPreRegisterState({ kind: "invalid", code: trimmed, codeError: result.code });
      }, PRE_REGISTER_ERROR_DELAY_MS);
    });
    return () => {
      cancelled = true;
      clearTimeout(errorTimerRef.current);
    };
  }, [open, view, code]);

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

  const handleCodePaste = () => {
    justPastedRef.current = true;
  };

  const handleCodeChange = (value: string) => {
    autoCollapseRef.current = false;
    if (justPastedRef.current) {
      justPastedRef.current = false;
      immediateErrorRef.current = true;
    } else {
      immediateErrorRef.current = false;
    }
    setCode(value);
    if (status.kind === "error") setStatus(IDLE);
  };

  const handleNameChange = (value: string) => {
    setName(value);
    if (status.kind === "error") setStatus(IDLE);
  };

  const handleEmailChange = (value: string) => {
    setEmail(value);
    if (status.kind === "error") setStatus(IDLE);
  };

  const handleOrgNameChange = (value: string) => {
    setOrgName(value);
    if (status.kind === "error") setStatus(IDLE);
  };

  const flushPendingCodeError = (trimmed: string) => {
    immediateErrorRef.current = true;
    const pending = pendingErrorRef.current;
    if (pending && pending.code === trimmed) {
      clearTimeout(errorTimerRef.current);
      pendingErrorRef.current = null;
      setPreRegisterState({ kind: "invalid", code: trimmed, codeError: pending.codeError });
    }
  };

  // Once pre-register confirms the code, tuck the field away.
  const handleCodeBlur = () => {
    const trimmed = code.trim();
    if (trimmed !== "") setCodeTouched(true);
    if (preRegisterState.kind === "valid" && preRegisterState.code === trimmed) {
      setEditingCode(false);
    } else if (preRegisterState.kind === "checking" && preRegisterState.code === trimmed) {
      autoCollapseRef.current = true;
      flushPendingCodeError(trimmed);
    }
  };

  const handleCodeKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    const value = event.currentTarget.value;
    const trimmed = value.trim();
    if (preRegisterState.kind === "valid" && preRegisterState.code === trimmed && name === "") {
      event.preventDefault();
      setEditingCode(false);
      queueMicrotask(() => nameInputRef.current?.focus());
    } else if (!isValidCode(value) || preRegisterState.kind === "invalid") {
      event.preventDefault();
      if (trimmed !== "") setCodeTouched(true);
    } else if (preRegisterState.kind === "checking") {
      event.preventDefault();
      flushPendingCodeError(trimmed);
    }
  };

  const handleNameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && isValidName(event.currentTarget.value) && email === "") {
      event.preventDefault();
      emailInputRef.current?.focus();
    }
  };

  const handleEditCode = () => {
    autoCollapseRef.current = false;
    setEditingCode(true);
    queueMicrotask(() => codeInputRef.current?.focus());
  };

  const handleRegisterSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    const trimmed = code.trim();
    if (preRegisterState.kind !== "valid" || preRegisterState.code !== trimmed) {
      setEditingCode(true);
      queueMicrotask(() => codeInputRef.current?.focus());
      return;
    }
    if (!isValidName(name)) {
      nameInputRef.current?.focus();
      return;
    }
    if (!isValidEmail(email)) {
      emailInputRef.current?.focus();
      return;
    }
    if (preRegisterState.org === null && !isValidOrgName(orgName)) {
      orgNameInputRef.current?.focus();
      return;
    }
    void runRegister();
  };

  const waiting = status.kind === "waiting";
  const trimmedCode = code.trim();
  const codeShapeValid = isValidCode(code);
  const codeVerified = preRegisterState.kind === "valid" && preRegisterState.code === trimmedCode;
  const codeServerInvalid =
    preRegisterState.kind === "invalid" && preRegisterState.code === trimmedCode;
  const codeCollapsed = codeVerified && !editingCode;
  const codePrefixBroken =
    trimmedCode !== "" &&
    !INVITE_CODE_PREFIX.startsWith(trimmedCode) &&
    !trimmedCode.startsWith(INVITE_CODE_PREFIX);
  const codeHasBadChars =
    trimmedCode.startsWith(INVITE_CODE_PREFIX) &&
    trimmedCode.length > INVITE_CODE_PREFIX.length &&
    !codeShapeValid;
  const showCodeHint =
    !codeShapeValid &&
    (submitAttempted ||
      (trimmedCode !== "" && (codeTouched || codePrefixBroken || codeHasBadChars)));
  const codeInvalid = codeServerInvalid || showCodeHint;

  const showDetails = codeVerified;
  useEffect(() => {
    if (showDetails && focusNameRef.current) {
      focusNameRef.current = false;
      nameInputRef.current?.focus();
    }
  }, [showDetails]);
  const invitedOrg = codeVerified ? preRegisterState.org : null;
  const nameValid = isValidName(name);
  const showNameHint = submitAttempted && !nameValid;
  const emailValid = isValidEmail(email);
  const showEmailHint = submitAttempted && !emailValid;
  const orgNameValid = isValidOrgName(orgName);
  const showOrgNameHint = submitAttempted && invitedOrg === null && !orgNameValid;

  const sootPalette = paletteProp ?? stagePalette;
  const sootVariant: SootVariant =
    status.kind === "error" || codeServerInvalid ? "blazer" : view === "login" ? "cape" : "nehru";

  const title = view === "login" ? "Sign in to susu.dev" : "Welcome to susu.dev";
  const description =
    view === "login"
      ? notice !== ""
        ? "Your account is ready. Confirm on your device to sign in."
        : "Confirm on your device to continue."
      : showDetails
        ? invitedOrg !== null
          ? `You've been invited to join ${invitedOrg.name} as ${roleWithArticle(invitedOrg.role)}.`
          : "Add your name and email to finish setting up your account."
        : "susu.dev is invite-only. Enter your invitation code to get started.";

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
            aria-label={view === "login" ? "Close sign in dialog" : "Close registration dialog"}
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
          {view === "login" ? (
            <div className="landing-dialog-form">
              {notice !== "" && (
                <p role="status" className="landing-dialog-notice">
                  <span className="landing-code-check" aria-hidden="true">
                    <CheckIcon />
                  </span>
                  <span>{notice}</span>
                </p>
              )}

              {status.kind === "waiting" && (
                <p role="status" aria-live="polite" className="landing-dialog-status">
                  <span className="landing-dialog-status-row">
                    <span className="landing-dialog-pulse" aria-hidden="true" />
                    Waiting for confirmation…
                  </span>
                  <span className="landing-dialog-hint">
                    Follow the prompt from your browser or device.
                  </span>
                </p>
              )}

              {status.kind === "error" && (
                <p role="alert" className="landing-dialog-alert">
                  {status.message}
                </p>
              )}

              {status.kind !== "waiting" && (
                <button type="button" className="landing-dialog-submit" onClick={() => runLogin()}>
                  {status.kind === "error" ? "Try again" : "Sign in"}
                </button>
              )}
            </div>
          ) : (
            <form className="landing-dialog-form" onSubmit={handleRegisterSubmit} noValidate>
              {codeCollapsed ? (
                <div className="landing-field">
                  <span className="landing-field-label">Invitation code</span>
                  <div className="landing-code-summary">
                    <span className="landing-code-badge">
                      <span className="landing-code-check" aria-hidden="true">
                        <CheckIcon />
                      </span>
                      <span className="landing-code-masked">{maskCode(code)}</span>
                    </span>
                    <button
                      type="button"
                      className="landing-dialog-link"
                      disabled={waiting}
                      onClick={handleEditCode}
                    >
                      Edit
                    </button>
                  </div>
                </div>
              ) : (
                <div className="landing-field">
                  <label htmlFor={codeId} className="landing-field-label">
                    Invitation code
                  </label>
                  <div className="landing-input-wrap">
                    <input
                      ref={codeInputRef}
                      id={codeId}
                      name="invitation-code"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={`${INVITE_CODE_PREFIX}…`}
                      className="landing-field-input landing-field-input-code"
                      value={code}
                      disabled={waiting}
                      aria-invalid={codeInvalid ? "true" : undefined}
                      onPaste={handleCodePaste}
                      onChange={(event) => handleCodeChange(event.target.value)}
                      onBlur={handleCodeBlur}
                      onKeyDown={handleCodeKeyDown}
                    />
                    <span
                      className="landing-field-check"
                      data-valid={codeVerified ? "true" : undefined}
                      aria-hidden="true"
                    >
                      <CheckIcon />
                    </span>
                  </div>
                  {codeServerInvalid ? (
                    <span className="landing-field-hint landing-field-hint-error">
                      {REGISTER_ERROR_MESSAGES[preRegisterState.codeError]}
                    </span>
                  ) : (
                    showCodeHint && (
                      <span className="landing-field-hint landing-field-hint-error">
                        Invitation codes start with {INVITE_CODE_PREFIX} and use only letters,
                        numbers, hyphens, or underscores.
                      </span>
                    )
                  )}
                </div>
              )}

              {!showDetails && status.kind === "error" && (
                <p role="alert" className="landing-dialog-alert">
                  {status.message}
                </p>
              )}

              {showDetails && (
                <div className="landing-register-details">
                  <div className="landing-field">
                    <label htmlFor={nameId} className="landing-field-label">
                      Full name
                    </label>
                    <div className="landing-input-wrap">
                      <input
                        ref={nameInputRef}
                        id={nameId}
                        name="name"
                        type="text"
                        autoComplete="name"
                        className="landing-field-input"
                        value={name}
                        disabled={waiting}
                        onChange={(event) => handleNameChange(event.target.value)}
                        onKeyDown={handleNameKeyDown}
                      />
                      <span
                        className="landing-field-check"
                        data-valid={nameValid ? "true" : undefined}
                        aria-hidden="true"
                      >
                        <CheckIcon />
                      </span>
                    </div>
                    {showNameHint && (
                      <span className="landing-field-hint">
                        {name.trim() === ""
                          ? "Please enter your name."
                          : "Please enter a shorter, plain name without invisible characters."}
                      </span>
                    )}
                  </div>

                  <div className="landing-field">
                    <label htmlFor={emailId} className="landing-field-label">
                      Email
                    </label>
                    <div className="landing-input-wrap">
                      <input
                        ref={emailInputRef}
                        id={emailId}
                        name="email"
                        type="email"
                        autoComplete="email"
                        inputMode="email"
                        spellCheck={false}
                        className="landing-field-input"
                        value={email}
                        disabled={waiting}
                        onChange={(event) => handleEmailChange(event.target.value)}
                      />
                      <span
                        className="landing-field-check"
                        data-valid={emailValid ? "true" : undefined}
                        aria-hidden="true"
                      >
                        <CheckIcon />
                      </span>
                    </div>
                    {showEmailHint && (
                      <span className="landing-field-hint">
                        Enter a valid email address like name@example.com.
                      </span>
                    )}
                  </div>

                  {invitedOrg === null && (
                    <div className="landing-field">
                      <label htmlFor={orgNameId} className="landing-field-label">
                        Organization name
                      </label>
                      <div className="landing-input-wrap">
                        <input
                          ref={orgNameInputRef}
                          id={orgNameId}
                          name="org-name"
                          type="text"
                          autoComplete="organization"
                          placeholder="(optional)"
                          className="landing-field-input"
                          value={orgName}
                          disabled={waiting}
                          aria-invalid={showOrgNameHint ? "true" : undefined}
                          onChange={(event) => handleOrgNameChange(event.target.value)}
                        />
                        <span
                          className="landing-field-check"
                          data-valid={orgName.trim() !== "" && orgNameValid ? "true" : undefined}
                          aria-hidden="true"
                        >
                          <CheckIcon />
                        </span>
                      </div>
                      {showOrgNameHint && (
                        <span className="landing-field-hint landing-field-hint-error">
                          Please enter a shorter organization name without invisible characters.
                        </span>
                      )}
                    </div>
                  )}

                  {status.kind === "waiting" && (
                    <p role="status" aria-live="polite" className="landing-dialog-status">
                      <span className="landing-dialog-status-row">
                        <span className="landing-dialog-pulse" aria-hidden="true" />
                        Confirm on your device…
                      </span>
                      <span className="landing-dialog-hint">
                        Follow the prompt from your browser or device to finish setting up your
                        account.
                      </span>
                    </p>
                  )}

                  {status.kind === "error" && (
                    <p role="alert" className="landing-dialog-alert">
                      {status.message}
                    </p>
                  )}

                  <button type="submit" className="landing-dialog-submit" disabled={waiting}>
                    {status.kind === "error" ? "Try again" : "Create account"}
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </dialog>
  );
}
