import { apiUrl } from "./api";
import { extractApprovalNeededId } from "./approvals";
import { generateSealingKey } from "./seal";

/**
 * Client for authsu's user API key endpoints (`/api/key`).
 *
 * Uses the HttpOnly `__Host-session` cookie (`credentials: "include"`). Like the other
 * lib modules, nothing here throws and `fetchFn` is injectable for tests.
 */

export type ApiKeyStatus = "active" | "revoked" | "expired";

export interface ApiKey {
  id: string;
  name: string;
  scopes: string[];
  status: ApiKeyStatus;
  expiresAt: number; // Unix seconds
  revokedAt?: number;
  createdAt: number; // Unix seconds
}

export interface CreatedApiKey extends ApiKey {
  token: string;
}

export const DEFAULT_KEY_LIFETIME_DAYS = 90;
export const MAX_KEY_LIFETIME_DAYS = 365;
export const DEFAULT_KEY_SCOPE = "default:user";
export const DEFAULT_ADMIN_KEY_SCOPE = "default:admin";

export interface UserKeyScope {
  id: string;
  label: string;
  description: string;
}

export const USER_KEY_SCOPES: readonly UserKeyScope[] = [
  {
    id: "key:read",
    label: "Read API keys",
    description: "List API keys and inspect their metadata.",
  },
  {
    id: "key:create",
    label: "Create API keys",
    description: "Issue new API keys for your account.",
  },
  {
    id: "key:update",
    label: "Update API keys",
    description: "Rename existing API keys.",
  },
  {
    id: "key:revoke",
    label: "Delete API keys",
    description: "Permanently disable active API keys.",
  },
  {
    id: "agent:read",
    label: "Read agents",
    description: "View connected apps and agents.",
  },
  {
    id: "agent:create",
    label: "Create agents",
    description: "Register new agents on your account.",
  },
  {
    id: "agent:update",
    label: "Update agents",
    description: "Edit agent details and settings.",
  },
  {
    id: "agent:revoke",
    label: "Delete agents",
    description: "Disable and disconnect existing agents.",
  },
  {
    id: "grant:read",
    label: "Read grants",
    description: "Inspect active OAuth and access grants.",
  },
  {
    id: "grant:revoke",
    label: "Delete grants",
    description: "Withdraw previously approved access grants.",
  },
  {
    id: "org:read",
    label: "Read organizations",
    description: "View organization details and configuration.",
  },
  {
    id: "sandbox:create",
    label: "Create sandboxes",
    description: "Provision new sandboxes.",
  },
  {
    id: "org:update",
    label: "Update organizations",
    description: "Modify organization settings.",
  },
  {
    id: "sandbox:revoke",
    label: "Delete sandboxes",
    description: "Delete existing sandboxes.",
  },
  {
    id: "directory:read",
    label: "Look up people",
    description: "Look up active people in your organization.",
  },
  {
    id: "member:read",
    label: "Read members",
    description: "View members in an organization.",
  },
  {
    id: "member:update",
    label: "Update members",
    description: "Update organization member roles or details.",
  },
  {
    id: "profile:read",
    label: "Read profile",
    description: "Read your profile name, email, and picture.",
  },
  {
    id: "profile:update",
    label: "Update profile",
    description: "Change your profile name and picture.",
  },
];

export const ADMIN_KEY_SCOPES: readonly UserKeyScope[] = [
  {
    id: "invitation:read",
    label: "Read invitations",
    description: "List and inspect user invitations.",
  },
  {
    id: "invitation:create",
    label: "Create invitations",
    description: "Issue new user invitations.",
  },
  {
    id: "invitation:update",
    label: "Update invitations",
    description: "Modify existing invitations.",
  },
  {
    id: "invitation:revoke",
    label: "Delete invitations",
    description: "Delete pending invitations.",
  },
  {
    id: "user:read",
    label: "Read users",
    description: "Inspect user accounts and profiles.",
  },
  {
    id: "user:revoke",
    label: "Delete users",
    description: "Disable or delete user accounts.",
  },
];

export type KeyScopePresetId = "standard" | "read_only" | "admin";

export interface KeyScopePreset {
  id: KeyScopePresetId;
  label: string;
  description: string;
  scopes: readonly string[];
}

export const DEFAULT_KEY_SCOPE_PRESET: KeyScopePresetId = "standard";

export const KEY_SCOPE_PRESETS: readonly KeyScopePreset[] = [
  {
    id: "standard",
    label: "Standard",
    description: "Default user access for everyday CLI tools and scripts.",
    scopes: [DEFAULT_KEY_SCOPE],
  },
  {
    id: "read_only",
    label: "Read-only",
    description: "Inspect keys, agents, grants, organizations, and members without making changes.",
    scopes: USER_KEY_SCOPES.filter((scope) => scope.id.endsWith(":read")).map((scope) => scope.id),
  },
  {
    id: "admin",
    label: "Admin",
    description:
      "Default admin access across user and administration scopes (requires administrator role).",
    scopes: [DEFAULT_ADMIN_KEY_SCOPE],
  },
];

const KEY_SCOPE_LABELS: ReadonlyMap<string, string> = new Map([
  [DEFAULT_KEY_SCOPE, "Standard user access"],
  [DEFAULT_ADMIN_KEY_SCOPE, "Standard admin access"],
  ...[...USER_KEY_SCOPES, ...ADMIN_KEY_SCOPES].map((scope): [string, string] => [
    scope.id,
    scope.label,
  ]),
]);

/** Human-readable label for an API key scope ID. */
export function keyScopeLabel(scopeId: string): string {
  return KEY_SCOPE_LABELS.get(scopeId) ?? scopeId;
}

export type KeyErrorCode =
  | "unauthenticated"
  | "approval_needed"
  | "key_not_found"
  | "key_limit_reached"
  | "key_inactive"
  | "key_issue_failed"
  | "invalid_key_name"
  | "invalid_key_lifetime"
  | "invalid_scope"
  | "public_key_required"
  | "invalid_public_key"
  | "unavailable"
  | "network"
  | "unknown";

export const KEY_ERROR_MESSAGES: Record<KeyErrorCode, string> = {
  unauthenticated: "Your session ended. Sign in again to manage API keys.",
  approval_needed: "Passkey approval is required to complete this action.",
  key_not_found: "That API key could not be found.",
  key_limit_reached:
    "You've reached the maximum number of API keys. Delete an unused key and try again.",
  key_inactive: "This API key is no longer active and can't be changed.",
  key_issue_failed: "We couldn't issue that API key right now. Please try again.",
  invalid_key_name: "Please enter a shorter, plain key name without invisible characters.",
  invalid_key_lifetime: "Choose an expiration between 1 and 365 days.",
  invalid_scope: "One or more selected scopes aren't valid.",
  public_key_required: "Your browser couldn't prepare a sealing key. Please try again.",
  invalid_public_key: "Your browser couldn't prepare a valid sealing key. Please try again.",
  unavailable: "API key management isn't available right now. Please try again in a moment.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong. Please try again.",
};

export type KeyResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: KeyErrorCode; approvalId?: string };

// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional check for ASCII control chars
const ASCII_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Validates a key name: trimmed length 1..256 with no ASCII control characters. */
export function isValidKeyName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 256 && !ASCII_CONTROL_CHARS.test(trimmed);
}

/** Validates a key lifetime in whole days: 1..MAX_KEY_LIFETIME_DAYS. */
export function isValidLifetimeDays(days: number): boolean {
  return Number.isInteger(days) && days >= 1 && days <= MAX_KEY_LIFETIME_DAYS;
}

const KNOWN_SERVER_ERROR_CODES = new Set<KeyErrorCode>([
  "unauthenticated",
  "key_not_found",
  "key_limit_reached",
  "key_inactive",
  "key_issue_failed",
  "invalid_key_name",
  "invalid_key_lifetime",
  "invalid_scope",
  "public_key_required",
  "invalid_public_key",
]);

function classifyKeyError(status: number, code: string | undefined): KeyErrorCode {
  if (status === 401 || code === "unauthenticated") return "unauthenticated";
  if (code !== undefined && KNOWN_SERVER_ERROR_CODES.has(code as KeyErrorCode)) {
    return code as KeyErrorCode;
  }
  if (status >= 500) return "unavailable";
  return "unknown";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractErrorCode(body: unknown): string | undefined {
  if (!isObject(body)) return undefined;
  const nested = isObject(body.error) ? body.error.code : undefined;
  if (typeof nested === "string") return nested;
  return typeof body.code === "string" ? body.code : undefined;
}

type JsonResult =
  | { kind: "ok"; body: unknown }
  | { kind: "error"; code: KeyErrorCode; approvalId?: string };

function toKeyFailure<T>(result: Extract<JsonResult, { kind: "error" }>): KeyResult<T> {
  return result.approvalId !== undefined
    ? { ok: false, code: result.code, approvalId: result.approvalId }
    : { ok: false, code: result.code };
}

async function requestJson(
  fetchFn: typeof fetch,
  path: string,
  init: { method: string; body?: unknown },
): Promise<JsonResult> {
  let response: Response;
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (init.method !== "GET" || init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    response = await fetchFn(apiUrl(path), {
      method: init.method,
      headers,
      credentials: "include",
      cache: "no-store",
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    return { kind: "error", code: "network" };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }

  if (response.ok) return { kind: "ok", body };
  const approvalId = extractApprovalNeededId(response.status, body);
  if (approvalId !== undefined) {
    return { kind: "error", code: "approval_needed", approvalId };
  }
  return {
    kind: "error",
    code: classifyKeyError(response.status, extractErrorCode(body)),
  };
}

/** GET /api/key */
export async function listKeys(
  options?: { limit?: number; cursor?: string },
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<KeyResult<{ keys: ApiKey[]; next?: string }>> {
  const params = new URLSearchParams();
  if (options?.limit !== undefined) params.set("limit", String(options.limit));
  if (options?.cursor !== undefined) params.set("cursor", options.cursor);
  const query = params.toString();
  const path = query ? `/api/key?${query}` : "/api/key";

  const result = await requestJson(fetchFn, path, { method: "GET" });
  if (result.kind === "error") return toKeyFailure(result);

  const body = result.body;
  if (!isObject(body) || !Array.isArray(body.keys)) {
    return { ok: false, code: "unknown" };
  }
  const data: { keys: ApiKey[]; next?: string } = { keys: body.keys as ApiKey[] };
  if (typeof body.next === "string") {
    data.next = body.next;
  }
  return { ok: true, data };
}

/** POST /api/key */
export async function createKey(
  input: { name: string; scopes?: string[]; lifetimeDays?: number },
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<KeyResult<CreatedApiKey>> {
  const sealingKey = await generateSealingKey();
  if (!sealingKey) {
    return { ok: false, code: "key_issue_failed" };
  }

  const payload: {
    name: string;
    scopes?: string[];
    lifetimeDays?: number;
    publicKey: string;
  } = {
    name: input.name.trim(),
    publicKey: sealingKey.publicKey,
  };
  if (input.scopes !== undefined) payload.scopes = input.scopes;
  if (input.lifetimeDays !== undefined) payload.lifetimeDays = input.lifetimeDays;

  const result = await requestJson(fetchFn, "/api/key", { method: "POST", body: payload });
  if (result.kind === "error") return toKeyFailure(result);

  const body = result.body;
  if (!isObject(body) || typeof body.id !== "string" || typeof body.sealed !== "string") {
    return { ok: false, code: "unknown" };
  }
  const token = await sealingKey.open(body.sealed);
  if (token === null) {
    return { ok: false, code: "key_issue_failed" };
  }
  const { sealed: _sealed, ...rest } = body;
  return { ok: true, data: { ...(rest as unknown as ApiKey), token } };
}

/** PATCH /api/key/{id} */
export async function renameKey(
  id: string,
  name: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<KeyResult<ApiKey>> {
  const result = await requestJson(fetchFn, `/api/key/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: { name: name.trim() },
  });
  if (result.kind === "error") return toKeyFailure(result);

  const body = result.body;
  if (!isObject(body) || typeof body.id !== "string") {
    return { ok: false, code: "unknown" };
  }
  return { ok: true, data: body as unknown as ApiKey };
}

/** DELETE /api/key/{id} */
export async function revokeKey(
  id: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<KeyResult<ApiKey>> {
  const result = await requestJson(fetchFn, `/api/key/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (result.kind === "error") return toKeyFailure(result);

  const body = result.body;
  if (!isObject(body) || typeof body.id !== "string") {
    return { ok: false, code: "unknown" };
  }
  return { ok: true, data: body as unknown as ApiKey };
}
