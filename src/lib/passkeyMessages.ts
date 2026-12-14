import type { ApprovalErrorCode } from "@/lib/approvals";
import type { LoginErrorCode } from "@/lib/login";
import type { ConsentErrorCode } from "@/lib/oauth";
import type { RegisterErrorCode } from "@/lib/register";

const REJECTED =
  "We couldn't verify your sign-in method. Please try again, or try another option from your device or password manager.";

/** What a login failure means to the user. */
export const LOGIN_ERROR_MESSAGES: Record<LoginErrorCode, string> = {
  invalid_login:
    "We couldn't find a matching account. Try again, or choose a different saved sign-in if you have more than one. New here? You'll need an invitation to join.",
  unavailable: "Sign-in isn't available right now. Please try again in a moment.",
  unsupported:
    "This browser doesn't support passwordless sign-in. Try an up-to-date browser on a device with a screen lock.",
  cancelled: "Sign-in was cancelled. Try again whenever you're ready.",
  authenticator_failed: "Your device couldn't complete sign-in. Please try again.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong. Please try again.",
};

/** What a registration failure means to the user. */
export const REGISTER_ERROR_MESSAGES: Record<RegisterErrorCode, string> = {
  invitation_rejected:
    "We couldn't use that invitation code. It may be mistyped, expired, or already used.",
  invalid_invitation:
    "That doesn't look like a valid invitation code. Check for typos and try again.",
  invalid_name: "That name couldn't be used. Try a plain name without special characters.",
  invalid_email: "That email address couldn't be used. Double-check it and try again.",
  invalid_org_name:
    "That organization name couldn't be used. Try a shorter name without special characters.",
  invalid_challenge: "That took a little too long and timed out. Please try again.",
  invalid_credential: REJECTED,
  conflict: "This invitation was just used. If that wasn't you, ask for a new one.",
  unavailable: "Sign-ups aren't available right now. Please try again in a moment.",
  unsupported:
    "This browser doesn't support passwordless sign-in. Try an up-to-date browser on a device with a screen lock.",
  cancelled: "Sign-up was cancelled. Try again whenever you're ready.",
  already_registered: "This device already has an account set up for susu.dev.",
  authenticator_failed: "Your device couldn't finish setting up your account. Please try again.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong. Please try again.",
};

/**
 * What a failed first-party sign-in approval means to the user. `unauthenticated` is handled
 * by going back to sign-in, and `consent_replayed` by the control being disabled, so neither
 * normally shows; they have copy anyway so the map stays exhaustive.
 */
export const CONSENT_ERROR_MESSAGES: Record<ConsentErrorCode, string> = {
  unauthenticated: "Your session ended. Sign in again to continue.",
  agent_limit_reached: "We couldn't complete this sign-in. Go back to the studio and start again.",
  agent_not_found: "We couldn't complete this sign-in. Go back to the studio and start again.",
  consent_replayed:
    "This sign-in was already used. Go back to the studio and start signing in again.",
  invalid_request:
    "This sign-in link is invalid or has expired (they last 10 minutes). Go back to the studio and start again.",
  invalid_consent: "We couldn't complete this sign-in. Go back to the studio and start again.",
  invalid_agent_name: "Please enter a shorter, plain agent name without invisible characters.",
  invalid_picture:
    "The selected picture isn't valid. Pick another illustration, initials, or photo and try again.",
  picture_not_found:
    "That photo is no longer in your library. Pick another photo or upload a new one.",
  invalid_scope: "One or more selected agent permissions aren't valid.",
  invalid_app_scopes: "One or more selected page permissions aren't valid.",
  unavailable: "Sign-in isn't available right now. Try again in a moment.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong. Please try again.",
};

/** What a failed third-party / MCP consent approval means to the user. */
export const AGENT_CONSENT_ERROR_MESSAGES: Record<ConsentErrorCode, string> = {
  unauthenticated: "Your session ended. Sign in again to continue.",
  agent_limit_reached:
    "You've reached the limit of 25 active agents. Pick an existing agent or delete an unused one first.",
  agent_not_found: "That agent is no longer available. Choose another agent or create a new one.",
  consent_replayed:
    "This authorization request was already used. Go back to the app and start again.",
  invalid_request:
    "This authorization link is invalid or has expired (they last 10 minutes). Go back to the app and start again.",
  invalid_consent: "We couldn't complete this authorization. Go back to the app and start again.",
  invalid_agent_name: "Please enter a shorter, plain agent name without invisible characters.",
  invalid_picture:
    "The selected picture isn't valid. Pick another illustration, initials, or photo and try again.",
  picture_not_found:
    "That photo is no longer in your library. Pick another photo or upload a new one.",
  invalid_scope: "One or more selected agent permissions aren't valid.",
  invalid_app_scopes: "One or more selected page permissions aren't valid.",
  unavailable: "Authorization isn't available right now. Try again in a moment.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong. Please try again.",
};

/**
 * Text for the codes authsu sends to /oauth/error (internal/oauth/shared.go). The code comes
 * from the URL, so anything not listed here gets the generic text and is never echoed.
 */
export const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  invalid_client:
    "The app that sent you here couldn't be identified, so the sign-in was stopped before anything was shared.",
  invalid_redirect_uri:
    "The app sent a return address it isn't registered for, so the sign-in was stopped before anything was shared.",
  invalid_request: "The sign-in request is missing something or isn't valid.",
  invalid_scope: "The app asked for access that isn't available.",
  invalid_target: "The app asked to sign in to something that isn't available.",
  unsupported_response_type: "The app asked for a kind of sign-in that isn't supported.",
  temporarily_unavailable:
    "The app's details couldn't be fetched right now. Go back to the app and try again in a moment.",
  server_error: "Something went wrong on our side. Go back to the app and try again.",
};

export const GENERIC_OAUTH_ERROR =
  "The sign-in couldn't be completed. Go back to the app and try again.";

/** What a failed privileged-operation approval means to the user. */
export const APPROVAL_ERROR_MESSAGES: Record<ApprovalErrorCode, string> = {
  unauthenticated: "Your session ended. Sign in again to review this approval.",
  forbidden:
    "You don't have permission to review this approval. Sign in with the account that owns it.",
  approval_not_found:
    "This approval couldn't be found. It may have expired, already been decided, or belong to another account.",
  approval_decided: "This approval has already been decided and can no longer be changed.",
  invalid_approval_proof:
    "Your passkey couldn't verify this approval. Try again with a passkey registered to this account.",
  invalid_id: "This approval link isn't valid. Check the URL and try again.",
  unsupported:
    "This browser doesn't support passkey verification. Open this link in an up-to-date browser on a device with a screen lock.",
  cancelled: "Passkey verification was cancelled. Try again whenever you're ready.",
  authenticator_failed: "Your device couldn't complete passkey verification. Please try again.",
  unavailable: "Approvals aren't available right now. Please try again in a moment.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong while loading or deciding this approval. Please try again.",
};

/**
 * Resolves a human-readable error message for a gated Profile action, falling back to
 * `APPROVAL_ERROR_MESSAGES` when the failure came from the inline passkey approval step.
 */
export function profileActionErrorMessage<E extends string>(
  code: Exclude<E, "approval_needed"> | ApprovalErrorCode,
  domainMessages: Record<E, string>,
): string {
  if (code in domainMessages) {
    return domainMessages[code as E];
  }
  return APPROVAL_ERROR_MESSAGES[code as ApprovalErrorCode];
}
