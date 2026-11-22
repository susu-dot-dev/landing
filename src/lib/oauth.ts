import { apiUrl } from "./api";

/**
 * Client for the browser half of authsu's OAuth flow (see authsu docs/oauth_design.md).
 *
 * authsu's authorize endpoint is a browser navigation that answers 302 to the UI. For a
 * trusted first-party client such as Pages it lands on {UI_ORIGIN}/oauth/login?request=<sealed>.
 * That page needs a session and nothing else: it approves without a consent screen and
 * without naming an agent, and the server answers `{redirect}`, which the page navigates to.
 *
 * Like the other lib modules, nothing here throws and every dependency is injectable.
 */

/** The sealed request is opaque and valid for 10 minutes. It is never parsed here. */
export const REQUEST_PARAM = "request";

/** sessionStorage key for the sealed request that survives the registration detour. */
export const PENDING_REQUEST_KEY = "susu.oauth.pending";

/** What the UI branches on after a consent call. */
export type ConsentErrorCode =
  /** 401: the session ended mid-flow. Sign in again and retry the same request. */
  | "unauthenticated"
  /** 409 agent_limit_reached: no Pages agent yet, and the user is at the agent limit. */
  | "agent_limit_reached"
  /** 404 agent_not_found: the user revoked the agent this login is tied to. */
  | "agent_not_found"
  /** 409 consent_replayed: this request was already answered (a double submit). */
  | "consent_replayed"
  /** 400 invalid_oauth_request: the sealed request is malformed, tampered with, or expired. */
  | "invalid_request"
  /** 400 invalid_consent: the body did not fit the request. A bug on our side. */
  | "invalid_consent"
  /** 5xx: retry later. */
  | "unavailable"
  /** Network failure or an unreadable response. */
  | "network"
  | "unknown";

export type ConsentResult = { ok: true; redirect: string } | { ok: false; code: ConsentErrorCode };

/** Maps an authsu error response (status + stable code) to what the UI branches on. */
export function classifyConsentError(status: number, code: string | undefined): ConsentErrorCode {
  if (status === 401) return "unauthenticated";
  if (status >= 500) return "unavailable";
  if (status === 409 && code === "agent_limit_reached") return "agent_limit_reached";
  if (status === 409 && code === "consent_replayed") return "consent_replayed";
  if (status === 404 && code === "agent_not_found") return "agent_not_found";
  if (status === 400 && code === "invalid_oauth_request") return "invalid_request";
  if (status === 400 && code === "invalid_consent") return "invalid_consent";
  return "unknown";
}

/**
 * Whether the server's `redirect` is something the browser should be sent to. It is the
 * client's callback, so any http(s) URL is expected; a `javascript:` or `data:` URL is not.
 */
export function isNavigable(redirect: unknown): redirect is string {
  if (typeof redirect !== "string") return false;
  try {
    const { protocol } = new URL(redirect);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * POST /api/oauth/consent for a first-party login. `approve: false` refuses, and the returned
 * redirect then carries `access_denied`. No `agent` member is ever sent: for a first-party
 * login the server refuses one with 400 invalid_consent.
 */
export async function submitConsent(
  request: string,
  approve: boolean,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<ConsentResult> {
  let response: Response;
  try {
    response = await fetchFn(apiUrl("/api/oauth/consent"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "include",
      cache: "no-store",
      body: JSON.stringify({ request, approve }),
    });
  } catch {
    return { ok: false, code: "network" };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }

  if (response.ok) {
    const redirect = (body as { redirect?: unknown } | null | undefined)?.redirect;
    return isNavigable(redirect) ? { ok: true, redirect } : { ok: false, code: "unknown" };
  }
  const error = (body as { error?: { code?: unknown } } | null | undefined)?.error;
  const code = typeof error?.code === "string" ? error.code : undefined;
  return { ok: false, code: classifyConsentError(response.status, code) };
}

/** What GET /api/oauth/request says about a pending request. Both fields are optional copy. */
export type OAuthRequestView = { clientName: string | null; clientHost: string | null };

/**
 * GET /api/oauth/request?request=. Needs no credential. Used only to name the app in the
 * "Signing you in to ..." line, so any failure is simply null: the page works without it.
 */
export async function fetchOAuthRequest(
  request: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<OAuthRequestView | null> {
  try {
    const response = await fetchFn(
      apiUrl(`/api/oauth/request?${REQUEST_PARAM}=${encodeURIComponent(request)}`),
      {
        headers: { Accept: "application/json" },
        credentials: "include",
        cache: "no-store",
      },
    );
    if (!response.ok) return null;
    const body = (await response.json()) as { clientName?: unknown; clientHost?: unknown } | null;
    const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
    return { clientName: text(body?.clientName), clientHost: text(body?.clientHost) };
  } catch {
    return null;
  }
}

/** The part of Storage the pending-request helpers use; injectable for tests. */
export type PendingStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const defaultStore = (): PendingStore | undefined => {
  try {
    return globalThis.sessionStorage;
  } catch {
    // Storage can throw on access (blocked cookies). The URL still carries the request.
    return undefined;
  }
};

/** Remembers the sealed request across a detour. Best effort: storage may be unavailable. */
export function savePendingRequest(
  request: string,
  store: PendingStore | undefined = defaultStore(),
) {
  try {
    store?.setItem(PENDING_REQUEST_KEY, request);
  } catch {
    // Quota or a blocked store: the URL is the primary carrier anyway.
  }
}

/** The remembered sealed request, or null. */
export function loadPendingRequest(
  store: PendingStore | undefined = defaultStore(),
): string | null {
  try {
    return store?.getItem(PENDING_REQUEST_KEY) ?? null;
  } catch {
    return null;
  }
}

/** Forgets the remembered request once it has been answered. */
export function clearPendingRequest(store: PendingStore | undefined = defaultStore()) {
  try {
    store?.removeItem(PENDING_REQUEST_KEY);
  } catch {
    // Nothing to do.
  }
}
