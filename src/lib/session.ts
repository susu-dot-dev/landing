import { apiUrl } from "./api";

/**
 * Who the session cookie speaks for. The cookie is HttpOnly, so script asks authsu's OIDC
 * UserInfo endpoint: GET /oauth/userinfo answers 200 `{sub, oid, name?, email?, email_verified?}`
 * for any signed-in user, or 401 when signed out.
 */

export type SessionInfo = {
  userId: string;
  orgId: string;
  name: string | null;
  email: string | null;
  emailVerified: boolean | null;
  picture: string | null;
};

/** GET /oauth/userinfo. Returns null when signed out or on any failure. Never throws. */
export async function fetchSession(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<SessionInfo | null> {
  try {
    const response = await fetchFn(apiUrl("/oauth/userinfo"), {
      headers: { Accept: "application/json" },
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      sub?: unknown;
      oid?: unknown;
      name?: unknown;
      email?: unknown;
      email_verified?: unknown;
      picture?: unknown;
    } | null;
    if (typeof body?.sub !== "string" || body.sub === "") return null;
    return {
      userId: body.sub,
      orgId: typeof body.oid === "string" ? body.oid : "",
      name: typeof body.name === "string" && body.name !== "" ? body.name : null,
      email: typeof body.email === "string" && body.email !== "" ? body.email : null,
      emailVerified: typeof body.email_verified === "boolean" ? body.email_verified : null,
      picture: typeof body.picture === "string" && body.picture !== "" ? body.picture : null,
    };
  } catch {
    return null;
  }
}

/**
 * POST /api/logout. Revokes the current session and clears the HttpOnly cookie.
 * Returns true when the session is ended (204/2xx or already-ended 401). Never throws.
 */
export async function logout(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<boolean> {
  try {
    const response = await fetchFn(apiUrl("/api/logout"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "include",
      cache: "no-store",
    });
    return response.ok || response.status === 401;
  } catch {
    return false;
  }
}
