import { apiUrl } from "./api";
import { extractApprovalNeededId } from "./approvals";

/**
 * Client for authsu's organization, member, and directory endpoints (`/api/org`, `/api/member`).
 *
 * Uses the HttpOnly `__Host-session` cookie (`credentials: "include"`). Never throws and keeps
 * `fetchFn` injectable for tests.
 */

export type OrgKind = "standard" | "sandbox";
export type OrgStatus = "active" | "expired" | "deleted";

export interface Org {
  id: string;
  kind: OrgKind;
  name: string;
  createdBy: string;
  createdAt: number; // Unix seconds
  expiresAt?: number; // Unix seconds; absent for standard orgs
  status: OrgStatus;
}

export type OrgMemberStatus = "active" | "revoked";

export interface OrgMember {
  id: string;
  orgId: string;
  name?: string;
  picture?: string;
  admin: boolean;
  status: OrgMemberStatus;
  createdAt: number; // Unix seconds
  revokedAt?: number; // Unix seconds
}

export interface DirectoryMember {
  id: string;
  name: string;
  picture?: string;
}

export type OrgErrorCode =
  | "unauthenticated"
  | "approval_needed"
  | "org_not_found"
  | "member_not_found"
  | "org_admin_required"
  | "sandbox_expired"
  | "org_not_standard"
  | "org_not_sandbox"
  | "sandbox_limit_reached"
  | "org_last_admin"
  | "member_revoked"
  | "user_last_admin"
  | "platform_admin_protected"
  | "self_revoke_refused"
  | "invalid_org_name"
  | "invalid_directory_lookup"
  | "unavailable"
  | "network"
  | "unknown";

export const ORG_ERROR_MESSAGES: Record<OrgErrorCode, string> = {
  unauthenticated: "Your session ended. Sign in again to view your organization.",
  approval_needed: "Passkey approval is required to complete this action.",
  org_not_found: "That organization could not be found.",
  member_not_found: "That member could not be found.",
  org_admin_required: "You need organization administrator permission for that action.",
  sandbox_expired: "This sandbox has expired and can no longer be changed.",
  org_not_standard: "Sandboxes do not have member rosters.",
  org_not_sandbox: "Only sandboxes can be deleted.",
  sandbox_limit_reached:
    "You've reached the sandbox limit. Delete an unused sandbox and try again.",
  org_last_admin: "An organization must keep at least one active administrator.",
  member_revoked: "A revoked member cannot be made an administrator.",
  user_last_admin: "The last active administrator cannot be revoked.",
  platform_admin_protected: "Only a platform administrator may revoke a platform administrator.",
  self_revoke_refused: "You cannot revoke your own account from the organization.",
  invalid_org_name: "Enter a name between 1 and 256 characters without control characters.",
  invalid_directory_lookup: "Enter at least 2 characters to search members.",
  unavailable: "Organization details aren't available right now. Please try again in a moment.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong. Please try again.",
};

export type OrgResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: OrgErrorCode; approvalId?: string };

// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional check for ASCII control chars
const ASCII_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Validates an organization or sandbox name: trimmed length 1..256 with no control characters. */
export function isValidOrgName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 256 && !ASCII_CONTROL_CHARS.test(trimmed);
}

const KNOWN_SERVER_ERROR_CODES = new Set<OrgErrorCode>([
  "unauthenticated",
  "org_not_found",
  "member_not_found",
  "org_admin_required",
  "sandbox_expired",
  "org_not_standard",
  "org_not_sandbox",
  "sandbox_limit_reached",
  "org_last_admin",
  "member_revoked",
  "user_last_admin",
  "platform_admin_protected",
  "self_revoke_refused",
  "invalid_org_name",
  "invalid_directory_lookup",
]);

function classifyOrgError(status: number, code: string | undefined): OrgErrorCode {
  if (status === 401 || code === "unauthenticated") return "unauthenticated";
  if (code !== undefined && KNOWN_SERVER_ERROR_CODES.has(code as OrgErrorCode)) {
    return code as OrgErrorCode;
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
  | { kind: "error"; code: OrgErrorCode; approvalId?: string };

function toOrgFailure<T>(result: Extract<JsonResult, { kind: "error" }>): OrgResult<T> {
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
    code: classifyOrgError(response.status, extractErrorCode(body)),
  };
}

/** GET /api/org */
export async function listOrgs(
  options?: { limit?: number; cursor?: string },
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<OrgResult<{ orgs: Org[]; next?: string }>> {
  const params = new URLSearchParams();
  if (options?.limit !== undefined) params.set("limit", String(options.limit));
  if (options?.cursor !== undefined) params.set("cursor", options.cursor);
  const query = params.toString();
  const path = query ? `/api/org?${query}` : "/api/org";

  const result = await requestJson(fetchFn, path, { method: "GET" });
  if (result.kind === "error") return toOrgFailure(result);

  const body = result.body;
  if (!isObject(body) || !Array.isArray(body.orgs)) {
    return { ok: false, code: "unknown" };
  }
  const data: { orgs: Org[]; next?: string } = { orgs: body.orgs as Org[] };
  if (typeof body.next === "string") {
    data.next = body.next;
  }
  return { ok: true, data };
}

/** POST /api/org (creates a sandbox) */
export async function createSandbox(
  name: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<OrgResult<Org>> {
  const result = await requestJson(fetchFn, "/api/org", {
    method: "POST",
    body: { name: name.trim() },
  });
  if (result.kind === "error") return toOrgFailure(result);

  const body = result.body;
  if (!isObject(body) || typeof body.id !== "string") {
    return { ok: false, code: "unknown" };
  }
  return { ok: true, data: body as unknown as Org };
}

/** PATCH /api/org/{id} */
export async function renameOrg(
  id: string,
  name: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<OrgResult<Org>> {
  const result = await requestJson(fetchFn, `/api/org/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: { name: name.trim() },
  });
  if (result.kind === "error") return toOrgFailure(result);

  const body = result.body;
  if (!isObject(body) || typeof body.id !== "string") {
    return { ok: false, code: "unknown" };
  }
  return { ok: true, data: body as unknown as Org };
}

/** DELETE /api/org/{id} (deletes a sandbox) */
export async function deleteSandbox(
  id: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<OrgResult<Org>> {
  const result = await requestJson(fetchFn, `/api/org/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (result.kind === "error") return toOrgFailure(result);

  const body = result.body;
  if (!isObject(body) || typeof body.id !== "string") {
    return { ok: false, code: "unknown" };
  }
  return { ok: true, data: body as unknown as Org };
}

/** GET /api/org/{id}/member */
export async function listMembers(
  orgId: string,
  options?: { limit?: number; cursor?: string },
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<OrgResult<{ members: OrgMember[]; next?: string }>> {
  const params = new URLSearchParams();
  if (options?.limit !== undefined) params.set("limit", String(options.limit));
  if (options?.cursor !== undefined) params.set("cursor", options.cursor);
  const query = params.toString();
  const base = `/api/org/${encodeURIComponent(orgId)}/member`;
  const path = query ? `${base}?${query}` : base;

  const result = await requestJson(fetchFn, path, { method: "GET" });
  if (result.kind === "error") return toOrgFailure(result);

  const body = result.body;
  if (!isObject(body) || !Array.isArray(body.members)) {
    return { ok: false, code: "unknown" };
  }
  const data: { members: OrgMember[]; next?: string } = {
    members: body.members as OrgMember[],
  };
  if (typeof body.next === "string") {
    data.next = body.next;
  }
  return { ok: true, data };
}

/** POST /api/org/{id}/directory */
export async function searchDirectory(
  orgId: string,
  query: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<OrgResult<DirectoryMember[]>> {
  const result = await requestJson(fetchFn, `/api/org/${encodeURIComponent(orgId)}/directory`, {
    method: "POST",
    body: { query },
  });
  if (result.kind === "error") return toOrgFailure(result);

  const body = result.body;
  if (!isObject(body) || !Array.isArray(body.members)) {
    return { ok: false, code: "unknown" };
  }
  return { ok: true, data: body.members as DirectoryMember[] };
}

/** PATCH /api/member/{id} */
export async function setMemberAdmin(
  memberId: string,
  admin: boolean,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<OrgResult<OrgMember>> {
  const result = await requestJson(fetchFn, `/api/member/${encodeURIComponent(memberId)}`, {
    method: "PATCH",
    body: { admin },
  });
  if (result.kind === "error") return toOrgFailure(result);

  const body = result.body;
  if (!isObject(body) || typeof body.id !== "string") {
    return { ok: false, code: "unknown" };
  }
  return { ok: true, data: body as unknown as OrgMember };
}

/** DELETE /api/member/{id} */
export async function revokeMember(
  memberId: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<OrgResult<OrgMember>> {
  const result = await requestJson(fetchFn, `/api/member/${encodeURIComponent(memberId)}`, {
    method: "DELETE",
  });
  if (result.kind === "error") return toOrgFailure(result);

  const body = result.body;
  if (!isObject(body) || typeof body.id !== "string") {
    return { ok: false, code: "unknown" };
  }
  return { ok: true, data: body as unknown as OrgMember };
}
