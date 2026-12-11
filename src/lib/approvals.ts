import { apiUrl } from "./api";
import {
  type LoginCredentialsApi,
  type LoginWebAuthnStatics,
  resolveAssertionApi,
  runPasskeyAssertion,
} from "./webauthn";

/**
 * Client for authsu's privileged-operation approval routes (see authsu internal/stepup and
 * docs/approval_design.md):
 *
 *   - GET   /api/approval/{id}       — read the server-stored pending or approved request
 *   - POST  /api/approval/{id}/begin — start the bound passkey assertion ceremony
 *   - PATCH /api/approval/{id}       — approve with passkey proof or reject without one
 *
 * Every function returns a typed result and never throws.
 */

export type ApprovalRequester = {
  credentialKind: string;
  credentialId: string;
  agentId?: string;
  ip?: string;
  userAgent?: string;
  country?: string;
};

export type ApprovalApprover = {
  ip?: string;
  userAgent?: string;
  country?: string;
};

export type ApprovalLevel = "user" | "org_admin" | "platform_admin";

export type ApprovalTargetKind = "none" | "key" | "agent" | "account" | "org" | "platform";

export type ApprovalTarget = {
  kind: ApprovalTargetKind;
  id?: string;
};

export type Approval = {
  id: string;
  route: string;
  status: "pending" | "approved";
  level: ApprovalLevel;
  target: ApprovalTarget;
  details: Record<string, unknown>;
  requester: ApprovalRequester;
  approver?: ApprovalApprover;
  publicKey?: string;
  createdAt: number;
  expiresAt: number;
  approvedAt?: number;
};

export type ApprovalErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "approval_not_found"
  | "approval_decided"
  | "invalid_approval_proof"
  | "invalid_id"
  | "unsupported"
  | "cancelled"
  | "authenticator_failed"
  | "unavailable"
  | "network"
  | "unknown";

export type ApprovalResult<T> = { ok: true; data: T } | { ok: false; code: ApprovalErrorCode };

export type ApprovalDeps = {
  fetchFn?: typeof fetch;
  credentials?: LoginCredentialsApi;
  statics?: LoginWebAuthnStatics;
};

type JsonResult =
  | { kind: "ok"; body: unknown }
  | { kind: "error"; status: number; code: string | undefined }
  | { kind: "network" };

const KNOWN_ERROR_CODES: ReadonlySet<string> = new Set([
  "approval_not_found",
  "approval_decided",
  "invalid_approval_proof",
  "invalid_id",
]);

/** Maps an HTTP status and authsu error code to a UI error category. */
export function classifyApprovalError(status: number, code: string | undefined): ApprovalErrorCode {
  if (status === 401) return "unauthenticated";
  if (status >= 500) return "unavailable";
  if (code && KNOWN_ERROR_CODES.has(code)) return code as ApprovalErrorCode;
  if (status === 404) return "approval_not_found";
  if (status === 409) return "approval_decided";
  if (status === 403) return "forbidden";
  return "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function parseRequester(raw: unknown): ApprovalRequester | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.credentialKind !== "string" || typeof raw.credentialId !== "string") {
    return null;
  }
  const requester: ApprovalRequester = {
    credentialKind: raw.credentialKind,
    credentialId: raw.credentialId,
  };
  const agentId = optionalString(raw.agentId);
  if (agentId !== undefined) requester.agentId = agentId;
  const ip = optionalString(raw.ip);
  if (ip !== undefined) requester.ip = ip;
  const userAgent = optionalString(raw.userAgent);
  if (userAgent !== undefined) requester.userAgent = userAgent;
  const country = optionalString(raw.country);
  if (country !== undefined) requester.country = country;
  return requester;
}

function parseApprover(raw: unknown): ApprovalApprover | undefined {
  if (!isRecord(raw)) return undefined;
  const approver: ApprovalApprover = {};
  const ip = optionalString(raw.ip);
  if (ip !== undefined) approver.ip = ip;
  const userAgent = optionalString(raw.userAgent);
  if (userAgent !== undefined) approver.userAgent = userAgent;
  const country = optionalString(raw.country);
  if (country !== undefined) approver.country = country;
  return approver;
}

const APPROVAL_LEVELS: ReadonlySet<string> = new Set(["user", "org_admin", "platform_admin"]);

const IDLESS_TARGET_KINDS: ReadonlySet<string> = new Set(["none", "platform"]);
const ID_TARGET_KINDS: ReadonlySet<string> = new Set(["key", "agent", "account", "org"]);

function parseTarget(raw: unknown): ApprovalTarget | null {
  if (!isRecord(raw) || typeof raw.kind !== "string") return null;
  if (IDLESS_TARGET_KINDS.has(raw.kind)) {
    if (raw.id !== undefined && raw.id !== "") return null;
    return { kind: raw.kind as ApprovalTargetKind };
  }
  if (ID_TARGET_KINDS.has(raw.kind)) {
    const id = optionalString(raw.id);
    if (id === undefined) return null;
    return { kind: raw.kind as ApprovalTargetKind, id };
  }
  return null;
}

/** Validates and normalizes a stored approval JSON payload from authsu. */
export function parseApproval(raw: unknown): Approval | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== "string" ||
    raw.id === "" ||
    typeof raw.route !== "string" ||
    raw.route === "" ||
    (raw.status !== "pending" && raw.status !== "approved") ||
    typeof raw.level !== "string" ||
    !APPROVAL_LEVELS.has(raw.level) ||
    !isRecord(raw.details) ||
    typeof raw.createdAt !== "number" ||
    !Number.isFinite(raw.createdAt) ||
    typeof raw.expiresAt !== "number" ||
    !Number.isFinite(raw.expiresAt)
  ) {
    return null;
  }

  const target = parseTarget(raw.target);
  if (!target) return null;

  const requester = parseRequester(raw.requester);
  if (!requester) return null;

  const approval: Approval = {
    id: raw.id,
    route: raw.route,
    status: raw.status,
    level: raw.level as ApprovalLevel,
    target,
    details: raw.details,
    requester,
    createdAt: raw.createdAt,
    expiresAt: raw.expiresAt,
  };

  const approver = parseApprover(raw.approver);
  if (approver !== undefined) approval.approver = approver;
  const publicKey = optionalString(raw.publicKey);
  if (publicKey !== undefined) approval.publicKey = publicKey;
  const approvedAt = optionalNumber(raw.approvedAt);
  if (approvedAt !== undefined) approval.approvedAt = approvedAt;

  return approval;
}

function extractErrorCode(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;
  if (typeof body.error === "string") return body.error;
  if (isRecord(body.error) && typeof body.error.code === "string") return body.error.code;
  return undefined;
}

/**
 * Extracts `approvalId` from an authsu `403 approval_needed` error body, or returns `undefined`.
 */
export function extractApprovalNeededId(status: number, body: unknown): string | undefined {
  if (status !== 403 || !isRecord(body) || !isRecord(body.error)) return undefined;
  if (body.error.code !== "approval_needed" || !isRecord(body.error.data)) return undefined;
  return optionalString(body.error.data.approvalId);
}

async function requestJson(
  fetchFn: typeof fetch,
  method: "GET" | "POST" | "PATCH",
  path: string,
  payload?: unknown,
): Promise<JsonResult> {
  const headers: Record<string, string> = { Accept: "application/json" };
  // authsu enforces Content-Type: application/json on all unsafe methods (even bodyless POSTs) as its CORS CSRF defence.
  if (method !== "GET" || payload !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetchFn(apiUrl(path), {
      method,
      headers,
      credentials: "include",
      cache: "no-store",
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
  } catch {
    return { kind: "network" };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }

  if (response.ok) return { kind: "ok", body };
  return {
    kind: "error",
    status: response.status,
    code: extractErrorCode(body),
  };
}

function toFailure<T>(result: Exclude<JsonResult, { kind: "ok" }>): ApprovalResult<T> {
  return {
    ok: false,
    code: result.kind === "network" ? "network" : classifyApprovalError(result.status, result.code),
  };
}

function approvalPath(id: string): string {
  return `/api/approval/${encodeURIComponent(id)}`;
}

/** GET /api/approval/{id}. Never throws. */
export async function fetchApproval(
  id: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<ApprovalResult<Approval>> {
  const result = await requestJson(fetchFn, "GET", approvalPath(id));
  if (result.kind !== "ok") return toFailure(result);
  const parsed = parseApproval(result.body);
  if (!parsed) return { ok: false, code: "unknown" };
  return { ok: true, data: parsed };
}

/**
 * Runs the passkey step-up approval ceremony:
 *   1. POST /api/approval/{id}/begin to get a challenge bound to this approval and session.
 *   2. navigator.credentials.get with user verification required.
 *   3. PATCH /api/approval/{id} with `{ approved: true, credential }`.
 * Never throws.
 */
export async function approveApproval(
  id: string,
  deps: ApprovalDeps = {},
): Promise<ApprovalResult<Approval>> {
  const fetchFn = deps.fetchFn ?? ((...args) => fetch(...args));
  const api = resolveAssertionApi(deps);
  if (!api) return { ok: false, code: "unsupported" };

  const begin = await requestJson(fetchFn, "POST", `${approvalPath(id)}/begin`);
  if (begin.kind !== "ok") return toFailure(begin);

  const assertion = await runPasskeyAssertion(begin.body, api);
  if (!assertion.ok) return assertion;

  const finish = await requestJson(fetchFn, "PATCH", approvalPath(id), {
    approved: true,
    credential: assertion.credential,
  });
  if (finish.kind !== "ok") return toFailure(finish);

  const parsed = parseApproval(finish.body);
  if (!parsed) return { ok: false, code: "unknown" };
  return { ok: true, data: parsed };
}

/** PATCH /api/approval/{id} with `{ approved: false }`. Never throws. */
export async function rejectApproval(
  id: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<ApprovalResult<{ id: string; status: "rejected" }>> {
  const result = await requestJson(fetchFn, "PATCH", approvalPath(id), { approved: false });
  if (result.kind !== "ok") return toFailure(result);
  if (
    !isRecord(result.body) ||
    typeof result.body.id !== "string" ||
    result.body.status !== "rejected"
  ) {
    return { ok: false, code: "unknown" };
  }
  return { ok: true, data: { id: result.body.id, status: "rejected" } };
}

/**
 * Runs a gated mutation that may fail with `approval_needed` (`approvalId`). When it does,
 * runs the inline passkey approval ceremony and retries the mutation once.
 */
export async function runWithApproval<T, E extends string>(
  action: () => Promise<{ ok: true; data: T } | { ok: false; code: E; approvalId?: string }>,
  deps: ApprovalDeps = {},
): Promise<
  { ok: true; data: T } | { ok: false; code: Exclude<E, "approval_needed"> | ApprovalErrorCode }
> {
  const first = await action();
  if (first.ok) return first;
  if (first.code !== "approval_needed" || !first.approvalId) {
    return first as { ok: false; code: Exclude<E, "approval_needed"> };
  }
  const approved = await approveApproval(first.approvalId, deps);
  if (!approved.ok) return approved;
  const retried = await action();
  if (retried.ok) return retried;
  return retried as { ok: false; code: Exclude<E, "approval_needed"> | ApprovalErrorCode };
}
