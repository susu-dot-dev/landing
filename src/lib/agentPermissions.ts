import type { SootVariant } from "@/components/landing/InkStage";
import { ADMIN_KEY_SCOPES, USER_KEY_SCOPES, type UserKeyScope } from "./keys";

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
  ...USER_KEY_SCOPES.filter((s) => s.id !== "profile:read" && s.id !== "profile:update"),
  {
    id: "member:revoke",
    label: "Delete members",
    description: "Delete accounts belonging to an organization you administer.",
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
    id: "pages:policy",
    label: "Manage page policies",
    description: "Manage policy rules for pages.",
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
  "pages:policy": "Page policies",
  "mcp:read": "MCP read",
  "mcp:write": "MCP write",
  "sandbox:create": "Create sandboxes",
  "sandbox:revoke": "Delete sandboxes",
  "agent:read": "Read agents",
  "agent:create": "Create agents",
  "agent:update": "Update agents",
  "agent:revoke": "Delete agents",
  "org:read": "Read organizations",
  "org:update": "Update organizations",
  "directory:read": "Look up people",
  "member:read": "Read members",
  "member:update": "Update members",
  "member:revoke": "Delete members",
  "key:read": "Read API keys",
  "key:create": "Create API keys",
  "key:update": "Update API keys",
  "key:revoke": "Delete API keys",
  "grant:read": "Read grants",
  "grant:revoke": "Delete grants",
  "invitation:read": "Read invitations",
  "invitation:create": "Create invitations",
  "invitation:update": "Update invitations",
  "invitation:revoke": "Delete invitations",
  "user:read": "Read users",
  "user:revoke": "Delete users",
  "profile:read": "Read profile",
  "profile:update": "Update profile",
  profile: "Profile info",
  email: "Email address",
};

function groupForAppScope(id: string): AgentPermissionGroupId {
  if (id === "pages:policy") return "advanced";
  return "pages";
}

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
      group: groupForAppScope(scope.id),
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
export function combineAgentPermissions(agent: {
  scopes: readonly string[];
  appScopes: readonly string[];
}): string[] {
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
  agent: { scopes: readonly string[]; appScopes: readonly string[] },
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
