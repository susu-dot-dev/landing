import type { Approval, ApprovalRequester } from "@/lib/approvals";

type RouteCopy = {
  heading: string;
  title: string;
  verbPhrase: string;
};

/** Human-readable copy for known privileged routes; falls back cleanly for unknown routes. */
const ROUTE_COPY: Record<string, RouteCopy> = {
  "DELETE /api/user/{id}": {
    heading: "Approve deletion",
    title: "Delete user account",
    verbPhrase: "delete a user account",
  },
  "POST /api/invitation": {
    heading: "Approve invitation",
    title: "Create invitation",
    verbPhrase: "create an invitation",
  },
  "DELETE /api/invitation/{id}": {
    heading: "Approve revocation",
    title: "Revoke invitation",
    verbPhrase: "revoke an invitation",
  },
  "PATCH /api/member/{id}": {
    heading: "Approve role change",
    title: "Update member role",
    verbPhrase: "change a member's role",
  },
  "DELETE /api/member/{id}": {
    heading: "Approve removal",
    title: "Revoke organization member",
    verbPhrase: "remove an organization member",
  },
  "POST /api/key": {
    heading: "Approve API key",
    title: "Create API key",
    verbPhrase: "create an API key",
  },
  "DELETE /api/key/{id}": {
    heading: "Approve revocation",
    title: "Revoke API key",
    verbPhrase: "revoke an API key",
  },
  "DELETE /api/org/{id}": {
    heading: "Approve deletion",
    title: "Delete organization",
    verbPhrase: "delete an organization",
  },
};

/** Returns a plain-language title for an approval route, or the route itself when unknown. */
export function describeApprovalRoute(route: string): string {
  return ROUTE_COPY[route]?.title ?? route;
}

/** True for irreversible DELETE routes, which carry a stronger visual cue. */
export function isDestructiveRoute(route: string): boolean {
  return route.startsWith("DELETE ");
}

/** Returns the dynamic approval page heading for a route, e.g. "Approve deletion". */
export function describeApprovalHeading(route: string): string {
  const known = ROUTE_COPY[route];
  if (known) return known.heading;
  return isDestructiveRoute(route) ? "Approve deletion" : "Approve action";
}

function describeRequesterSubject(requester: ApprovalRequester): string {
  if (requester.userAgent && /^susu-cli\b/i.test(requester.userAgent)) {
    return "The susu CLI";
  }
  switch (requester.credentialKind) {
    case "api_key":
      return "An API key";
    case "oauth_token":
      return "A connected app";
    case "session":
      return "A browser session";
    default:
      return "A client";
  }
}

/** Returns a plain-English sentence explaining who is requesting what action. */
export function describeApprovalRequest(approval: Approval): string {
  const subject = describeRequesterSubject(approval.requester);
  const action = ROUTE_COPY[approval.route]?.verbPhrase ?? `run ${approval.route}`;
  return `${subject} is requesting to ${action}. Check the details below, then approve to continue.`;
}

const CREDENTIAL_KIND_LABELS: Record<string, string> = {
  api_key: "API key",
  oauth_token: "OAuth token",
  session: "Browser session",
};

/** Returns a plain-language label for a requester's credential kind. */
export function formatCredentialKind(kind: string): string {
  return CREDENTIAL_KIND_LABELS[kind] ?? kind;
}

const ACRONYMS: ReadonlySet<string> = new Set(["id", "ip", "url", "uri", "api", "mcp"]);

/** Converts camelCase or snake_case detail keys into readable sentence-case labels. */
export function formatDetailKey(key: string): string {
  const words = key
    .replaceAll("_", " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return key;
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (ACRONYMS.has(lower)) return lower.toUpperCase();
      if (index === 0) return lower.charAt(0).toUpperCase() + lower.slice(1);
      return lower;
    })
    .join(" ");
}

/** True when a detail value is a non-empty array of primitives suitable for pill chips. */
export function isPrimitiveArray(value: unknown): value is Array<string | number | boolean> {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (item) => typeof item === "string" || typeof item === "number" || typeof item === "boolean",
    )
  );
}

/** Formats a detail value verbatim without hiding structure or precision. */
export function formatDetailValue(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value, null, 2);
}

/** Formats remaining seconds until expiry as a compact countdown string. */
export function formatRemainingTime(expiresAtSeconds: number, nowMs: number): string | null {
  const remainingSeconds = Math.max(0, Math.ceil(expiresAtSeconds - nowMs / 1000));
  if (remainingSeconds <= 0) return null;
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}
