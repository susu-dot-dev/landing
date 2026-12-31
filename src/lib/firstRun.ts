import { apiUrl, extractApiErrorCode, isRecord } from "./api";
import { INVITE_CODE_PREFIX } from "./register";

/** Error codes returned by `POST /api/first-run` or produced by the client. */
export type FirstRunErrorCode =
  /** An account already exists and first-run setup is closed (409). */
  | "invitation_accepted"
  /** An invitation exists without a first-run invitation or account (409). */
  | "first_run_blocked"
  /** Database is empty and FIRST_RUN_SECRET is missing or malformed (500). */
  | "missing_secret"
  /** Any other server or database failure (5xx). */
  | "unavailable"
  /** Network failure while calling the endpoint. */
  | "network"
  /** Unexpected status code or unreadable response body. */
  | "unknown";

export type FirstRunResult =
  | { ok: true; status: "invitation_pending"; created: boolean }
  | { ok: false; code: FirstRunErrorCode };

export type FirstRunDeps = {
  fetchFn?: typeof fetch;
};

/** Maps a non-2xx response from `POST /api/first-run` to a UI error code. */
export function classifyFirstRunError(status: number, code?: string): FirstRunErrorCode {
  if (status === 409 && code === "invitation_accepted") return "invitation_accepted";
  if (status === 409 && code === "first_run_blocked") return "first_run_blocked";
  if (status === 500 && code === "missing_secret") return "missing_secret";
  if (status >= 500) return "unavailable";
  return "unknown";
}

function isPendingBody(body: unknown): body is { status: "invitation_pending" } {
  return isRecord(body) && body.status === "invitation_pending";
}

/**
 * Calls `POST /api/first-run` to promote `FIRST_RUN_SECRET` into a single-use
 * admin invitation on an empty database, or check the current bootstrap state.
 * Never throws; every failure is returned as a `FirstRunErrorCode`.
 */
export async function triggerFirstRun(deps: FirstRunDeps = {}): Promise<FirstRunResult> {
  const fetchFn = deps.fetchFn ?? ((...args) => fetch(...args));

  let response: Response;
  try {
    response = await fetchFn(apiUrl("/api/first-run"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "include",
      cache: "no-store",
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

  if (!response.ok) {
    return {
      ok: false,
      code: classifyFirstRunError(response.status, extractApiErrorCode(body)),
    };
  }

  if (!isPendingBody(body)) {
    return { ok: false, code: "unknown" };
  }

  return { ok: true, status: "invitation_pending", created: response.status === 201 };
}

/**
 * Generates a browser-side `FIRST_RUN_SECRET` in authsu's invitation token shape
 * (`susu_inv_` followed by 43 unpadded base64url characters from 32 random bytes).
 */
export function generateFirstRunSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const base64url = btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  return `${INVITE_CODE_PREFIX}${base64url}`;
}
