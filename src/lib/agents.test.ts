import { afterEach, describe, expect, rs, test } from "@rstest/core";
import {
  AGENT_PERMISSIONS,
  AGENT_SCOPES,
  AGENT_SPRITES,
  type Agent,
  APP_SCOPES,
  combineAgentPermissions,
  createAgent,
  getAgent,
  isSelectableConsentAgent,
  isSootVariant,
  isValidAgentName,
  listAgents,
  listAllAgents,
  matchesAgentQuery,
  missingRequestedPermissions,
  permissionLabel,
  READ_ONLY_AGENT_PERMISSIONS,
  renameAgent,
  resolveStandardPermissions,
  revokeAgent,
  STANDARD_AGENT_PERMISSIONS,
  splitAgentPermissions,
} from "./agents";

const json = (status: number, body?: unknown) => new Response(JSON.stringify(body), { status });

type Call = { url: string; init?: RequestInit };
const fetcher = (...replies: Array<Response | "network">) => {
  const calls: Call[] = [];
  let index = 0;
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const reply = replies[Math.min(index++, replies.length - 1)];
    if (reply === "network") throw new TypeError("offline");
    return reply;
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
};

const rawAgent = (overrides: Record<string, unknown> = {}) => ({
  id: "agent-1",
  name: "Claude Code",
  scopes: ["agent:read"],
  appScopes: ["pages:read", "pages:write"],
  status: "active",
  createdAt: 1700000000,
  labels: ["cli"],
  picture: "sprite:cape",
  ...overrides,
});

afterEach(() => {
  rs.unstubAllGlobals();
});

test("sprite and unified permission catalogs contain the expected defaults", () => {
  expect(AGENT_SPRITES.map((s) => s.id)).toEqual([
    "courier",
    "blazer",
    "cape",
    "coat",
    "nehru",
    "sari",
  ]);
  expect(isSootVariant("courier")).toBe(true);
  expect(isSootVariant("unknown")).toBe(false);
  expect(isSootVariant(42)).toBe(false);

  const authIds = new Set(AGENT_SCOPES.map((s) => s.id));
  expect(authIds.has("member:revoke")).toBe(true);
  expect(authIds.has("directory:read")).toBe(true);
  for (const adminScope of [
    "invitation:read",
    "invitation:create",
    "invitation:update",
    "invitation:revoke",
    "user:read",
    "user:revoke",
  ]) {
    expect(authIds.has(adminScope)).toBe(true);
  }

  expect(APP_SCOPES.map((s) => s.id)).toEqual([
    "pages:read",
    "pages:write",
    "pages:share",
    "pages:policy",
    "mcp:read",
    "mcp:write",
  ]);

  const allIds = new Set(AGENT_PERMISSIONS.map((p) => p.id));
  for (const id of [...STANDARD_AGENT_PERMISSIONS, ...READ_ONLY_AGENT_PERMISSIONS]) {
    expect(allIds.has(id)).toBe(true);
  }
  for (const permission of AGENT_PERMISSIONS) {
    expect(permission.shortLabel).toBeTruthy();
    expect(permissionLabel(permission.id)).toBe(permission.shortLabel);
  }
});

test("permission helpers partition, combine, label, and diff permissions", () => {
  expect(
    splitAgentPermissions([
      "pages:read",
      "sandbox:create",
      "invitation:revoke",
      "mcp:write",
      "unknown",
    ]),
  ).toEqual({
    scopes: ["sandbox:create", "invitation:revoke"],
    appScopes: ["pages:read", "mcp:write"],
  });

  expect(
    combineAgentPermissions({
      scopes: ["agent:read", "pages:read"],
      appScopes: ["pages:read", "mcp:read"],
    }),
  ).toEqual(["pages:read", "mcp:read", "agent:read"]);

  expect(permissionLabel("pages:write")).toBe("Edit pages");
  expect(permissionLabel("profile")).toBe("Profile info");
  expect(permissionLabel("custom:scope")).toBe("custom:scope");

  expect(
    missingRequestedPermissions({ scopes: ["agent:read"], appScopes: ["pages:read"] }, [
      "pages:read",
      "pages:write",
      "profile",
      "pages:write",
    ]),
  ).toEqual(["pages:write"]);

  expect(resolveStandardPermissions(["pages:share", "profile"])).toContain("pages:share");
  expect(resolveStandardPermissions(["pages:share", "profile"])).not.toContain("profile");
  expect(resolveStandardPermissions(["pages:policy"])).not.toContain("pages:policy");
  expect(resolveStandardPermissions(["key:create", "member:revoke", "grant:revoke"])).not.toContain(
    "key:create",
  );
  expect(resolveStandardPermissions(["key:create", "member:revoke", "grant:revoke"])).not.toContain(
    "member:revoke",
  );
  expect(
    resolveStandardPermissions([
      "key:create",
      "member:revoke",
      "grant:revoke",
      "invitation:revoke",
    ]),
  ).not.toContain("grant:revoke");
  expect(
    resolveStandardPermissions([
      "key:create",
      "member:revoke",
      "grant:revoke",
      "invitation:revoke",
    ]),
  ).not.toContain("invitation:revoke");
});

test("isValidAgentName enforces 1..256 chars and rejects control characters", () => {
  expect(isValidAgentName("Claude Code")).toBe(true);
  expect(isValidAgentName("  a  ")).toBe(true);
  expect(isValidAgentName("")).toBe(false);
  expect(isValidAgentName("   ")).toBe(false);
  expect(isValidAgentName("a".repeat(256))).toBe(true);
  expect(isValidAgentName("a".repeat(257))).toBe(false);
  expect(isValidAgentName("bad\nname")).toBe(false);
  expect(isValidAgentName("bad\u007fname")).toBe(false);
});

test("isSelectableConsentAgent keeps only active non-sandbox agents", () => {
  const base: Agent = {
    id: "a1",
    name: "Worker",
    scopes: [],
    appScopes: [],
    status: "active",
    createdAt: 1,
    labels: [],
  };
  expect(isSelectableConsentAgent(base)).toBe(true);
  expect(isSelectableConsentAgent({ ...base, status: "revoked" })).toBe(false);
  expect(isSelectableConsentAgent({ ...base, sandboxId: "sb-1" })).toBe(false);
});

describe("getAgent", () => {
  test("fetches and parses a single agent and handles errors and malformed payloads", async () => {
    const { calls, fetchFn } = fetcher(json(200, rawAgent()));
    const result = await getAgent("ag/1", fetchFn);
    expect(calls[0]?.url).toBe("/api/agent/ag%2F1");
    expect(calls[0]?.init?.method).toBe("GET");
    expect(result).toEqual({
      ok: true,
      data: {
        id: "agent-1",
        name: "Claude Code",
        scopes: ["agent:read"],
        appScopes: ["pages:read", "pages:write"],
        status: "active",
        createdAt: 1700000000,
        labels: ["cli"],
        picture: "sprite:cape",
      },
    });
    expect(
      await getAgent("ag-1", fetcher(json(404, { error: { code: "agent_not_found" } })).fetchFn),
    ).toEqual({
      ok: false,
      code: "agent_not_found",
    });
    expect(await getAgent("ag-1", fetcher(json(200, null)).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(await getAgent("ag-1")).toEqual({ ok: false, code: "network" });
  });
});

describe("listAgents", () => {
  test("parses agents with optional fields and query parameters", async () => {
    const { calls, fetchFn } = fetcher(
      json(200, {
        agents: [
          rawAgent(),
          rawAgent({
            id: "agent-2",
            appScopes: [],
            status: "revoked",
            revokedAt: 1700000100,
            sandboxId: "sb-1",
            labels: ["ok", 123],
            picture: "monogram:indigo:AG",
          }),
          rawAgent({
            id: "agent-3",
            labels: "not-an-array",
            picture: null,
          }),
        ],
        next: "cursor-2",
      }),
    );

    const result = await listAgents({ cursor: "c1", limit: 10 }, fetchFn);
    expect(calls[0]?.url).toBe("/api/agent?cursor=c1&limit=10");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(result).toEqual({
      ok: true,
      data: {
        agents: [
          {
            id: "agent-1",
            name: "Claude Code",
            scopes: ["agent:read"],
            appScopes: ["pages:read", "pages:write"],
            status: "active",
            createdAt: 1700000000,
            labels: ["cli"],
            picture: "sprite:cape",
          },
          {
            id: "agent-2",
            name: "Claude Code",
            scopes: ["agent:read"],
            appScopes: [],
            status: "revoked",
            revokedAt: 1700000100,
            createdAt: 1700000000,
            labels: ["ok"],
            sandboxId: "sb-1",
            picture: "monogram:indigo:AG",
          },
          {
            id: "agent-3",
            name: "Claude Code",
            scopes: ["agent:read"],
            appScopes: ["pages:read", "pages:write"],
            status: "active",
            createdAt: 1700000000,
            labels: [],
          },
        ],
        next: "cursor-2",
      },
    });
  });

  test("omits query string and empty next cursor", async () => {
    const { calls, fetchFn } = fetcher(json(200, { agents: [], next: "" }));
    expect(await listAgents(undefined, fetchFn)).toEqual({ ok: true, data: { agents: [] } });
    expect(calls[0]?.url).toBe("/api/agent");
  });

  test("classifies HTTP, network, and malformed payloads", async () => {
    expect(await listAgents(undefined, fetcher("network").fetchFn)).toEqual({
      ok: false,
      code: "network",
    });
    expect(await listAgents(undefined, fetcher(json(401, {})).fetchFn)).toEqual({
      ok: false,
      code: "unauthenticated",
    });
    expect(
      await listAgents(undefined, fetcher(new Response("err", { status: 503 })).fetchFn),
    ).toEqual({
      ok: false,
      code: "unavailable",
    });
    expect(await listAgents(undefined, fetcher(json(400, {})).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(await listAgents(undefined, fetcher(json(200, null)).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(await listAgents(undefined, fetcher(json(200, { agents: [null] })).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(
      await listAgents(
        undefined,
        fetcher(json(200, { agents: [rawAgent({ status: "bad" })] })).fetchFn,
      ),
    ).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(
      await listAgents(
        undefined,
        fetcher(json(200, { agents: [rawAgent({ appScopes: "bad" })] })).fetchFn,
      ),
    ).toEqual({
      ok: false,
      code: "unknown",
    });
  });

  test("defaults to global fetch", async () => {
    rs.stubGlobal("fetch", async () => json(200, { agents: [] }));
    expect(await listAgents()).toEqual({ ok: true, data: { agents: [] } });
  });
});

describe("listAllAgents", () => {
  test("follows pagination cursors until exhausted", async () => {
    const { calls, fetchFn } = fetcher(
      json(200, { agents: [rawAgent({ id: "a1" })], next: "cur-2" }),
      json(200, { agents: [rawAgent({ id: "a2" })] }),
    );
    const result = await listAllAgents(fetchFn);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.map((a) => a.id)).toEqual(["a1", "a2"]);
    }
    expect(calls.map((c) => c.url)).toEqual(["/api/agent", "/api/agent?cursor=cur-2"]);
  });

  test("stops on error and returns it", async () => {
    const { fetchFn } = fetcher(json(401, {}));
    expect(await listAllAgents(fetchFn)).toEqual({ ok: false, code: "unauthenticated" });
  });

  test("defaults to global fetch", async () => {
    rs.stubGlobal("fetch", async () => json(200, { agents: [rawAgent({ id: "a1" })] }));
    const result = await listAllAgents();
    expect(result.ok).toBe(true);
  });
});

describe("createAgent, renameAgent, and revokeAgent", () => {
  const rawCreated = {
    agent: rawAgent({ id: "a-new", name: "Docs Bot" }),
    key: {
      id: "k-1",
      token: "susu_agent_secret",
      scopes: ["agent:read"],
      expiresAt: 1800000000,
    },
  };

  test("createAgent sends POST /api/agent with optional fields and parses response", async () => {
    const { calls, fetchFn } = fetcher(json(201, rawCreated));
    const result = await createAgent(
      {
        name: "  Docs Bot  ",
        scopes: ["agent:read"],
        appScopes: ["pages:read"],
        picture: "sprite:cape",
        sandboxId: "sbx-1",
      },
      fetchFn,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.agent.name).toBe("Docs Bot");
      expect(result.data.key.token).toBe("susu_agent_secret");
    }
    expect(calls[0]?.url).toBe("/api/agent");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
      name: "Docs Bot",
      scopes: ["agent:read"],
      appScopes: ["pages:read"],
      picture: "sprite:cape",
      sandboxId: "sbx-1",
    });
  });

  test("createAgent handles minimal input, server error codes, malformed payloads, and global fetch", async () => {
    expect(
      await createAgent(
        { name: "Min" },
        fetcher(json(409, { error: { code: "agent_limit_reached" } })).fetchFn,
      ),
    ).toEqual({ ok: false, code: "agent_limit_reached" });
    expect(
      await createAgent(
        { name: "Min" },
        fetcher(json(400, { code: "invalid_agent_name" })).fetchFn,
      ),
    ).toEqual({ ok: false, code: "invalid_agent_name" });
    expect(
      await createAgent(
        { name: "Min" },
        fetcher(json(404, { error: { code: "sandbox_not_found" } })).fetchFn,
      ),
    ).toEqual({ ok: false, code: "sandbox_not_found" });
    expect(await createAgent({ name: "Min" }, fetcher(json(201, "not-obj")).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(
      await createAgent(
        { name: "Min" },
        fetcher(json(201, { agent: rawAgent(), key: null })).fetchFn,
      ),
    ).toEqual({ ok: false, code: "unknown" });
    expect(
      await createAgent(
        { name: "Min" },
        fetcher(
          json(201, { agent: rawAgent(), key: { id: "k", token: 123, scopes: [], expiresAt: 1 } }),
        ).fetchFn,
      ),
    ).toEqual({ ok: false, code: "unknown" });
    expect(
      await createAgent(
        { name: "Min" },
        fetcher(json(403, { error: { code: "approval_needed", data: { approvalId: "apr_a1" } } }))
          .fetchFn,
      ),
    ).toEqual({
      ok: false,
      code: "approval_needed",
      approvalId: "apr_a1",
    });

    rs.stubGlobal("fetch", async () => json(201, rawCreated));
    expect((await createAgent({ name: "Global" })).ok).toBe(true);
  });

  test("renameAgent sends PATCH /api/agent/{id} and handles errors and malformed payloads", async () => {
    const { calls, fetchFn } = fetcher(json(200, rawAgent({ name: "Renamed" })));
    const result = await renameAgent("ag/1", "  Renamed  ", fetchFn);
    expect(result.ok).toBe(true);
    expect(calls[0]?.url).toBe("/api/agent/ag%2F1");
    expect(calls[0]?.init?.method).toBe("PATCH");
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({ name: "Renamed" });

    expect(
      await renameAgent(
        "ag-1",
        "X",
        fetcher(json(409, { error: { code: "agent_revoked" } })).fetchFn,
      ),
    ).toEqual({ ok: false, code: "agent_revoked" });
    expect(await renameAgent("ag-1", "X", fetcher(json(200, {})).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(await renameAgent("ag-1", "X", fetcher("network").fetchFn)).toEqual({
      ok: false,
      code: "network",
    });

    rs.stubGlobal("fetch", async () => json(200, rawAgent({ name: "Global" })));
    expect((await renameAgent("ag-1", "Global")).ok).toBe(true);
  });

  test("revokeAgent sends DELETE /api/agent/{id} and handles errors and malformed payloads", async () => {
    const { calls, fetchFn } = fetcher(
      json(200, rawAgent({ status: "revoked", revokedAt: 1700005000 })),
    );
    const result = await revokeAgent("ag-1", fetchFn);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.status).toBe("revoked");
    expect(calls[0]?.url).toBe("/api/agent/ag-1");
    expect(calls[0]?.init?.method).toBe("DELETE");

    expect(
      await revokeAgent("ag-1", fetcher(json(404, { error: { code: "agent_not_found" } })).fetchFn),
    ).toEqual({ ok: false, code: "agent_not_found" });
    expect(await revokeAgent("ag-1", fetcher(json(200, null)).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });

    rs.stubGlobal("fetch", async () => json(200, rawAgent({ status: "revoked" })));
    expect((await revokeAgent("ag-1")).ok).toBe(true);
  });

  test("matchesAgentQuery matches case-insensitively across name, scopes, appScopes, and labels", () => {
    const agent: Pick<Agent, "name" | "scopes" | "appScopes" | "labels"> = {
      name: "Claude Code",
      scopes: ["agent:read"],
      appScopes: ["pages:write"],
      labels: ["cli-runner"],
    };
    expect(matchesAgentQuery(agent, "claude")).toBe(true);
    expect(matchesAgentQuery(agent, "AGENT:READ")).toBe(true);
    expect(matchesAgentQuery(agent, "pages:write")).toBe(true);
    expect(matchesAgentQuery(agent, "RUNNER")).toBe(true);
    expect(matchesAgentQuery(agent, "nonexistent")).toBe(false);
  });

  test("updateAgentPicture handles descriptors, null clear, approvals, and errors", async () => {
    const { updateAgent, updateAgentPicture } = await import("./agents");

    const okPatch = fetcher(json(200, rawAgent({ picture: "monogram:moss:AB" })));
    const patchRes = await updateAgentPicture("ag-1", "monogram:moss:AB", okPatch.fetchFn);
    expect(patchRes.ok).toBe(true);
    if (patchRes.ok) expect(patchRes.data.picture).toBe("monogram:moss:AB");

    const okClear = fetcher(json(200, rawAgent()));
    expect((await updateAgentPicture("ag-1", null, okClear.fetchFn)).ok).toBe(true);

    expect(await updateAgentPicture("ag-1", "bad", fetcher(json(200, null)).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(
      await updateAgentPicture(
        "ag-1",
        "sprite:courier",
        fetcher(json(400, { error: { code: "invalid_picture" } })).fetchFn,
      ),
    ).toEqual({ ok: false, code: "invalid_picture" });
    expect(
      await updateAgentPicture(
        "ag-1",
        "picture:missing",
        fetcher(json(404, { error: { code: "picture_not_found" } })).fetchFn,
      ),
    ).toEqual({ ok: false, code: "picture_not_found" });

    const approvalNeed = fetcher(
      json(403, { error: { code: "approval_needed", data: { approvalId: "apr-1" } } }),
    );
    expect(await updateAgentPicture("ag-1", null, approvalNeed.fetchFn)).toEqual({
      ok: false,
      code: "approval_needed",
      approvalId: "apr-1",
    });

    rs.stubGlobal("fetch", async () => json(200, rawAgent({ picture: "sprite:courier" })));
    expect((await updateAgent("ag-1", { name: "Global" })).ok).toBe(true);
    expect((await updateAgentPicture("ag-1", "sprite:courier")).ok).toBe(true);
  });
});
