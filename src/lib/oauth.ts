import { apiUrl } from "./api";

/**
 * Client for the browser half of authsu's OAuth flow (see authsu docs/oauth_design.md).
 *
 * authsu's authorize endpoint is a browser navigation that answers 302 to the UI:
 * - For a trusted first-party login (e.g. Pages), it lands on `{UI_ORIGIN}/oauth/login?request=`,
 *   which approves without a consent screen and without naming an agent.
 * - For a third-party / MCP resource, it lands on `{UI_ORIGIN}/oauth/consent?request=`,
 *   where the user picks an existing agent or creates a new one.
 *
 * Like the other lib modules, nothing here throws and every dependency is injectable.
 */

/** The sealed request is opaque and valid for 10 minutes. It is never parsed here. */
export const REQUEST_PARAM = "request";

/** sessionStorage key for the sealed request that survives the registration detour. */
export const PENDING_REQUEST_KEY = "susu.oauth.pending";

/** Agent selection sent with a third-party approval on POST /api/oauth/consent. */
export type ConsentAgentChoice =
  | { id: string }
  | {
      new: {
        name: string;
        picture?: string;
        scopes: string[];
        appScopes: string[];
      };
    };

/** What the UI branches on after a consent call. */
export type ConsentErrorCode =
  /** 401: the session ended mid-flow. Sign in again and retry the same request. */
  | "unauthenticated"
  /** 409 agent_limit_reached: the user is at the active agent limit. */
  | "agent_limit_reached"
  /** 404 agent_not_found: the chosen agent no longer exists or was revoked. */
  | "agent_not_found"
  /** 409 consent_replayed: this request was already answered (a double submit). */
  | "consent_replayed"
  /** 400 invalid_oauth_request: the sealed request is malformed, tampered with, or expired. */
  | "invalid_request"
  /** 400 invalid_consent: the body did not fit the request. A bug on our side. */
  | "invalid_consent"
  /** 400 invalid_agent_name: the new agent name was rejected by authsu. */
  | "invalid_agent_name"
  /** 400 invalid_picture: the new agent picture descriptor was rejected by authsu. */
  | "invalid_picture"
  /** 404 picture_not_found: the referenced library photo does not exist or is not owned by the caller. */
  | "picture_not_found"
  /** 400 invalid_scope: one or more selected authsu scopes were rejected by authsu. */
  | "invalid_scope"
  /** 400 invalid_app_scopes: one or more selected app scopes were rejected by authsu. */
  | "invalid_app_scopes"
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
  if (status === 400 && code === "invalid_agent_name") return "invalid_agent_name";
  if (status === 400 && code === "invalid_picture") return "invalid_picture";
  if (status === 404 && code === "picture_not_found") return "picture_not_found";
  if (status === 400 && code === "invalid_scope") return "invalid_scope";
  if (status === 400 && code === "invalid_app_scopes") return "invalid_app_scopes";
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
 * POST /api/oauth/consent. `approve: false` refuses, and the returned redirect carries
 * `access_denied`. For a first-party login, omit `agent`; for a third-party consent approval,
 * pass the chosen existing agent or the new agent to create atomically with the grant.
 */
export async function submitConsent(
  request: string,
  approve: boolean,
  agent?: ConsentAgentChoice,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<ConsentResult> {
  const payload = agent === undefined ? { request, approve } : { request, approve, agent };
  let response: Response;
  try {
    response = await fetchFn(apiUrl("/api/oauth/consent"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "include",
      cache: "no-store",
      body: JSON.stringify(payload),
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

/** What GET /api/oauth/request says about a pending request. */
export type OAuthRequestView = {
  clientName: string | null;
  clientHost: string | null;
  clientId: string | null;
  redirectHost: string | null;
  resource: string | null;
  resourceName: string | null;
  scopes: string[];
  openid: boolean;
  expiresAt: number | null;
};

/**
 * GET /api/oauth/request?request=. Needs no credential. Returns the details of the pending
 * authorization request for the login and consent pages, or null on any failure.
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
    const body = (await response.json()) as Record<string, unknown> | null;
    const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
    const scopes = Array.isArray(body?.scopes)
      ? body.scopes.filter((s): s is string => typeof s === "string" && s !== "")
      : [];
    return {
      clientName: text(body?.clientName),
      clientHost: text(body?.clientHost),
      clientId: text(body?.clientId),
      redirectHost: text(body?.redirectHost),
      resource: text(body?.resource),
      resourceName: text(body?.resourceName),
      scopes,
      openid: body?.openid === true,
      expiresAt: typeof body?.expiresAt === "number" ? body.expiresAt : null,
    };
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
