import type { SootVariant } from "@/components/landing/InkStage";
import { apiUrl } from "./api";
import { USER_KEY_SCOPES, type UserKeyScope } from "./keys";

/**
 * Client for authsu's agent endpoints (`/api/agent`) and metadata for the OAuth consent
 * agent picker (sprites, non-admin authsu scopes, and permission presets).
 *
 * Uses the HttpOnly `__Host-session` cookie (`credentials: "include"`). Nothing here throws,
 * and `fetchFn` is injectable for tests.
 */

export type AgentStatus = "active" | "revoked";

export interface AgentProfile {
  sprite?: SootVariant;
}

export interface Agent {
  id: string;
  name: string;
  scopes: string[];
  status: AgentStatus;
  revokedAt?: number;
  createdAt: number;
  labels: string[];
  sandboxId?: string;
  firstParty?: boolean;
  profile: AgentProfile;
}

export interface AgentSpriteOption {
  id: SootVariant;
  label: string;
}

export const DEFAULT_AGENT_SPRITE: SootVariant = "courier";

export const AGENT_SPRITES: readonly AgentSpriteOption[] = [
  { id: "courier", label: "Fumi" },
  { id: "blazer", label: "Kuro" },
  { id: "cape", label: "Maya" },
  { id: "coat", label: "Sumi" },
  { id: "nehru", label: "Kavi" },
  { id: "sari", label: "Tara" },
];

const SOOT_VARIANTS: ReadonlySet<string> = new Set(AGENT_SPRITES.map((s) => s.id));

export function isSootVariant(value: unknown): value is SootVariant {
  return typeof value === "string" && SOOT_VARIANTS.has(value);
}

/**
 * All non-admin authsu scopes selectable for an agent in Custom mode.
 * Matches `internal/scope/scope.go` (every scope with `admin: false`).
 */
export const AGENT_SCOPES: readonly UserKeyScope[] = [
  ...USER_KEY_SCOPES,
  {
    id: "member:revoke",
    label: "Revoke members",
    description: "Revoke accounts belonging to an organization you administer.",
  },
];

export type AgentScopePresetId = "standard";

export interface AgentScopePreset {
  id: AgentScopePresetId;
  label: string;
  description: string;
  scopes: readonly string[];
}

export const DEFAULT_AGENT_SCOPE_PRESET: AgentScopePresetId = "standard";

export const STANDARD_AGENT_SCOPES: readonly string[] = [
  "agent:read",
  "agent:create",
  "org:read",
  "sandbox:create",
  "sandbox:revoke",
];

export const AGENT_SCOPE_PRESETS: readonly AgentScopePreset[] = [
  {
    id: "standard",
    label: "Standard",
    description: "Inspect agents and organizations, and create or tear down sandboxes.",
    scopes: STANDARD_AGENT_SCOPES,
  },
];

export type AgentErrorCode = "unauthenticated" | "unavailable" | "network" | "unknown";

export type AgentResult<T> = { ok: true; data: T } | { ok: false; code: AgentErrorCode };

// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional check for ASCII control chars
const ASCII_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Validates an agent name: trimmed length 1..256 with no ASCII control characters. */
export function isValidAgentName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 256 && !ASCII_CONTROL_CHARS.test(trimmed);
}

/**
 * Whether an agent can be chosen on the OAuth consent screen.
 * authsu refuses revoked agents, sandboxed agents, and first-party login agents are hidden.
 */
export function isSelectableConsentAgent(agent: Agent): boolean {
  return agent.status === "active" && !agent.firstParty && agent.sandboxId === undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function classifyAgentError(status: number): AgentErrorCode {
  if (status === 401) return "unauthenticated";
  if (status >= 500) return "unavailable";
  return "unknown";
}

function parseProfile(value: unknown): AgentProfile {
  if (!isObject(value)) return {};
  return isSootVariant(value.sprite) ? { sprite: value.sprite } : {};
}

function parseAgent(value: unknown): Agent | null {
  if (!isObject(value)) return null;
  const { id, name, scopes, status, revokedAt, createdAt, labels, sandboxId, firstParty, profile } =
    value;
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    !Array.isArray(scopes) ||
    !scopes.every((s) => typeof s === "string") ||
    (status !== "active" && status !== "revoked") ||
    typeof createdAt !== "number"
  ) {
    return null;
  }
  const parsed: Agent = {
    id,
    name,
    scopes,
    status,
    createdAt,
    labels: Array.isArray(labels) ? labels.filter((l): l is string => typeof l === "string") : [],
    profile: parseProfile(profile),
  };
  if (typeof revokedAt === "number") parsed.revokedAt = revokedAt;
  if (typeof sandboxId === "string" && sandboxId !== "") parsed.sandboxId = sandboxId;
  if (firstParty === true) parsed.firstParty = true;
  return parsed;
}

export interface AgentListPage {
  agents: Agent[];
  next?: string;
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

  let response: Response;
  try {
    response = await fetchFn(apiUrl(path), {
      method: "GET",
      headers: { Accept: "application/json" },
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
    return { ok: false, code: classifyAgentError(response.status) };
  }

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
