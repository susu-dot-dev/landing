import { afterEach, describe, expect, rs, test } from "@rstest/core";
import {
  AGENT_SCOPES,
  AGENT_SPRITES,
  type Agent,
  isSelectableConsentAgent,
  isSootVariant,
  isValidAgentName,
  listAgents,
  listAllAgents,
  STANDARD_AGENT_SCOPES,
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
  status: "active",
  createdAt: 1700000000,
  labels: ["cli"],
  profile: { sprite: "cape" },
  ...overrides,
});

afterEach(() => {
  rs.unstubAllGlobals();
});

test("sprite and scope catalogs contain the expected defaults", () => {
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

  const ids = new Set(AGENT_SCOPES.map((s) => s.id));
  expect(ids.has("member:revoke")).toBe(true);
  expect(ids.has("user:read")).toBe(false);
  for (const scope of STANDARD_AGENT_SCOPES) {
    expect(ids.has(scope)).toBe(true);
  }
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

test("isSelectableConsentAgent keeps only active non-first-party non-sandbox agents", () => {
  const base: Agent = {
    id: "a1",
    name: "Worker",
    scopes: [],
    status: "active",
    createdAt: 1,
    labels: [],
    profile: {},
  };
  expect(isSelectableConsentAgent(base)).toBe(true);
  expect(isSelectableConsentAgent({ ...base, status: "revoked" })).toBe(false);
  expect(isSelectableConsentAgent({ ...base, firstParty: true })).toBe(false);
  expect(isSelectableConsentAgent({ ...base, sandboxId: "sb-1" })).toBe(false);
});

describe("listAgents", () => {
  test("parses agents with optional fields and query parameters", async () => {
    const { calls, fetchFn } = fetcher(
      json(200, {
        agents: [
          rawAgent(),
          rawAgent({
            id: "agent-2",
            status: "revoked",
            revokedAt: 1700000100,
            sandboxId: "sb-1",
            firstParty: true,
            labels: ["ok", 123],
            profile: { sprite: "not-a-sprite" },
          }),
          rawAgent({
            id: "agent-3",
            labels: "not-an-array",
            profile: null,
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
            status: "active",
            createdAt: 1700000000,
            labels: ["cli"],
            profile: { sprite: "cape" },
          },
          {
            id: "agent-2",
            name: "Claude Code",
            scopes: ["agent:read"],
            status: "revoked",
            revokedAt: 1700000100,
            createdAt: 1700000000,
            labels: ["ok"],
            sandboxId: "sb-1",
            firstParty: true,
            profile: {},
          },
          {
            id: "agent-3",
            name: "Claude Code",
            scopes: ["agent:read"],
            status: "active",
            createdAt: 1700000000,
            labels: [],
            profile: {},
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
