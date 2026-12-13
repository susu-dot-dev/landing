import { afterEach, describe, expect, rs, test } from "@rstest/core";
import {
  classifyConsentError,
  clearPendingRequest,
  fetchOAuthRequest,
  isNavigable,
  loadPendingRequest,
  PENDING_REQUEST_KEY,
  type PendingStore,
  savePendingRequest,
  submitConsent,
} from "./oauth";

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

afterEach(() => {
  rs.unstubAllGlobals();
});

test("classifyConsentError maps status and code", () => {
  expect(classifyConsentError(401, undefined)).toBe("unauthenticated");
  expect(classifyConsentError(503, undefined)).toBe("unavailable");
  expect(classifyConsentError(409, "agent_limit_reached")).toBe("agent_limit_reached");
  expect(classifyConsentError(409, "consent_replayed")).toBe("consent_replayed");
  expect(classifyConsentError(404, "agent_not_found")).toBe("agent_not_found");
  expect(classifyConsentError(400, "invalid_oauth_request")).toBe("invalid_request");
  expect(classifyConsentError(400, "invalid_consent")).toBe("invalid_consent");
  expect(classifyConsentError(400, "invalid_agent_name")).toBe("invalid_agent_name");
  expect(classifyConsentError(400, "invalid_picture")).toBe("invalid_picture");
  expect(classifyConsentError(404, "picture_not_found")).toBe("picture_not_found");
  expect(classifyConsentError(400, "invalid_scope")).toBe("invalid_scope");
  expect(classifyConsentError(400, "invalid_app_scopes")).toBe("invalid_app_scopes");
  expect(classifyConsentError(409, "other")).toBe("unknown");
  expect(classifyConsentError(400, undefined)).toBe("unknown");
});

test("isNavigable accepts only http(s) URLs", () => {
  expect(isNavigable("https://pages.example/cb?code=1")).toBe(true);
  expect(isNavigable("http://localhost:9894/cb")).toBe(true);
  expect(isNavigable("javascript:alert(1)")).toBe(false);
  expect(isNavigable("/relative")).toBe(false);
  expect(isNavigable(42)).toBe(false);
  expect(isNavigable(undefined)).toBe(false);
});

describe("submitConsent", () => {
  test("posts only {request, approve} with credentials when agent is omitted", async () => {
    const { calls, fetchFn } = fetcher(json(200, { redirect: "https://pages.example/cb?code=c" }));
    expect(await submitConsent("sealed", true, undefined, fetchFn)).toEqual({
      ok: true,
      redirect: "https://pages.example/cb?code=c",
    });
    expect(calls[0]?.url).toBe("/api/oauth/consent");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    // Exactly these members: an `agent` would be refused with 400 invalid_consent on first-party login.
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
      request: "sealed",
      approve: true,
    });
  });

  test("posts agent choice when attaching an existing agent or creating a new one", async () => {
    const existing = fetcher(json(200, { redirect: "http://localhost:5000/cb?code=1" }));
    expect(await submitConsent("sealed", true, { id: "agent-1" }, existing.fetchFn)).toEqual({
      ok: true,
      redirect: "http://localhost:5000/cb?code=1",
    });
    expect(JSON.parse(existing.calls[0]?.init?.body as string)).toEqual({
      request: "sealed",
      approve: true,
      agent: { id: "agent-1" },
    });

    const created = fetcher(json(200, { redirect: "http://localhost:5000/cb?code=2" }));
    expect(
      await submitConsent(
        "sealed",
        true,
        {
          new: {
            name: "Claude Code",
            picture: "sprite:courier",
            scopes: ["agent:read"],
            appScopes: ["pages:read", "pages:write"],
          },
        },
        created.fetchFn,
      ),
    ).toEqual({
      ok: true,
      redirect: "http://localhost:5000/cb?code=2",
    });
    expect(JSON.parse(created.calls[0]?.init?.body as string)).toEqual({
      request: "sealed",
      approve: true,
      agent: {
        new: {
          name: "Claude Code",
          picture: "sprite:courier",
          scopes: ["agent:read"],
          appScopes: ["pages:read", "pages:write"],
        },
      },
    });
  });

  test("a refusal sends approve: false", async () => {
    const { calls, fetchFn } = fetcher(
      json(200, { redirect: "https://pages.example/cb?error=access_denied" }),
    );
    const result = await submitConsent("sealed", false, undefined, fetchFn);
    expect(result.ok).toBe(true);
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
      request: "sealed",
      approve: false,
    });
  });

  test("an unusable redirect is unknown, never navigated to", async () => {
    expect(
      await submitConsent(
        "s",
        true,
        undefined,
        fetcher(json(200, { redirect: "javascript:x" })).fetchFn,
      ),
    ).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(await submitConsent("s", true, undefined, fetcher(json(200, null)).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
  });

  test("errors are classified from status and error.code", async () => {
    const err = (status: number, code?: string) =>
      submitConsent("s", true, undefined, fetcher(json(status, { error: { code } })).fetchFn);
    expect(await err(401, "unauthenticated")).toEqual({ ok: false, code: "unauthenticated" });
    expect(await err(409, "agent_limit_reached")).toEqual({
      ok: false,
      code: "agent_limit_reached",
    });
    expect(await err(404, "agent_not_found")).toEqual({ ok: false, code: "agent_not_found" });
    expect(await err(409, "consent_replayed")).toEqual({ ok: false, code: "consent_replayed" });
    expect(await err(400, "invalid_agent_name")).toEqual({
      ok: false,
      code: "invalid_agent_name",
    });
    expect(await err(400, "invalid_picture")).toEqual({
      ok: false,
      code: "invalid_picture",
    });
    expect(await err(404, "picture_not_found")).toEqual({
      ok: false,
      code: "picture_not_found",
    });
    expect(await err(400, "invalid_scope")).toEqual({ ok: false, code: "invalid_scope" });
    expect(await err(400, "invalid_app_scopes")).toEqual({
      ok: false,
      code: "invalid_app_scopes",
    });
    expect(await err(500)).toEqual({ ok: false, code: "unavailable" });
  });

  test("a non-JSON error body and a network failure never throw", async () => {
    expect(
      await submitConsent(
        "s",
        true,
        undefined,
        fetcher(new Response("nope", { status: 502 })).fetchFn,
      ),
    ).toEqual({
      ok: false,
      code: "unavailable",
    });
    expect(await submitConsent("s", true, undefined, fetcher("network").fetchFn)).toEqual({
      ok: false,
      code: "network",
    });
  });

  test("defaults to global fetch", async () => {
    const seen: string[] = [];
    rs.stubGlobal("fetch", async (url: string) => {
      seen.push(url);
      return json(200, { redirect: "https://p.example/cb" });
    });
    expect((await submitConsent("s", true)).ok).toBe(true);
    expect(seen).toEqual(["/api/oauth/consent"]);
  });
});

describe("fetchOAuthRequest", () => {
  test("reads full request view, escaping the request parameter", async () => {
    const { calls, fetchFn } = fetcher(
      json(200, {
        clientName: "Claude Code",
        clientHost: "claude.ai",
        clientId: "https://claude.ai/oauth/client.json",
        redirectHost: "localhost:51234",
        resource: "https://app.susu.dev/mcp",
        resourceName: "Susu Pages MCP",
        scopes: ["mcp:read", "mcp:write", "", 123],
        openid: true,
        expiresAt: 1700000600,
      }),
    );
    expect(await fetchOAuthRequest("a+b/c", fetchFn)).toEqual({
      clientName: "Claude Code",
      clientHost: "claude.ai",
      clientId: "https://claude.ai/oauth/client.json",
      redirectHost: "localhost:51234",
      resource: "https://app.susu.dev/mcp",
      resourceName: "Susu Pages MCP",
      scopes: ["mcp:read", "mcp:write"],
      openid: true,
      expiresAt: 1700000600,
    });
    expect(calls[0]?.url).toBe("/api/oauth/request?request=a%2Bb%2Fc");
  });

  test("missing or empty fields fall back cleanly", async () => {
    expect(await fetchOAuthRequest("s", fetcher(json(200, { clientName: "" })).fetchFn)).toEqual({
      clientName: null,
      clientHost: null,
      clientId: null,
      redirectHost: null,
      resource: null,
      resourceName: null,
      scopes: [],
      openid: false,
      expiresAt: null,
    });
  });

  test("any failure is null", async () => {
    expect(await fetchOAuthRequest("s", fetcher(json(400, {})).fetchFn)).toBeNull();
    expect(await fetchOAuthRequest("s", fetcher("network").fetchFn)).toBeNull();
  });

  test("defaults to global fetch", async () => {
    rs.stubGlobal("fetch", async () => json(200, { clientName: "Pages" }));
    expect((await fetchOAuthRequest("s"))?.clientName).toBe("Pages");
  });
});

describe("pending request storage", () => {
  const memory = (): PendingStore & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
      removeItem: (k) => void data.delete(k),
    };
  };
  const broken: PendingStore = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };

  test("round trips and clears", () => {
    const store = memory();
    expect(loadPendingRequest(store)).toBeNull();
    savePendingRequest("sealed", store);
    expect(store.data.get(PENDING_REQUEST_KEY)).toBe("sealed");
    expect(loadPendingRequest(store)).toBe("sealed");
    clearPendingRequest(store);
    expect(loadPendingRequest(store)).toBeNull();
  });

  test("a blocked store is tolerated", () => {
    savePendingRequest("sealed", broken);
    expect(loadPendingRequest(broken)).toBeNull();
    clearPendingRequest(broken);
  });

  test("defaults to sessionStorage, and survives it throwing on access", () => {
    savePendingRequest("sealed");
    expect(loadPendingRequest()).toBe("sealed");
    clearPendingRequest();
    expect(loadPendingRequest()).toBeNull();

    // Storage that throws on access (blocked cookies) leaves no store at all.
    const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      get() {
        throw new Error("denied");
      },
    });
    try {
      expect(loadPendingRequest()).toBeNull();
      savePendingRequest("x");
      clearPendingRequest();
    } finally {
      if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    }
  });

  test("a missing sessionStorage is tolerated", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: undefined });
    try {
      savePendingRequest("x");
      expect(loadPendingRequest()).toBeNull();
      clearPendingRequest();
    } finally {
      if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    }
  });
});
