import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { InkSheetPage } from "@/components/landing/InkStage";
import {
  type FirstRunErrorCode,
  type FirstRunResult,
  generateFirstRunSecret,
  triggerFirstRun,
} from "@/lib/firstRun";
import {
  INVITE_CODE_PREFIX,
  isValidCode,
  normalizeCode,
  REGISTER_HASH_PARAM,
} from "@/lib/register";

type FirstRunViewState =
  | { kind: "checking" }
  | { kind: "invitation_pending"; created: boolean }
  | { kind: "error"; code: FirstRunErrorCode };

function errorMessage(code: FirstRunErrorCode): string {
  switch (code) {
    case "invitation_accepted":
      return "An account already exists, so first-run setup is closed.";
    case "first_run_blocked":
      return "An invitation already exists without a first-run invitation or account. Wipe the database and redeploy to start over.";
    case "missing_secret":
      return "The database is empty, and FIRST_RUN_SECRET is missing or invalid. Set it on the authsu Worker and redeploy.";
    case "unavailable":
      return "First-run setup is temporarily unavailable. Try again in a moment.";
    case "network":
      return "Couldn't reach the server. Check your connection and try again.";
    case "unknown":
      return "Something unexpected happened while checking first-run setup.";
  }
}

export function FirstRun() {
  const navigate = useNavigate();
  const [state, setState] = useState<FirstRunViewState>({ kind: "checking" });
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [generatedSecret, setGeneratedSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const requestIdRef = useRef(0);

  const runCheck = useCallback(async () => {
    const id = ++requestIdRef.current;
    setState({ kind: "checking" });
    const result: FirstRunResult = await triggerFirstRun();
    if (requestIdRef.current !== id) return;
    if (result.ok) {
      setState({ kind: "invitation_pending", created: result.created });
    } else {
      setState({ kind: "error", code: result.code });
    }
  }, []);

  useEffect(() => {
    void runCheck();
    return () => {
      requestIdRef.current++;
    };
  }, [runCheck]);

  const handleSubmitCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = normalizeCode(code);
    if (!isValidCode(normalized)) {
      setCodeError(
        `Enter a valid secret starting with ${INVITE_CODE_PREFIX} (letters, digits, "_" and "-").`,
      );
      return;
    }
    setCodeError(null);
    void navigate(`/#${REGISTER_HASH_PARAM}=${encodeURIComponent(normalized)}`);
  };

  const handleGenerate = () => {
    const secret = generateFirstRunSecret();
    setGeneratedSecret(secret);
    setCode(secret);
    setCopied(false);
  };

  const handleCopy = async (secret: string) => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const title =
    state.kind === "error" && state.code === "invitation_accepted"
      ? "Setup complete"
      : "First-run setup";

  const description =
    state.kind === "invitation_pending"
      ? state.created
        ? "Your first-run administrator invitation is now active. Enter FIRST_RUN_SECRET to register your account."
        : "Your first-run administrator invitation is ready. Enter FIRST_RUN_SECRET to register your account."
      : undefined;

  return (
    <InkSheetPage title={title} description={description} soot="blazer">
      {state.kind === "checking" && (
        <div className="landing-dialog-status" role="status" aria-live="polite">
          <div className="landing-dialog-status-row">
            <span className="landing-dialog-pulse" aria-hidden="true" />
            <span>Checking setup status…</span>
          </div>
        </div>
      )}

      {state.kind === "invitation_pending" && (
        <form className="landing-dialog-form" onSubmit={handleSubmitCode} noValidate>
          <label className="landing-field">
            <span className="landing-field-label">First-run secret</span>
            <input
              type="password"
              name="first-run-secret"
              className="landing-field-input landing-field-input-code"
              placeholder={`${INVITE_CODE_PREFIX}…`}
              autoComplete="off"
              spellCheck={false}
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                if (codeError) setCodeError(null);
              }}
              aria-invalid={codeError !== null}
            />
          </label>
          {codeError && (
            <p role="alert" className="landing-dialog-alert">
              {codeError}
            </p>
          )}
          <button type="submit" className="landing-dialog-submit">
            Continue to registration
          </button>
          <Link to="/" className="landing-dialog-link ink-sheet-home-link">
            Back to susu.dev
          </Link>
        </form>
      )}

      {state.kind === "error" && state.code === "invitation_accepted" && (
        <div className="landing-dialog-form">
          <p className="landing-dialog-notice" role="status">
            {errorMessage(state.code)}
          </p>
          <Link to="/" className="landing-dialog-link ink-sheet-home-link">
            Back to susu.dev
          </Link>
        </div>
      )}

      {state.kind === "error" && state.code === "first_run_blocked" && (
        <div className="landing-dialog-form">
          <p role="alert" className="landing-dialog-alert">
            {errorMessage(state.code)}
          </p>
          <Link to="/" className="landing-dialog-link ink-sheet-home-link">
            Back to susu.dev
          </Link>
        </div>
      )}

      {state.kind === "error" && state.code === "missing_secret" && (
        <div className="landing-dialog-form">
          <p role="alert" className="landing-dialog-alert">
            {errorMessage(state.code)}
          </p>
          <button type="button" className="landing-dialog-submit" onClick={handleGenerate}>
            Generate secret
          </button>
          {generatedSecret && (
            <div className="landing-dialog-form">
              <label className="landing-field">
                <span className="landing-field-label">Generated FIRST_RUN_SECRET</span>
                <input
                  type="text"
                  readOnly
                  className="landing-field-input landing-field-input-code"
                  value={generatedSecret}
                  onFocus={(event) => event.currentTarget.select()}
                />
              </label>
              <p className="landing-dialog-hint">
                Store this value with <code>wrangler secret put FIRST_RUN_SECRET</code>, then check
                again. Keep it saved — you will need it to register.
              </p>
              <button
                type="button"
                className="landing-dialog-link"
                onClick={() => void handleCopy(generatedSecret)}
              >
                {copied ? "Copied" : "Copy secret"}
              </button>
            </div>
          )}
          <button type="button" className="landing-dialog-link" onClick={() => void runCheck()}>
            Check again
          </button>
          <Link to="/" className="landing-dialog-link ink-sheet-home-link">
            Back to susu.dev
          </Link>
        </div>
      )}

      {state.kind === "error" &&
        state.code !== "invitation_accepted" &&
        state.code !== "first_run_blocked" &&
        state.code !== "missing_secret" && (
          <div className="landing-dialog-form">
            <p role="alert" className="landing-dialog-alert">
              {errorMessage(state.code)}
            </p>
            <button type="button" className="landing-dialog-submit" onClick={() => void runCheck()}>
              Try again
            </button>
            <Link to="/" className="landing-dialog-link ink-sheet-home-link">
              Back to susu.dev
            </Link>
          </div>
        )}
    </InkSheetPage>
  );
}
