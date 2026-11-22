import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { InkSheetPage } from "@/components/landing/InkStage";
import { LoginDialog, type View } from "@/components/landing/LoginDialog";
import {
  type ConsentErrorCode,
  clearPendingRequest,
  fetchOAuthRequest,
  loadPendingRequest,
  REQUEST_PARAM,
  savePendingRequest,
  submitConsent,
} from "@/lib/oauth";
import { CONSENT_ERROR_MESSAGES } from "@/lib/passkeyMessages";
import { fetchSession } from "@/lib/session";

/**
 * First-party OAuth sign-in, e.g. for Pages. authsu's authorize endpoint sends the browser
 * here as /oauth/login?request=<sealed>. There is deliberately no consent screen: Pages is a
 * trusted first-party client, so the person only needs a session. The page
 *
 *   1. checks for a session, and runs the passkey sign-in if there is none;
 *   2. POSTs /api/oauth/consent {request, approve: true} with no agent member;
 *   3. navigates the browser to the returned redirect (the callback with the code).
 *
 * Cancelling sends approve: false and navigates to the redirect, which carries access_denied.
 *
 * The sealed request lives in the URL and in sessionStorage, so it survives the sign-in step
 * and a trip through registration. It is valid for 10 minutes on the server.
 */

type State =
  /** Looking for a session. */
  | { kind: "checking" }
  /** No session: sign in (or register) first. `dialog` is whether the passkey dialog is up. */
  | { kind: "signin"; mode: View; dialog: boolean }
  /** The consent call (approve or refuse) is in flight. */
  | { kind: "working"; approve: boolean }
  /** The server answered; the browser is on its way to the redirect. */
  | { kind: "redirecting"; approve: boolean }
  /** The call failed in a way the user must be told about. */
  | { kind: "error"; code: ConsentErrorCode }
  /** Cancelled with no session, so there was no way to tell the app. */
  | { kind: "abandoned" }
  /** No sealed request was given at all. */
  | { kind: "missing" };

/** Errors after which trying again with the same request cannot work. */
const TERMINAL: ReadonlySet<ConsentErrorCode> = new Set([
  "agent_not_found",
  "agent_limit_reached",
  "consent_replayed",
  "invalid_request",
  "invalid_consent",
]);

const SIGN_IN: State = { kind: "signin", mode: "login", dialog: true };

/** Navigates the whole browser. A script cannot follow a cross-origin 302 itself. */
export const navigateTo = (url: string) => window.location.assign(url);

export function OAuthLogin() {
  const [params] = useSearchParams();
  const fromUrl = params.get(REQUEST_PARAM);
  // The URL wins; storage is only the fallback for a return that lost the query string.
  const [request] = useState(() => (fromUrl ? fromUrl : loadPendingRequest()));

  const [state, setState] = useState<State>(
    request === null ? { kind: "missing" } : { kind: "checking" },
  );
  const [appName, setAppName] = useState<string | null>(null);
  // Set the moment a consent call starts. While it is set no second call can be sent, so a
  // double click or a re-render never causes consent_replayed. It is cleared only when the
  // server did not consume the request (a 401, or a transient failure).
  const answeringRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Remember the request in case the URL is lost (a refresh after registering, say).
  useEffect(() => {
    if (request !== null) savePendingRequest(request);
  }, [request]);

  // Naming the app is a nicety: any failure leaves the generic wording.
  useEffect(() => {
    if (request === null) return;
    void fetchOAuthRequest(request).then((view) => {
      if (mountedRef.current && view) setAppName(view.clientName ?? view.clientHost);
    });
  }, [request]);

  // Only called once `request` is known: the "missing" state renders nothing that can call it.
  const answer = useCallback(
    async (approve: boolean) => {
      if (answeringRef.current) return;
      answeringRef.current = true;
      setState({ kind: "working", approve });
      const result = await submitConsent(request as string, approve);
      if (!mountedRef.current) return;

      if (result.ok) {
        // Spent, whichever way it was answered. answeringRef stays set: one answer only.
        clearPendingRequest();
        setState({ kind: "redirecting", approve });
        navigateTo(result.redirect);
        return;
      }

      if (result.code === "unauthenticated") {
        // The session ended mid-flow and nothing was consumed: sign in, then retry the same request.
        answeringRef.current = false;
        setState(SIGN_IN);
        return;
      }

      if (TERMINAL.has(result.code)) {
        // No retry can work, so leave answeringRef set and drop the request: nothing can loop.
        clearPendingRequest();
      } else {
        answeringRef.current = false;
      }
      setState({ kind: "error", code: result.code });
    },
    [request],
  );

  // On arrival: a session means go straight on; no session means sign in first.
  useEffect(() => {
    if (request === null) return;
    let cancelled = false;
    void fetchSession().then((session) => {
      if (cancelled) return;
      if (session) void answer(true);
      else setState(SIGN_IN);
    });
    return () => {
      cancelled = true;
    };
  }, [request, answer]);

  const approve = useCallback(() => void answer(true), [answer]);

  // Only offered while signing in: while a call is in flight Cancel is disabled, because a
  // second press is what causes consent_replayed.
  const cancel = async () => {
    // Refusing is a call that needs a session. If one exists (the 401 was a blip, or the person
    // signed in in another tab) tell the app no; otherwise there is nobody to tell.
    if (await fetchSession()) {
      void answer(false);
    } else if (mountedRef.current) {
      clearPendingRequest();
      setState({ kind: "abandoned" });
    }
  };

  const app = appName ?? "Pages";
  const signedOut = state.kind === "signin";

  return (
    <InkSheetPage>
      <div aria-live="polite" className="landing-dialog-form">
        <h1 className="landing-dialog-title">Signing you in to {app}</h1>

        {state.kind === "missing" && (
          <p role="alert" className="ink-sheet-alert">
            This sign-in link is missing its request. Go back to {app} and start signing in again.
          </p>
        )}

        {state.kind === "checking" && (
          <p role="status" className="landing-dialog-desc">
            Checking your session…
          </p>
        )}

        {signedOut && (
          <>
            <p role="status" className="landing-dialog-desc">
              Use your passkey to continue to {app}.
            </p>
            <div className="ink-sheet-actions">
              <button
                type="button"
                className="landing-dialog-submit"
                onClick={() => setState({ kind: "signin", mode: "login", dialog: true })}
              >
                Log in
              </button>
              <button
                type="button"
                className="landing-dialog-link"
                onClick={() => setState({ kind: "signin", mode: "register", dialog: true })}
              >
                New here? Register with an invitation
              </button>
              <button type="button" className="landing-dialog-link" onClick={() => void cancel()}>
                Cancel
              </button>
            </div>
          </>
        )}

        {(state.kind === "working" || state.kind === "redirecting") && (
          <p role="status" className="landing-dialog-status">
            {state.approve ? `Signing you in to ${app}…` : `Cancelling the sign-in to ${app}…`}
          </p>
        )}

        {state.kind === "abandoned" && (
          <p role="status" className="landing-dialog-desc">
            Sign-in cancelled. You can close this tab, or go back to {app}.
          </p>
        )}

        {state.kind === "error" && (
          <>
            <p role="alert" className="ink-sheet-alert">
              {CONSENT_ERROR_MESSAGES[state.code]}
            </p>
            {!TERMINAL.has(state.code) && (
              <button type="button" className="landing-dialog-submit" onClick={approve}>
                Try again
              </button>
            )}
          </>
        )}
      </div>

      <LoginDialog
        open={signedOut && state.dialog}
        mode={signedOut ? state.mode : "login"}
        onClose={() => setState({ kind: "signin", mode: "login", dialog: false })}
        onSignedIn={approve}
      />
    </InkSheetPage>
  );
}
