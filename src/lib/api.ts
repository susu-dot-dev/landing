/**
 * Origin of the authsu API, injected at build time (see `source.define` in rsbuild.config.ts).
 * Empty in dev and tests, so calls stay same-origin and go through the dev proxy. In a production
 * build it is https://auth.susu.dev: the UI host (susu.dev) is a static-assets Worker with no
 * handler for /api, so a relative path there answers 405. Override with PUBLIC_API_BASE_URL.
 */
declare const __API_BASE_URL__: string;

const base = __API_BASE_URL__.replace(/\/+$/, "");

/** Resolves an API path such as "/oauth/userinfo" or "/api/key" against the configured API origin. */
export const apiUrl = (path: string): string => `${base}${path}`;

/** Type guard for non-null plain/record objects. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Extracts `body.error.code` (preferred) or top-level `body.code` from a JSON error payload. */
export function extractApiErrorCode(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;
  const nested = isRecord(body.error) ? body.error.code : undefined;
  if (typeof nested === "string") return nested;
  return typeof body.code === "string" ? body.code : undefined;
}

export type ApiRequestResult<T, E extends string> = { ok: true; data: T } | { ok: false; code: E };

/** Executes an authenticated JSON-response request against `authsu`, never throwing. */
export async function requestApiJson<T, E extends string>(
  fetchFn: typeof fetch,
  path: string,
  init: { method: string; headers: Record<string, string>; body?: BodyInit },
  parse: (body: unknown) => T | null,
  classifyError: (status: number, code?: string) => E,
  networkError: E,
  invalidBodyError: E,
): Promise<ApiRequestResult<T, E>> {
  let response: Response;
  try {
    response = await fetchFn(apiUrl(path), {
      method: init.method,
      headers: init.headers,
      credentials: "include",
      cache: "no-store",
      body: init.body,
    });
  } catch {
    return { ok: false, code: networkError };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }

  if (!response.ok) {
    return { ok: false, code: classifyError(response.status, extractApiErrorCode(body)) };
  }

  const parsed = parse(body);
  if (!parsed) return { ok: false, code: invalidBodyError };
  return { ok: true, data: parsed };
}
