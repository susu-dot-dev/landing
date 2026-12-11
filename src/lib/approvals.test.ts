import { afterEach, describe, expect, rs, test } from "@rstest/core";
import {
  approveApproval,
  classifyApprovalError,
  extractApprovalNeededId,
  fetchApproval,
  parseApproval,
  rejectApproval,
  runWithApproval,
} from "./approvals";
import type { LoginCredentialsApi } from "./login";
import { APPROVAL_ERROR_MESSAGES, profileActionErrorMessage } from "./passkeyMessages";

const json = (status: number, body?: unknown) => new Response(JSON.stringify(body), { status });

const statics = { parseRequestOptionsFromJSON: (o: unknown) => o as never };
const credential = {
  type: "public-key",
  toJSON: () => ({ id: "cred-1", type: "public-key" }),
} as unknown as Credential;

const credentials = (result: Credential | null | Error = credential): LoginCredentialsApi => ({
  get: async () => {
    if (result instanceof Error) throw result;
    return result;
  },
});

type Call = { url: string; init?: RequestInit };
const fetcher = (replies: Array<Response | "network">) => {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const reply = replies.shift();
    if (reply === "network" || reply === undefined) throw new TypeError("offline");
    return reply;
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
};

const VALID_PENDING = {
  id: "apr_1",
  route: "DELETE /api/user/{id}",
  status: "pending",
  level: "platform_admin",
  target: { kind: "platform" },
  details: { userId: "u_1" },
  requester: {
    credentialKind: "api_key",
    credentialId: "key_1",
    agentId: "ag_1",
    ip: "203.0.113.7",
    userAgent: "susu-cli/1",
    country: "US",
  },
  publicKey: "pub_123",
  createdAt: 1700000000,
  expiresAt: 1700000600,
};

const VALID_APPROVED = {
  ...VALID_PENDING,
  status: "approved",
  approvedAt: 1700000060,
  approver: {
    ip: "198.51.100.9",
    userAgent: "browser/1",
    country: "DE",
  },
};

afterEach(() => {
  rs.restoreAllMocks();
});

describe("classifyApprovalError", () => {
  test("maps HTTP statuses and authsu error codes", () => {
    expect(classifyApprovalError(401, "unauthenticated")).toBe("unauthenticated");
    expect(classifyApprovalError(500, "approval_challenge_failed")).toBe("unavailable");
    expect(classifyApprovalError(503, undefined)).toBe("unavailable");
    expect(classifyApprovalError(404, "approval_not_found")).toBe("approval_not_found");
    expect(classifyApprovalError(404, undefined)).toBe("approval_not_found");
    expect(classifyApprovalError(409, "approval_decided")).toBe("approval_decided");
    expect(classifyApprovalError(409, undefined)).toBe("approval_decided");
    expect(classifyApprovalError(403, "invalid_approval_proof")).toBe("invalid_approval_proof");
    expect(classifyApprovalError(403, "admin_required")).toBe("forbidden");
    expect(classifyApprovalError(400, "invalid_id")).toBe("invalid_id");
    expect(classifyApprovalError(400, "other")).toBe("unknown");
  });
});

describe("parseApproval", () => {
  test("parses full pending and approved payloads", () => {
    expect(parseApproval(VALID_PENDING)).toEqual(VALID_PENDING);
    expect(parseApproval(VALID_APPROVED)).toEqual(VALID_APPROVED);
    expect(parseApproval({ ...VALID_APPROVED, approver: {} })).toEqual({
      ...VALID_APPROVED,
      approver: {},
    });
  });

  test("omits empty optional strings and non-object approvers", () => {
    const minimal = {
      id: "apr_2",
      route: "POST /api/invitation",
      status: "pending",
      level: "platform_admin",
      target: { kind: "platform", id: "" },
      details: {},
      requester: {
        credentialKind: "session",
        credentialId: "sess_1",
        ip: "",
        userAgent: "",
        country: "",
        agentId: "",
      },
      approver: "not-an-object",
      publicKey: "",
      createdAt: 100,
      expiresAt: 200,
    };
    expect(parseApproval(minimal)).toEqual({
      id: "apr_2",
      route: "POST /api/invitation",
      status: "pending",
      level: "platform_admin",
      target: { kind: "platform" },
      details: {},
      requester: {
        credentialKind: "session",
        credentialId: "sess_1",
      },
      createdAt: 100,
      expiresAt: 200,
    });
  });

  test("rejects malformed payloads", () => {
    expect(parseApproval(null)).toBeNull();
    expect(parseApproval([])).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, id: "" })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, route: "" })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, status: "rejected" })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, details: [] })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, createdAt: Number.NaN })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, expiresAt: "200" })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, requester: null })).toBeNull();
    expect(
      parseApproval({ ...VALID_PENDING, requester: { credentialKind: "api_key" } }),
    ).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, level: "root" })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, target: null })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, target: { kind: "unknown" } })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, target: { kind: "none", id: "extra" } })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, target: { kind: "org" } })).toBeNull();
    expect(parseApproval({ ...VALID_PENDING, target: { kind: "org", id: "org_1" } })).toEqual({
      ...VALID_PENDING,
      target: { kind: "org", id: "org_1" },
    });
  });
});

describe("extractApprovalNeededId", () => {
  test("extracts approvalId only for 403 approval_needed payloads", () => {
    expect(
      extractApprovalNeededId(403, {
        error: { code: "approval_needed", data: { approvalId: "apr_9" } },
      }),
    ).toBe("apr_9");
    expect(
      extractApprovalNeededId(400, {
        error: { code: "approval_needed", data: { approvalId: "apr_9" } },
      }),
    ).toBeUndefined();
    expect(
      extractApprovalNeededId(403, { error: { code: "forbidden", data: { approvalId: "apr_9" } } }),
    ).toBeUndefined();
    expect(
      extractApprovalNeededId(403, { error: { code: "approval_needed", data: {} } }),
    ).toBeUndefined();
  });
});

describe("runWithApproval", () => {
  test("passes through immediate success and non-approval errors", async () => {
    expect(await runWithApproval(async () => ({ ok: true as const, data: "done" }))).toEqual({
      ok: true,
      data: "done",
    });
    expect(
      await runWithApproval(async () => ({ ok: false as const, code: "key_not_found" as const })),
    ).toEqual({
      ok: false,
      code: "key_not_found",
    });
  });

  test("approves inline and retries once on approval_needed", async () => {
    const { fetchFn } = fetcher([
      json(200, { publicKey: { challenge: "c" } }),
      json(200, VALID_APPROVED),
    ]);
    let calls = 0;
    const result = await runWithApproval(
      async () => {
        calls += 1;
        if (calls === 1) {
          return { ok: false as const, code: "approval_needed" as const, approvalId: "apr_1" };
        }
        return { ok: true as const, data: "created" };
      },
      { fetchFn, credentials: credentials(), statics },
    );
    expect(result).toEqual({ ok: true, data: "created" });
    expect(calls).toBe(2);
  });

  test("returns approval error when inline passkey approval fails, and returns retry failure", async () => {
    const failedApproval = await runWithApproval(
      async () => ({ ok: false as const, code: "approval_needed" as const, approvalId: "apr_1" }),
      {
        fetchFn: fetcher([json(409, { error: { code: "approval_decided" } })]).fetchFn,
        credentials: credentials(),
        statics,
      },
    );
    expect(failedApproval).toEqual({ ok: false, code: "approval_decided" });

    const { fetchFn } = fetcher([
      json(200, { publicKey: { challenge: "c" } }),
      json(200, VALID_APPROVED),
    ]);
    let calls = 0;
    const retryFailed = await runWithApproval(
      async () => {
        calls += 1;
        if (calls === 1) {
          return { ok: false as const, code: "approval_needed" as const, approvalId: "apr_1" };
        }
        return { ok: false as const, code: "unavailable" as const };
      },
      { fetchFn, credentials: credentials(), statics },
    );
    expect(retryFailed).toEqual({ ok: false, code: "unavailable" });
  });
});

describe("profileActionErrorMessage", () => {
  test("returns domain message when present and falls back to APPROVAL_ERROR_MESSAGES", () => {
    const domain: Record<"unauthenticated" | "other", string> = {
      unauthenticated: "Domain unauth",
      other: "Domain other",
    };
    expect(profileActionErrorMessage("other", domain)).toBe("Domain other");
    expect(profileActionErrorMessage("cancelled", domain)).toBe(APPROVAL_ERROR_MESSAGES.cancelled);
  });
});

describe("fetchApproval", () => {
  test("GETs /api/approval/{id} with credentials and parses the response", async () => {
    const { calls, fetchFn } = fetcher([json(200, VALID_PENDING)]);
    const result = await fetchApproval("apr/1", fetchFn);
    expect(result).toEqual({ ok: true, data: VALID_PENDING });
    expect(calls[0]?.url).toBe("/api/approval/apr%2F1");
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.headers).toEqual({ Accept: "application/json" });
  });

  test("handles error codes (both string and nested object), malformed JSON, and network failure", async () => {
    expect(
      await fetchApproval(
        "apr_1",
        fetcher([json(404, { error: { code: "approval_not_found" } })]).fetchFn,
      ),
    ).toEqual({ ok: false, code: "approval_not_found" });

    expect(
      await fetchApproval("apr_1", fetcher([json(400, { error: "invalid_id" })]).fetchFn),
    ).toEqual({ ok: false, code: "invalid_id" });

    expect(
      await fetchApproval("apr_1", fetcher([new Response("bad", { status: 403 })]).fetchFn),
    ).toEqual({ ok: false, code: "forbidden" });

    expect(
      await fetchApproval("apr_1", fetcher([json(400, { message: "no error field" })]).fetchFn),
    ).toEqual({ ok: false, code: "unknown" });

    expect(await fetchApproval("apr_1", fetcher([json(200, { broken: true })]).fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });

    expect(await fetchApproval("apr_1", fetcher(["network"]).fetchFn)).toEqual({
      ok: false,
      code: "network",
    });
  });

  test("uses global fetch by default", async () => {
    const spy = rs.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(200, VALID_PENDING));
    const result = await fetchApproval("apr_1");
    expect(result).toEqual({ ok: true, data: VALID_PENDING });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("approveApproval", () => {
  test("runs begin, WebAuthn get, and PATCH with credential", async () => {
    const { calls, fetchFn } = fetcher([
      json(200, { publicKey: { challenge: "abc", rpId: "susu.dev" } }),
      json(200, VALID_APPROVED),
    ]);
    const result = await approveApproval("apr_1", { fetchFn, credentials: credentials(), statics });
    expect(result).toEqual({ ok: true, data: VALID_APPROVED });
    expect(calls.map((c) => `${c.init?.method} ${c.url}`)).toEqual([
      "POST /api/approval/apr_1/begin",
      "PATCH /api/approval/apr_1",
    ]);
    expect(calls[0]?.init?.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    expect(calls[0]?.init?.body).toBeUndefined();
    expect(calls[1]?.init?.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    expect(calls[1]?.init?.body).toBe(
      JSON.stringify({ approved: true, credential: { id: "cred-1", type: "public-key" } }),
    );
  });

  test("returns unsupported when WebAuthn APIs are absent", async () => {
    expect(await approveApproval("apr_1")).toEqual({ ok: false, code: "unsupported" });
    expect(
      await approveApproval("apr_1", {
        fetchFn: fetcher([]).fetchFn,
        credentials: credentials(),
        statics: {} as never,
      }),
    ).toEqual({ ok: false, code: "unsupported" });
  });

  test("handles begin errors, malformed options, authenticator failures, and PATCH errors", async () => {
    const deps = { credentials: credentials(), statics };

    expect(
      await approveApproval("apr_1", {
        ...deps,
        fetchFn: fetcher([json(409, { error: { code: "approval_decided" } })]).fetchFn,
      }),
    ).toEqual({ ok: false, code: "approval_decided" });

    expect(
      await approveApproval("apr_1", {
        ...deps,
        fetchFn: fetcher([json(200, {})]).fetchFn,
      }),
    ).toEqual({ ok: false, code: "unknown" });

    const cancelErr = Object.assign(new Error("cancelled"), { name: "NotAllowedError" });
    expect(
      await approveApproval("apr_1", {
        fetchFn: fetcher([json(200, { publicKey: { challenge: "c" } })]).fetchFn,
        credentials: credentials(cancelErr),
        statics,
      }),
    ).toEqual({ ok: false, code: "cancelled" });

    const authErr = Object.assign(new Error("boom"), { name: "SecurityError" });
    expect(
      await approveApproval("apr_1", {
        fetchFn: fetcher([json(200, { publicKey: { challenge: "c" } })]).fetchFn,
        credentials: credentials(authErr),
        statics,
      }),
    ).toEqual({ ok: false, code: "authenticator_failed" });

    expect(
      await approveApproval("apr_1", {
        fetchFn: fetcher([json(200, { publicKey: { challenge: "c" } })]).fetchFn,
        credentials: credentials(null),
        statics,
      }),
    ).toEqual({ ok: false, code: "authenticator_failed" });

    expect(
      await approveApproval("apr_1", {
        ...deps,
        fetchFn: fetcher([
          json(200, { publicKey: { challenge: "c" } }),
          json(403, { error: { code: "invalid_approval_proof" } }),
        ]).fetchFn,
      }),
    ).toEqual({ ok: false, code: "invalid_approval_proof" });

    expect(
      await approveApproval("apr_1", {
        ...deps,
        fetchFn: fetcher([
          json(200, { publicKey: { challenge: "c" } }),
          json(200, { malformed: true }),
        ]).fetchFn,
      }),
    ).toEqual({ ok: false, code: "unknown" });
  });

  test("uses global fetch by default when WebAuthn deps are provided", async () => {
    const spy = rs
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(200, { publicKey: { challenge: "c" } }))
      .mockResolvedValueOnce(json(200, VALID_APPROVED));
    const result = await approveApproval("apr_1", { credentials: credentials(), statics });
    expect(result).toEqual({ ok: true, data: VALID_APPROVED });
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe("rejectApproval", () => {
  test("PATCHes { approved: false } and parses the rejected response", async () => {
    const { calls, fetchFn } = fetcher([json(200, { id: "apr_1", status: "rejected" })]);
    const result = await rejectApproval("apr_1", fetchFn);
    expect(result).toEqual({ ok: true, data: { id: "apr_1", status: "rejected" } });
    expect(calls[0]?.url).toBe("/api/approval/apr_1");
    expect(calls[0]?.init?.method).toBe("PATCH");
    expect(calls[0]?.init?.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ approved: false }));
  });

  test("handles error responses and malformed body", async () => {
    expect(
      await rejectApproval(
        "apr_1",
        fetcher([json(404, { error: { code: "approval_not_found" } })]).fetchFn,
      ),
    ).toEqual({ ok: false, code: "approval_not_found" });

    expect(
      await rejectApproval(
        "apr_1",
        fetcher([json(200, { id: "apr_1", status: "pending" })]).fetchFn,
      ),
    ).toEqual({
      ok: false,
      code: "unknown",
    });
  });

  test("uses global fetch by default", async () => {
    const spy = rs
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(200, { id: "apr_1", status: "rejected" }));
    const result = await rejectApproval("apr_1");
    expect(result).toEqual({ ok: true, data: { id: "apr_1", status: "rejected" } });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
