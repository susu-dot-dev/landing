import { apiUrl } from "./api";
import { extractApprovalNeededId } from "./approvals";
import {
  KNOWN_PICTURE_ERROR_CODES,
  PICTURE_ERROR_MESSAGES,
  type PictureErrorCode,
} from "./pictures";

export * from "./agentPermissions";

/**
 * Client for authsu's agent endpoints (`/api/agent`).
 *
 * Uses the HttpOnly `__Host-session` cookie (`credentials: "include"`). Nothing here throws,
 * and `fetchFn` is injectable for tests.
 */

export type AgentStatus = "active" | "revoked";

export interface Agent {
  id: string;
  name: string;
  scopes: string[];
  appScopes: string[];
  status: AgentStatus;
  revokedAt?: number;
  createdAt: number;
  labels: string[];
  sandboxId?: string;
  picture?: string;
}

/** Case-insensitive substring match across an agent's name, scopes, and labels. */
export function matchesAgentQuery(
  agent: Pick<Agent, "name" | "scopes" | "appScopes" | "labels">,
  needle: string,
): boolean {
  const q = needle.toLowerCase();
  return (
    agent.name.toLowerCase().includes(q) ||
    agent.scopes.some((s) => s.toLowerCase().includes(q)) ||
    agent.appScopes.some((s) => s.toLowerCase().includes(q)) ||
    agent.labels.some((l) => l.toLowerCase().includes(q))
  );
}

export type AgentErrorCode =
  | "unauthenticated"
  | "approval_needed"
  | "agent_not_found"
  | "agent_limit_reached"
  | "agent_revoked"
  | "invalid_agent_name"
  | "sandbox_not_found"
  | PictureErrorCode
  | "unavailable"
  | "network"
  | "unknown";

export const AGENT_ERROR_MESSAGES: Record<AgentErrorCode, string> = {
  unauthenticated: "Your session ended. Sign in again to manage agents.",
  approval_needed: "Passkey approval is required to complete this action.",
  agent_not_found: "That agent could not be found.",
  agent_limit_reached: "You've reached the agent limit. Delete an unused agent and try again.",
  agent_revoked: "This agent has been deleted and can no longer be changed.",
  invalid_agent_name: "Please enter a shorter, plain agent name without invisible characters.",
  sandbox_not_found: "That sandbox is no longer available.",
  ...PICTURE_ERROR_MESSAGES,
  unavailable: "Agents aren't available right now. Please try again in a moment.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong. Please try again.",
};

export type AgentResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: AgentErrorCode; approvalId?: string };

export interface CreatedAgentKey {
  id: string;
  token: string;
  scopes: string[];
  expiresAt: number;
}

export interface CreatedAgent {
  agent: Agent;
  key: CreatedAgentKey;
}

export interface CreateAgentInput {
  name: string;
  scopes?: string[];
  appScopes?: string[];
  picture?: string;
  sandboxId?: string;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional check for ASCII control chars
const ASCII_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Validates an agent name: trimmed length 1..256 with no ASCII control characters. */
export function isValidAgentName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 256 && !ASCII_CONTROL_CHARS.test(trimmed);
}

/**
 * Whether an agent can be chosen on the OAuth consent screen.
 * authsu refuses revoked agents and sandboxed agents.
 */
export function isSelectableConsentAgent(agent: Agent): boolean {
  return agent.status === "active" && agent.sandboxId === undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const KNOWN_SERVER_ERROR_CODES = new Set<string>([
  "unauthenticated",
  "agent_not_found",
  "agent_limit_reached",
  "agent_revoked",
  "invalid_agent_name",
  "sandbox_not_found",
  ...KNOWN_PICTURE_ERROR_CODES,
]);

function extractErrorCode(body: unknown): string | undefined {
  if (!isObject(body)) return undefined;
  const nested = isObject(body.error) ? body.error.code : undefined;
  if (typeof nested === "string") return nested;
  return typeof body.code === "string" ? body.code : undefined;
}

function classifyAgentError(status: number, code?: string): AgentErrorCode {
  if (status === 401 || code === "unauthenticated") return "unauthenticated";
  if (code !== undefined && KNOWN_SERVER_ERROR_CODES.has(code)) {
    return code as AgentErrorCode;
  }
  if (status >= 500) return "unavailable";
  return "unknown";
}

function parseAgent(value: unknown): Agent | null {
  if (!isObject(value)) return null;
  const { id, name, scopes, appScopes, status, revokedAt, createdAt, labels, sandboxId, picture } =
    value;
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    !Array.isArray(scopes) ||
    !scopes.every((s) => typeof s === "string") ||
    !Array.isArray(appScopes) ||
    !appScopes.every((s) => typeof s === "string") ||
    (status !== "active" && status !== "revoked") ||
    typeof createdAt !== "number"
  ) {
    return null;
  }
  const parsed: Agent = {
    id,
    name,
    scopes,
    appScopes,
    status,
    createdAt,
    labels: Array.isArray(labels) ? labels.filter((l): l is string => typeof l === "string") : [],
  };
  if (typeof picture === "string" && picture !== "") parsed.picture = picture;
  if (typeof revokedAt === "number") parsed.revokedAt = revokedAt;
  if (typeof sandboxId === "string" && sandboxId !== "") parsed.sandboxId = sandboxId;
  return parsed;
}

function parseCreatedAgentKey(value: unknown): CreatedAgentKey | null {
  if (!isObject(value)) return null;
  const { id, token, scopes, expiresAt } = value;
  if (
    typeof id !== "string" ||
    typeof token !== "string" ||
    !Array.isArray(scopes) ||
    !scopes.every((s) => typeof s === "string") ||
    typeof expiresAt !== "number"
  ) {
    return null;
  }
  return { id, token, scopes, expiresAt };
}

type JsonResult =
  | { kind: "ok"; body: unknown }
  | { kind: "error"; code: AgentErrorCode; approvalId?: string };

function toAgentFailure<T>(result: Extract<JsonResult, { kind: "error" }>): AgentResult<T> {
  return result.approvalId !== undefined
    ? { ok: false, code: result.code, approvalId: result.approvalId }
    : { ok: false, code: result.code };
}

async function requestRaw(
  fetchFn: typeof fetch,
  path: string,
  init: { method: string; headers: Record<string, string>; body?: BodyInit },
): Promise<JsonResult> {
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
    code: classifyAgentError(response.status, extractErrorCode(body)),
  };
}

async function requestJson(
  fetchFn: typeof fetch,
  path: string,
  init: { method: string; body?: unknown },
): Promise<JsonResult> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.method !== "GET" || init.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  return requestRaw(fetchFn, path, {
    method: init.method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

export interface AgentListPage {
  agents: Agent[];
  next?: string;
}

/** GET /api/agent/{id} — fetches a single agent owned by the signed-in user. */
export async function getAgent(
  id: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<AgentResult<Agent>> {
  const result = await requestJson(fetchFn, `/api/agent/${encodeURIComponent(id)}`, {
    method: "GET",
  });
  if (result.kind === "error") return toAgentFailure(result);
  const parsed = parseAgent(result.body);
  if (!parsed) return { ok: false, code: "unknown" };
  return { ok: true, data: parsed };
}

/** GET /api/agent — fetches one page of the signed-in user's agents. */
export async function listAgents(
  options?: { cursor?: string; limit?: number },
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<AgentResult<AgentListPage>> {
  const params = new URLSearchParams();
  if (options?.cursor !== undefined) params.set("cursor", options.cursor);
  if (options?.limit !== undefined) params.set("limit", String(options.limit));
  const query = params.toString();
  const path = query ? `/api/agent?${query}` : "/api/agent";

  const result = await requestJson(fetchFn, path, { method: "GET" });
  if (result.kind === "error") return toAgentFailure(result);

  const body = result.body;
  if (!isObject(body) || !Array.isArray(body.agents)) {
    return { ok: false, code: "unknown" };
  }

  const agents: Agent[] = [];
  for (const item of body.agents) {
    const parsed = parseAgent(item);
    if (!parsed) return { ok: false, code: "unknown" };
    agents.push(parsed);
  }

  const next = typeof body.next === "string" && body.next !== "" ? body.next : undefined;
  return { ok: true, data: next === undefined ? { agents } : { agents, next } };
}

// Guard against a server that never stops returning a pagination cursor.
const MAX_AGENT_PAGES = 50;

/** Follows pagination cursors to load all of the user's agents. */
export async function listAllAgents(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<AgentResult<Agent[]>> {
  const agents: Agent[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_AGENT_PAGES; page++) {
    const result = await listAgents(cursor === undefined ? undefined : { cursor }, fetchFn);
    if (!result.ok) return result;
    agents.push(...result.data.agents);
    cursor = result.data.next;
    if (cursor === undefined) break;
  }
  return { ok: true, data: agents };
}

/** POST /api/agent — creates a new agent and returns it alongside its one-time API key. */
export async function createAgent(
  input: CreateAgentInput,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<AgentResult<CreatedAgent>> {
  const payload: Record<string, unknown> = { name: input.name.trim() };
  if (input.scopes !== undefined) payload.scopes = input.scopes;
  if (input.appScopes !== undefined) payload.appScopes = input.appScopes;
  if (input.picture !== undefined) payload.picture = input.picture;
  if (input.sandboxId !== undefined) payload.sandboxId = input.sandboxId;

  const result = await requestJson(fetchFn, "/api/agent", { method: "POST", body: payload });
  if (result.kind === "error") return toAgentFailure(result);

  const body = result.body;
  if (!isObject(body)) return { ok: false, code: "unknown" };
  const agent = parseAgent(body.agent);
  const key = parseCreatedAgentKey(body.key);
  if (!agent || !key) return { ok: false, code: "unknown" };
  return { ok: true, data: { agent, key } };
}

/** PATCH /api/agent/{id} — updates an active agent's name and/or picture (`null` clears). */
export async function updateAgent(
  id: string,
  patch: { name?: string; picture?: string | null },
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<AgentResult<Agent>> {
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = patch.name.trim();
  if (patch.picture !== undefined) body.picture = patch.picture;

  const result = await requestJson(fetchFn, `/api/agent/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
  });
  if (result.kind === "error") return toAgentFailure(result);

  const agent = parseAgent(result.body);
  if (!agent) return { ok: false, code: "unknown" };
  return { ok: true, data: agent };
}

/** PATCH /api/agent/{id} — renames an active agent. */
export async function renameAgent(
  id: string,
  name: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<AgentResult<Agent>> {
  return updateAgent(id, { name }, fetchFn);
}

/** PATCH /api/agent/{id} — updates an active agent's picture (`null` clears). */
export async function updateAgentPicture(
  id: string,
  picture: string | null,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<AgentResult<Agent>> {
  return updateAgent(id, { picture }, fetchFn);
}

/** DELETE /api/agent/{id} — revokes an agent and its API keys. */
export async function revokeAgent(
  id: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<AgentResult<Agent>> {
  const result = await requestJson(fetchFn, `/api/agent/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (result.kind === "error") return toAgentFailure(result);

  const agent = parseAgent(result.body);
  if (!agent) return { ok: false, code: "unknown" };
  return { ok: true, data: agent };
}
