import type { SootVariant } from "@/components/landing/InkStage";
import { apiUrl } from "./api";
import { ADMIN_KEY_SCOPES, USER_KEY_SCOPES, type UserKeyScope } from "./keys";

/**
 * Client for authsu's agent endpoints (`/api/agent`) and unified permission metadata for the
 * OAuth consent screen.
 *
 * authsu stores an agent's Pages/MCP scopes (`appScopes`) and authsu API scopes (`scopes`) in
 * two separate lists. Here they are presented as one unified permission catalog so users never
 * have to reason about which backend owns a capability; `splitAgentPermissions` partitions the
 * selection back into `{ scopes, appScopes }` when submitting to authsu.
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
  appScopes: string[];
  status: AgentStatus;
  revokedAt?: number;
  createdAt: number;
  labels: string[];
  sandboxId?: string;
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
 * All authsu scopes (`internal/scope/scope.go`), including admin-only scopes (the role gates
 * admin endpoints at request time).
 */
export const AGENT_SCOPES: readonly UserKeyScope[] = [
  ...USER_KEY_SCOPES,
  {
    id: "member:revoke",
    label: "Revoke members",
    description: "Revoke accounts belonging to an organization you administer.",
  },
  ...ADMIN_KEY_SCOPES,
];

/**
 * All Pages / App resource scopes (`internal/audience/audience.go`, `appScopes()`).
 */
export const APP_SCOPES: readonly UserKeyScope[] = [
  {
    id: "pages:read",
    label: "Read pages",
    description: "View and search pages you have access to.",
  },
  {
    id: "pages:write",
    label: "Edit pages",
    description: "Create and update pages.",
  },
  {
    id: "pages:share",
    label: "Share pages",
    description: "Change who a page is shared with.",
  },
  {
    id: "mcp:read",
    label: "Read via MCP",
    description: "Read pages and context through MCP tools.",
  },
  {
    id: "mcp:write",
    label: "Write via MCP",
    description: "Create and edit content through MCP tools.",
  },
];

export type AgentPermissionTarget = "app" | "auth";
export type AgentPermissionGroupId = "pages" | "workspace" | "org" | "advanced";

export interface AgentPermission {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  target: AgentPermissionTarget;
  group: AgentPermissionGroupId;
}

export interface AgentPermissionGroup {
  id: AgentPermissionGroupId;
  label: string;
  advanced?: boolean;
}

export const AGENT_PERMISSION_GROUPS: readonly AgentPermissionGroup[] = [
  { id: "pages", label: "Pages & tools" },
  { id: "workspace", label: "Sandboxes & agents" },
  { id: "org", label: "Organization" },
  { id: "advanced", label: "Advanced account access", advanced: true },
];

const WORKSPACE_AUTH_SCOPES = new Set([
  "sandbox:create",
  "sandbox:revoke",
  "agent:read",
  "agent:create",
]);

const ORG_AUTH_SCOPES = new Set(["org:read", "directory:read"]);

const SHORT_LABELS: Readonly<Record<string, string>> = {
  "pages:read": "Read pages",
  "pages:write": "Edit pages",
  "pages:share": "Share pages",
  "mcp:read": "MCP read",
  "mcp:write": "MCP write",
  "sandbox:create": "Create sandboxes",
  "sandbox:revoke": "Delete sandboxes",
  "agent:read": "Inspect agents",
  "agent:create": "Spawn agents",
  "agent:update": "Update agents",
  "agent:revoke": "Revoke agents",
  "org:read": "Read orgs",
  "org:update": "Update orgs",
  "directory:read": "Look up people",
  "member:read": "Read members",
  "member:update": "Update members",
  "member:revoke": "Revoke members",
  "key:read": "Read API keys",
  "key:create": "Create API keys",
  "key:update": "Update API keys",
  "key:revoke": "Revoke API keys",
  "grant:read": "Read grants",
  "grant:revoke": "Revoke grants",
  "invitation:read": "Read invitations",
  "invitation:create": "Create invitations",
  "invitation:update": "Update invitations",
  "invitation:revoke": "Revoke invitations",
  "user:read": "Read users",
  "user:revoke": "Revoke users",
  profile: "Profile info",
  email: "Email address",
};

function groupForAuthScope(id: string): AgentPermissionGroupId {
  if (WORKSPACE_AUTH_SCOPES.has(id)) return "workspace";
  if (ORG_AUTH_SCOPES.has(id)) return "org";
  return "advanced";
}

/**
 * Unified list of every permission an agent can hold, spanning both Pages (`app`) and authsu
 * (`auth`) scopes.
 */
export const AGENT_PERMISSIONS: readonly AgentPermission[] = [
  ...APP_SCOPES.map(
    (scope): AgentPermission => ({
      ...scope,
      shortLabel: SHORT_LABELS[scope.id] as string,
      target: "app",
      group: "pages",
    }),
  ),
  ...AGENT_SCOPES.map(
    (scope): AgentPermission => ({
      ...scope,
      shortLabel: SHORT_LABELS[scope.id] as string,
      target: "auth",
      group: groupForAuthScope(scope.id),
    }),
  ),
];

const PERMISSION_BY_ID: ReadonlyMap<string, AgentPermission> = new Map(
  AGENT_PERMISSIONS.map((permission) => [permission.id, permission]),
);

/** Human-readable short label for a scope or permission ID. */
export function permissionLabel(id: string): string {
  return PERMISSION_BY_ID.get(id)?.shortLabel ?? SHORT_LABELS[id] ?? id;
}

/** Partitions a unified permission selection into authsu `scopes` and Pages `appScopes`. */
export function splitAgentPermissions(ids: readonly string[]): {
  scopes: string[];
  appScopes: string[];
} {
  const chosen = new Set(ids);
  const scopes: string[] = [];
  const appScopes: string[] = [];
  for (const permission of AGENT_PERMISSIONS) {
    if (!chosen.has(permission.id)) continue;
    if (permission.target === "app") {
      appScopes.push(permission.id);
    } else {
      scopes.push(permission.id);
    }
  }
  return { scopes, appScopes };
}

/** Combines an agent's app and authsu scopes into one deduplicated list for display. */
export function combineAgentPermissions(agent: Pick<Agent, "scopes" | "appScopes">): string[] {
  const seen = new Set<string>();
  const combined: string[] = [];
  for (const id of [...agent.appScopes, ...agent.scopes]) {
    if (seen.has(id)) continue;
    seen.add(id);
    combined.push(id);
  }
  return combined;
}

/**
 * Returns requested scopes from an OAuth request that are agent-bounded (known in
 * `AGENT_PERMISSIONS`, excluding OIDC claims like `profile`/`email`) and missing from `agent`.
 */
export function missingRequestedPermissions(
  agent: Pick<Agent, "scopes" | "appScopes">,
  requestedScopes: readonly string[],
): string[] {
  const held = new Set([...agent.appScopes, ...agent.scopes]);
  const missing: string[] = [];
  for (const scope of requestedScopes) {
    if (PERMISSION_BY_ID.has(scope) && !held.has(scope) && !missing.includes(scope)) {
      missing.push(scope);
    }
  }
  return missing;
}

export type AgentScopePresetId = "standard" | "read_only";

export interface AgentScopePreset {
  id: AgentScopePresetId;
  label: string;
  description: string;
  permissions: readonly string[];
}

export const DEFAULT_AGENT_SCOPE_PRESET: AgentScopePresetId = "standard";

export const STANDARD_AGENT_PERMISSIONS: readonly string[] = [
  "pages:read",
  "pages:write",
  "mcp:read",
  "mcp:write",
  "sandbox:create",
  "sandbox:revoke",
  "agent:read",
  "agent:create",
  "org:read",
  "directory:read",
];

export const READ_ONLY_AGENT_PERMISSIONS: readonly string[] = [
  "pages:read",
  "mcp:read",
  "agent:read",
  "org:read",
  "directory:read",
];

export const AGENT_SCOPE_PRESETS: readonly AgentScopePreset[] = [
  {
    id: "standard",
    label: "Standard",
    description: "Read and edit pages, use MCP tools, and manage sandboxes.",
    permissions: STANDARD_AGENT_PERMISSIONS,
  },
  {
    id: "read_only",
    label: "Read-only",
    description: "Inspect pages, agents, and people in your organization without making changes.",
    permissions: READ_ONLY_AGENT_PERMISSIONS,
  },
];

/**
 * Resolves the permissions for the Standard preset, unioning in any non-advanced agent permissions
 * explicitly requested by the OAuth client (e.g. `pages:share`) so the new agent works out of
 * the box without auto-granting advanced account scopes.
 */
export function resolveStandardPermissions(requestedScopes: readonly string[] = []): string[] {
  const selected = new Set<string>(STANDARD_AGENT_PERMISSIONS);
  for (const scope of requestedScopes) {
    const permission = PERMISSION_BY_ID.get(scope);
    if (permission && permission.group !== "advanced") {
      selected.add(scope);
    }
  }
  return AGENT_PERMISSIONS.filter((permission) => selected.has(permission.id)).map(
    (permission) => permission.id,
  );
}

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
 * authsu refuses revoked agents and sandboxed agents.
 */
export function isSelectableConsentAgent(agent: Agent): boolean {
  return agent.status === "active" && agent.sandboxId === undefined;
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
  const { id, name, scopes, appScopes, status, revokedAt, createdAt, labels, sandboxId, profile } =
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
    profile: parseProfile(profile),
  };
  if (typeof revokedAt === "number") parsed.revokedAt = revokedAt;
  if (typeof sandboxId === "string" && sandboxId !== "") parsed.sandboxId = sandboxId;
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
