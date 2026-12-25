import { afterEach, describe, expect, rs, test } from "@rstest/core";
import {
  ADMIN_KEY_SCOPES,
  type ApiKey,
  type CreatedApiKey,
  createKey,
  DEFAULT_ADMIN_KEY_SCOPE,
  DEFAULT_KEY_LIFETIME_DAYS,
  DEFAULT_KEY_SCOPE,
  DEFAULT_KEY_SCOPE_PRESET,
  isValidKeyName,
  isValidLifetimeDays,
  KEY_ERROR_MESSAGES,
  KEY_SCOPE_PRESETS,
  type KeyErrorCode,
  keyScopeLabel,
  listKeys,
  MAX_KEY_LIFETIME_DAYS,
  renameKey,
  revokeKey,
  USER_KEY_SCOPES,
} from "./keys";
import * as actualSeal from "./seal" with { rstest: "importActual" };

const sealMocks = rs.hoisted(() => ({
  generateSealingKey: rs.fn(),
}));

rs.mock("./seal", () => ({
  ...actualSeal,
  generateSealingKey: sealMocks.generateSealingKey,
}));

const MOCK_PUBLIC_KEY = "ASHaJ7IYYBhHNglN_rXB0chDuwP0kL8octnoxGMB1pA2";

function stubSealingKey(openResult: string | null = "susu_key_secret") {
  const open = rs.fn().mockResolvedValue(openResult);
  sealMocks.generateSealingKey.mockResolvedValue({ publicKey: MOCK_PUBLIC_KEY, open });
  return { open };
}

const json = (status: number, body?: unknown) => new Response(JSON.stringify(body), { status });

type Call = { url: string; init?: RequestInit };
const fetcher = (reply: Response | "network") => {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (reply === "network") throw new TypeError("offline");
    return reply;
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
};

const sampleKey = (overrides: Partial<ApiKey> = {}): ApiKey => ({
  id: "key_1",
  name: "CLI token",
  scopes: [DEFAULT_KEY_SCOPE],
  status: "active",
  expiresAt: 1_800_000_000,
  createdAt: 1_700_000_000,
  ...overrides,
});

afterEach(() => {
  rs.unstubAllGlobals();
  sealMocks.generateSealingKey.mockReset();
});

test("exports expected defaults, scopes, and error messages", () => {
  expect(DEFAULT_KEY_LIFETIME_DAYS).toBe(90);
  expect(MAX_KEY_LIFETIME_DAYS).toBe(365);
  expect(DEFAULT_KEY_SCOPE).toBe("default:user");
  expect(DEFAULT_ADMIN_KEY_SCOPE).toBe("default:admin");

  const expectedScopes = [
    "key:read",
    "key:create",
    "key:update",
    "key:revoke",
    "agent:read",
    "agent:create",
    "agent:update",
    "agent:revoke",
    "grant:read",
    "grant:revoke",
    "org:read",
    "sandbox:create",
    "org:update",
    "sandbox:revoke",
    "directory:read",
    "member:read",
    "member:update",
    "profile:read",
    "profile:update",
  ];
  expect(USER_KEY_SCOPES.map((s) => s.id)).toEqual(expectedScopes);
  for (const scope of USER_KEY_SCOPES) {
    expect(scope.label.length).toBeGreaterThan(0);
    expect(scope.description.length).toBeGreaterThan(0);
  }

  const expectedAdminScopes = [
    "invitation:read",
    "invitation:create",
    "invitation:update",
    "invitation:revoke",
    "user:read",
    "user:revoke",
  ];
  expect(ADMIN_KEY_SCOPES.map((s) => s.id)).toEqual(expectedAdminScopes);
  for (const scope of ADMIN_KEY_SCOPES) {
    expect(scope.label.length).toBeGreaterThan(0);
    expect(scope.description.length).toBeGreaterThan(0);
  }

  expect(DEFAULT_KEY_SCOPE_PRESET).toBe("standard");
  expect(KEY_SCOPE_PRESETS.map((p) => p.id)).toEqual(["standard", "read_only", "admin"]);
  expect(KEY_SCOPE_PRESETS[0]?.scopes).toEqual([DEFAULT_KEY_SCOPE]);
  expect(KEY_SCOPE_PRESETS[1]?.scopes).toEqual([
    "key:read",
    "agent:read",
    "grant:read",
    "org:read",
    "directory:read",
    "member:read",
    "profile:read",
  ]);
  expect(KEY_SCOPE_PRESETS[2]?.scopes).toEqual([DEFAULT_ADMIN_KEY_SCOPE]);
  for (const preset of KEY_SCOPE_PRESETS) {
    expect(preset.label.length).toBeGreaterThan(0);
    expect(preset.description.length).toBeGreaterThan(0);
  }

  const codes: KeyErrorCode[] = [
    "unauthenticated",
    "key_not_found",
    "key_limit_reached",
    "key_inactive",
    "key_issue_failed",
    "invalid_key_name",
    "invalid_key_lifetime",
    "invalid_scope",
    "unavailable",
    "network",
    "unknown",
  ];
  for (const code of codes) {
    expect(KEY_ERROR_MESSAGES[code].length).toBeGreaterThan(0);
  }
});

test("isValidKeyName checks trimmed length and rejects ASCII control characters", () => {
  expect(isValidKeyName("Deploy key")).toBe(true);
  expect(isValidKeyName("  a  ")).toBe(true);
  expect(isValidKeyName("x".repeat(256))).toBe(true);

  expect(isValidKeyName("")).toBe(false);
  expect(isValidKeyName("   ")).toBe(false);
  expect(isValidKeyName("x".repeat(257))).toBe(false);
  expect(isValidKeyName("bad\u0000name")).toBe(false);
  expect(isValidKeyName("bad\nname")).toBe(false);
  expect(isValidKeyName("bad\u007fname")).toBe(false);
});

test("isValidLifetimeDays accepts integers from 1 to MAX_KEY_LIFETIME_DAYS", () => {
  expect(isValidLifetimeDays(1)).toBe(true);
  expect(isValidLifetimeDays(90)).toBe(true);
  expect(isValidLifetimeDays(365)).toBe(true);

  expect(isValidLifetimeDays(0)).toBe(false);
  expect(isValidLifetimeDays(-1)).toBe(false);
  expect(isValidLifetimeDays(366)).toBe(false);
  expect(isValidLifetimeDays(30.5)).toBe(false);
  expect(isValidLifetimeDays(Number.NaN)).toBe(false);
});

describe("listKeys", () => {
  test("requests GET /api/key without query params when omitted and returns keys", async () => {
    const keys = [sampleKey()];
    const { calls, fetchFn } = fetcher(json(200, { keys }));
    expect(await listKeys(undefined, fetchFn)).toEqual({ ok: true, data: { keys } });
    expect(calls[0]?.url).toBe("/api/key");
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.credentials).toBe("include");
  });

  test("appends limit and cursor query params and returns next cursor when present", async () => {
    const keys = [sampleKey()];
    const { calls, fetchFn } = fetcher(json(200, { keys, next: "cur_2" }));
    expect(await listKeys({ limit: 20, cursor: "cur_1" }, fetchFn)).toEqual({
      ok: true,
      data: { keys, next: "cur_2" },
    });
    expect(calls[0]?.url).toBe("/api/key?limit=20&cursor=cur_1");
  });

  test("returns unknown on malformed 200 payload", async () => {
    expect(await listKeys(undefined, fetcher(json(200, null)).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(await listKeys(undefined, fetcher(json(200, { keys: "nope" })).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
  });

  test("classifies errors and defaults to global fetch", async () => {
    expect(await listKeys(undefined, fetcher(json(401, {})).fetchFn)).toEqual({
      ok: false,
      code: "unauthenticated",
    });
    expect(await listKeys(undefined, fetcher("network").fetchFn)).toEqual({
      ok: false,
      code: "network",
    });

    const seen: string[] = [];
    rs.stubGlobal("fetch", async (url: string) => {
      seen.push(url);
      return json(200, { keys: [] });
    });
    expect(await listKeys()).toEqual({ ok: true, data: { keys: [] } });
    expect(seen).toEqual(["/api/key"]);
  });
});

describe("createKey", () => {
  test("posts name, publicKey, optional scopes, and optional lifetimeDays and opens sealed token", async () => {
    const { open } = stubSealingKey("susu_key_secret");
    const created: CreatedApiKey = { ...sampleKey(), token: "susu_key_secret" };
    const { calls, fetchFn } = fetcher(json(201, { ...sampleKey(), sealed: "sealed_blob" }));
    expect(
      await createKey({ name: "  CI deploy  ", scopes: ["key:read"], lifetimeDays: 30 }, fetchFn),
    ).toEqual({ ok: true, data: created });

    expect(calls[0]?.url).toBe("/api/key");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
      name: "CI deploy",
      publicKey: MOCK_PUBLIC_KEY,
      scopes: ["key:read"],
      lifetimeDays: 30,
    });
    expect(open).toHaveBeenCalledWith("sealed_blob");
  });

  test("omits optional fields when not provided, validates 201 payload, and fails on sealing errors", async () => {
    stubSealingKey("susu_key_secret");
    const created: CreatedApiKey = { ...sampleKey(), token: "susu_key_secret" };
    const { calls, fetchFn } = fetcher(json(201, { ...sampleKey(), sealed: "sealed_blob" }));
    expect(await createKey({ name: "Minimal" }, fetchFn)).toEqual({ ok: true, data: created });
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
      name: "Minimal",
      publicKey: MOCK_PUBLIC_KEY,
    });

    expect(await createKey({ name: "Bad" }, fetcher(json(201, { id: "k1" })).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });

    sealMocks.generateSealingKey.mockResolvedValueOnce(null);
    expect(await createKey({ name: "NoCrypto" }, fetchFn)).toEqual({
      ok: false,
      code: "key_issue_failed",
    });

    stubSealingKey(null);
    expect(
      await createKey(
        { name: "BadSeal" },
        fetcher(json(201, { ...sampleKey(), sealed: "corrupt" })).fetchFn,
      ),
    ).toEqual({ ok: false, code: "key_issue_failed" });
  });

  test("classifies server errors from nested error.code or top-level code", async () => {
    stubSealingKey("tok");
    const err = (status: number, body: unknown) =>
      createKey({ name: "Test" }, fetcher(json(status, body)).fetchFn);

    expect(await err(403, { error: { code: "unauthenticated" } })).toEqual({
      ok: false,
      code: "unauthenticated",
    });
    expect(await err(409, { error: { code: "key_limit_reached" } })).toEqual({
      ok: false,
      code: "key_limit_reached",
    });
    expect(await err(500, { error: { code: "key_issue_failed" } })).toEqual({
      ok: false,
      code: "key_issue_failed",
    });
    expect(await err(400, { code: "invalid_key_name" })).toEqual({
      ok: false,
      code: "invalid_key_name",
    });
    expect(await err(400, { code: "invalid_key_lifetime" })).toEqual({
      ok: false,
      code: "invalid_key_lifetime",
    });
    expect(await err(400, { code: "invalid_scope" })).toEqual({
      ok: false,
      code: "invalid_scope",
    });
    expect(await err(400, { error: { code: "public_key_required" } })).toEqual({
      ok: false,
      code: "public_key_required",
    });
    expect(await err(400, { error: { code: "invalid_public_key" } })).toEqual({
      ok: false,
      code: "invalid_public_key",
    });
    expect(await err(503, {})).toEqual({ ok: false, code: "unavailable" });
    expect(await err(400, { error: { code: "something_else" } })).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(await err(400, null)).toEqual({ ok: false, code: "unknown" });
    expect(
      await createKey({ name: "Test" }, fetcher(new Response("oops", { status: 502 })).fetchFn),
    ).toEqual({ ok: false, code: "unavailable" });
    expect(await createKey({ name: "Test" }, fetcher("network").fetchFn)).toEqual({
      ok: false,
      code: "network",
    });
    expect(
      await createKey(
        { name: "Test" },
        fetcher(json(403, { error: { code: "approval_needed", data: { approvalId: "apr_k1" } } }))
          .fetchFn,
      ),
    ).toEqual({
      ok: false,
      code: "approval_needed",
      approvalId: "apr_k1",
    });

    rs.stubGlobal("fetch", async () => json(201, { ...sampleKey(), sealed: "sealed_tok" }));
    expect((await createKey({ name: "Global" })).ok).toBe(true);
    expect(keyScopeLabel("key:read")).toBe("Read API keys");
    expect(keyScopeLabel("custom:scope")).toBe("custom:scope");
  });
});

describe("renameKey", () => {
  test("sends PATCH /api/key/{id} with encoded id and trimmed name", async () => {
    const updated = sampleKey({ name: "Renamed" });
    const { calls, fetchFn } = fetcher(json(200, updated));
    expect(await renameKey("key/1", "  Renamed  ", fetchFn)).toEqual({ ok: true, data: updated });
    expect(calls[0]?.url).toBe("/api/key/key%2F1");
    expect(calls[0]?.init?.method).toBe("PATCH");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({ name: "Renamed" });
  });

  test("handles malformed 200, errors, and default global fetch", async () => {
    expect(await renameKey("k1", "New", fetcher(json(200, {})).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(
      await renameKey(
        "k1",
        "New",
        fetcher(json(404, { error: { code: "key_not_found" } })).fetchFn,
      ),
    ).toEqual({ ok: false, code: "key_not_found" });
    expect(
      await renameKey("k1", "New", fetcher(json(409, { error: { code: "key_inactive" } })).fetchFn),
    ).toEqual({ ok: false, code: "key_inactive" });
    expect(await renameKey("k1", "New", fetcher("network").fetchFn)).toEqual({
      ok: false,
      code: "network",
    });

    rs.stubGlobal("fetch", async () => json(200, sampleKey({ name: "Global" })));
    expect((await renameKey("k1", "Global")).ok).toBe(true);
  });
});

describe("revokeKey", () => {
  test("sends DELETE /api/key/{id} with encoded id", async () => {
    const revoked = sampleKey({ status: "revoked", revokedAt: 1_750_000_000 });
    const { calls, fetchFn } = fetcher(json(200, revoked));
    expect(await revokeKey("key/1", fetchFn)).toEqual({ ok: true, data: revoked });
    expect(calls[0]?.url).toBe("/api/key/key%2F1");
    expect(calls[0]?.init?.method).toBe("DELETE");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
  });

  test("handles malformed 200, errors, and default global fetch", async () => {
    expect(await revokeKey("k1", fetcher(json(200, null)).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(
      await revokeKey("k1", fetcher(json(409, { error: { code: "key_inactive" } })).fetchFn),
    ).toEqual({ ok: false, code: "key_inactive" });
    expect(await revokeKey("k1", fetcher("network").fetchFn)).toEqual({
      ok: false,
      code: "network",
    });

    rs.stubGlobal("fetch", async () => json(200, sampleKey({ status: "revoked" })));
    expect((await revokeKey("k1")).ok).toBe(true);
  });
});
