import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * Dev-only Connect middleware for `MOCK_API=1 pnpm dev`.
 *
 * Serves canned JSON responses for `/api/*` so every UI route and state can be driven in a
 * browser without running `authsu` on :8787. Production builds (`rsbuild build`) never load this.
 *
 * Scenario selection (highest priority first):
 *   1. `?mock=<scenario>` on the page URL (read from `Referer`)
 *   2. `susu_mock=<scenario>` cookie
 *   3. `MOCK_SCENARIO` environment variable (defaults to `"ready"`)
 *
 * Scenarios:
 *   - `ready` (default): signed in, 2 active agents, 2 API keys, valid OAuth request
 *   - `empty`: signed in, 0 agents, 0 API keys, valid OAuth request
 *   - `signed-out`: 401 on session/agents/keys, 200 on `/api/oauth/request`
 *   - `invalid`: 400 `invalid_oauth_request` on `/api/oauth/request` and `/api/oauth/consent`
 *   - `agents-error`: signed in, 500 `unavailable` on `/api/agent`
 */
export type MockScenario = "ready" | "empty" | "signed-out" | "invalid" | "agents-error";

const SCENARIOS: ReadonlySet<string> = new Set<MockScenario>([
  "ready",
  "empty",
  "signed-out",
  "invalid",
  "agents-error",
]);

function parseScenario(value: string | null | undefined): MockScenario | null {
  return value && SCENARIOS.has(value) ? (value as MockScenario) : null;
}

function resolveScenario(req: IncomingMessage): MockScenario {
  const referer = req.headers.referer;
  if (referer) {
    try {
      const fromReferer = parseScenario(new URL(referer).searchParams.get("mock"));
      if (fromReferer) return fromReferer;
    } catch {
      // Ignore malformed Referer headers.
    }
  }

  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    for (const part of cookieHeader.split(";")) {
      const [rawName, ...rest] = part.trim().split("=");
      if (rawName === "susu_mock") {
        const fromCookie = parseScenario(decodeURIComponent(rest.join("=")));
        if (fromCookie) return fromCookie;
      }
    }
  }

  return parseScenario(process.env.MOCK_SCENARIO) ?? "ready";
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
        resolve(
          typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {},
        );
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

const DEMO_OAUTH_REQUEST = {
  clientName: "Claude Code",
  clientHost: "claude.ai",
  clientId: "https://claude.ai/oauth/client.json",
  redirectHost: "localhost:54321",
  resource: "https://app.susu.dev",
  resourceName: "Susu Pages",
  scopes: ["pages:read", "pages:write", "mcp:read", "mcp:write"],
  openid: false,
  expiresAt: Math.floor(Date.now() / 1000) + 600,
};

const DEMO_AGENTS = [
  {
    id: "ag_demo_1",
    name: "Claude Code",
    scopes: ["agent:read", "org:read", "directory:read", "sandbox:create", "sandbox:revoke"],
    appScopes: ["pages:read", "pages:write", "mcp:read", "mcp:write"],
    status: "active",
    createdAt: 1732800000,
    labels: [],
    profile: { sprite: "courier" },
  },
  {
    id: "ag_demo_2",
    name: "Researcher",
    scopes: ["agent:read", "org:read"],
    appScopes: ["pages:read", "mcp:read"],
    status: "active",
    createdAt: 1732803600,
    labels: [],
    profile: { sprite: "blazer" },
  },
];

const DEMO_KEYS = [
  {
    id: "key_demo_1",
    name: "Local CLI",
    scopes: ["key:read", "agent:read", "sandbox:create"],
    status: "active",
    createdAt: 1732800000,
    expiresAt: 1740576000,
  },
  {
    id: "key_demo_2",
    name: "CI Deploy",
    scopes: ["sandbox:create", "sandbox:revoke"],
    status: "revoked",
    createdAt: 1732000000,
    expiresAt: 1739776000,
    revokedAt: 1732500000,
  },
];

export function mockApiMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
): void {
  const rawUrl = req.url ?? "";
  if (
    !rawUrl.startsWith("/api/") &&
    rawUrl !== "/oauth/userinfo" &&
    !rawUrl.startsWith("/oauth/userinfo?")
  ) {
    next();
    return;
  }

  const url = new URL(rawUrl, "http://localhost:3000");
  const path = url.pathname;
  const method = (req.method ?? "GET").toUpperCase();
  const scenario = resolveScenario(req);

  if (path === "/oauth/userinfo" && method === "GET") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: "unauthenticated" });
    } else {
      sendJson(res, 200, {
        sub: "user_demo",
        oid: "org_demo",
        name: "Demo User",
        email: "demo@susu.dev",
        email_verified: false,
      });
    }
    return;
  }

  if (path === "/api/logout" && method === "POST") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (path === "/api/oauth/request" && method === "GET") {
    if (scenario === "invalid") {
      sendJson(res, 400, { error: "invalid_oauth_request" });
    } else {
      sendJson(res, 200, DEMO_OAUTH_REQUEST);
    }
    return;
  }

  if (path === "/api/oauth/consent" && method === "POST") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: "unauthenticated" });
    } else if (scenario === "invalid") {
      sendJson(res, 400, { error: "invalid_oauth_request" });
    } else {
      sendJson(res, 200, { redirect: "http://localhost:3000/profile" });
    }
    return;
  }

  if (path === "/api/agent" && method === "GET") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: "unauthenticated" });
    } else if (scenario === "agents-error") {
      sendJson(res, 500, { error: "unavailable" });
    } else {
      sendJson(res, 200, { agents: scenario === "empty" ? [] : DEMO_AGENTS });
    }
    return;
  }

  if (path === "/api/key" && method === "GET") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: "unauthenticated" });
    } else {
      sendJson(res, 200, { keys: scenario === "empty" ? [] : DEMO_KEYS });
    }
    return;
  }

  if (path === "/api/key" && method === "POST") {
    void readJsonBody(req).then((body) => {
      const now = Math.floor(Date.now() / 1000);
      sendJson(res, 201, {
        id: `key_demo_${now}`,
        name: typeof body.name === "string" ? body.name : "New Key",
        scopes: Array.isArray(body.scopes) ? body.scopes : [],
        status: "active",
        createdAt: now,
        expiresAt: now + 90 * 86400,
        token: "susu_key_mock_token_preview_only",
      });
    });
    return;
  }

  if (path.startsWith("/api/key/") && (method === "PATCH" || method === "DELETE")) {
    if (method === "DELETE") {
      sendJson(res, 200, {
        ...DEMO_KEYS[0],
        status: "revoked",
        revokedAt: Math.floor(Date.now() / 1000),
      });
      return;
    }
    void readJsonBody(req).then((body) => {
      sendJson(res, 200, {
        ...DEMO_KEYS[0],
        name: typeof body.name === "string" ? body.name : DEMO_KEYS[0]?.name,
      });
    });
    return;
  }

  if (path === "/api/pre-register" && method === "POST") {
    void readJsonBody(req).then((body) => {
      const code = typeof body.invitationCode === "string" ? body.invitationCode : "";
      if (code.endsWith("bad")) {
        sendJson(res, 400, { error: "invalid_invitation" });
      } else {
        sendJson(res, 200, { org: { name: "Acme Studio", role: "member" } });
      }
    });
    return;
  }

  sendJson(res, 404, { error: "not_found" });
}
