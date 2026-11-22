import type { LoginErrorCode } from "@/lib/login";
import type { ConsentErrorCode } from "@/lib/oauth";
import type { RegisterErrorCode } from "@/lib/register";

const REJECTED =
  "Your passkey was rejected. Please try again, or try a different passkey provider, such as your device's built-in one or a different password manager.";

/** What a login failure means to the user. */
export const LOGIN_ERROR_MESSAGES: Record<LoginErrorCode, string> = {
  invalid_login: `We couldn't match that passkey to an account. Try again, or pick a different passkey if you have more than one. If you haven't registered yet, you'll need an invitation.`,
  unavailable: "Login isn't available right now. Try again in a moment.",
  unsupported:
    "This browser can't use passkeys. Try a current browser on a device with a screen lock.",
  cancelled: "The passkey prompt was dismissed. Try again when you're ready.",
  authenticator_failed: "Your device couldn't use that passkey. Please try again.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong. Please try again.",
};

/** What a registration failure means to the user. */
export const REGISTER_ERROR_MESSAGES: Record<RegisterErrorCode, string> = {
  invitation_rejected:
    "That invitation code isn't valid. It may be wrong, already used, expired, or revoked.",
  invalid_invitation: "That invitation code isn't in the right format. Check it and try again.",
  invalid_name: "That name can't be used. Use a plain name without special characters.",
  invalid_email:
    "That email address can't be used. Use a plain address like name@example.com, in ASCII, without an ampersand.",
  invalid_challenge: "The sign-up attempt expired. Please try again.",
  invalid_credential: REJECTED,
  conflict: "This invitation was just used. If that wasn't you, ask for a new one.",
  unavailable: "The server can't take sign-ups right now. Try again in a moment.",
  unsupported:
    "This browser can't create passkeys. Try a current browser on a device with a screen lock.",
  cancelled: "The passkey prompt was dismissed. Try again when you're ready.",
  already_registered: "A passkey for this account already exists on this device.",
  authenticator_failed: "Your device couldn't create a passkey. Please try again.",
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
  agent_limit_reached:
    "You've reached the limit of 25 agents, so there's no room to set up your Pages sign-in. Revoke an agent you no longer use, then try again.",
  agent_not_found:
    "Your Pages agent was revoked, and that currently locks you out of Pages. Signing in again won't fix this, so please don't retry. Contact support for help getting access restored.",
  consent_replayed: "This sign-in was already used. Go back to Pages and start signing in again.",
  invalid_request:
    "This sign-in link is invalid or has expired (they last 10 minutes). Go back to Pages and start again.",
  invalid_consent: "We couldn't complete this sign-in. Go back to Pages and start again.",
  unavailable: "Sign-in isn't available right now. Try again in a moment.",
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
