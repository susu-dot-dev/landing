/**
 * Client for the local `susu approve` CLI loopback server (`http://127.0.0.1:<port>`).
 *
 * Protocol summary:
 *   - POST /key    { token, publicKey } -> { holds: boolean }
 *   - POST /result { token, status }    -> { ok: true }
 *
 * Every function returns a typed result and never throws. The token is kept in memory only
 * and is never logged or persisted.
 */

export type CliLoopback = {
  port: number;
  token: string;
};

export type ParsedCliLoopback = {
  loopback: CliLoopback | null;
  hasCliParams: boolean;
  cleanSearch: string;
};

export type CliKeyCheckResult = { ok: true; holds: boolean } | { ok: false; kind: "unreachable" };

export type CliApprovalStatus = "approved" | "rejected" | "failed";

export type CliReportResult = { ok: true } | { ok: false };

const PORT_PATTERN = /^[1-9]\d{0,4}$/;
const TOKEN_PATTERN = /^[0-9a-f]{32}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parses `port` and `token` query parameters from an approval entry URL and returns the
 * query string with both parameters removed so the caller can strip them via
 * `history.replaceState`.
 */
export function parseCliLoopback(search: string): ParsedCliLoopback {
  const params = new URLSearchParams(search);
  const rawPort = params.get("port");
  const rawToken = params.get("token");
  const hasCliParams = params.has("port") || params.has("token");

  params.delete("port");
  params.delete("token");
  const rest = params.toString();
  const cleanSearch = rest === "" ? "" : `?${rest}`;

  if (rawPort === null || rawToken === null) {
    return { loopback: null, hasCliParams, cleanSearch };
  }

  if (!PORT_PATTERN.test(rawPort) || !TOKEN_PATTERN.test(rawToken)) {
    return { loopback: null, hasCliParams, cleanSearch };
  }

  const port = Number(rawPort);
  if (port < 1 || port > 65535) {
    return { loopback: null, hasCliParams, cleanSearch };
  }

  return {
    loopback: { port, token: rawToken },
    hasCliParams,
    cleanSearch,
  };
}

function loopbackUrl(port: number, path: "/key" | "/result"): string {
  // Always use literal IPv4 127.0.0.1; localhost may resolve to ::1.
  return `http://127.0.0.1:${port}${path}`;
}

async function postLoopbackJson(
  fetchFn: typeof fetch,
  port: number,
  path: "/key" | "/result",
  body: Record<string, string>,
): Promise<unknown | null> {
  let response: Response;
  try {
    response = await fetchFn(loopbackUrl(port, path), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify(body),
    });
  } catch {
    return null;
  }

  if (!response.ok) return null;

  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * POST http://127.0.0.1:<port>/key — asks the local CLI whether this machine holds the
 * non-expired private half for the server-stored `publicKey`. Read-only and safe to retry.
 */
export async function checkCliSealingKey(
  loopback: CliLoopback,
  publicKey: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<CliKeyCheckResult> {
  const body = await postLoopbackJson(fetchFn, loopback.port, "/key", {
    token: loopback.token,
    publicKey,
  });
  if (!isRecord(body) || typeof body.holds !== "boolean") {
    return { ok: false, kind: "unreachable" };
  }
  return { ok: true, holds: body.holds };
}

/**
 * POST http://127.0.0.1:<port>/result — reports the terminal approval decision to the CLI.
 * The CLI exits immediately after replying 200; callers must not retry after a 200.
 */
export async function reportCliApprovalResult(
  loopback: CliLoopback,
  status: CliApprovalStatus,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<CliReportResult> {
  const body = await postLoopbackJson(fetchFn, loopback.port, "/result", {
    token: loopback.token,
    status,
  });
  if (!isRecord(body) || body.ok !== true) {
    return { ok: false };
  }
  return { ok: true };
}
