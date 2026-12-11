import { expect, rs, test } from "@rstest/core";
import {
  createSandbox,
  deleteSandbox,
  isValidOrgName,
  listMembers,
  listOrgs,
  type Org,
  type OrgMember,
  renameOrg,
  revokeMember,
  searchDirectory,
  setMemberAdmin,
} from "./orgs";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE_ORG: Org = {
  id: "org-1",
  kind: "standard",
  name: "Acme Studio",
  createdBy: "u-1",
  createdAt: 1700000000,
  status: "active",
};

const SAMPLE_SANDBOX: Org = {
  id: "sbx-1",
  kind: "sandbox",
  name: "Staging",
  createdBy: "u-1",
  createdAt: 1700000000,
  expiresAt: 1702592000,
  status: "active",
};

const SAMPLE_MEMBER: OrgMember = {
  id: "u-2",
  orgId: "org-1",
  name: "Hana Takahashi",
  admin: false,
  status: "active",
  createdAt: 1700000000,
};

test("isValidOrgName checks trimmed length and rejects ASCII control characters", () => {
  expect(isValidOrgName("Acme Studio")).toBe(true);
  expect(isValidOrgName("  Trimmed  ")).toBe(true);
  expect(isValidOrgName("   ")).toBe(false);
  expect(isValidOrgName("a".repeat(256))).toBe(true);
  expect(isValidOrgName("a".repeat(257))).toBe(false);
  expect(isValidOrgName("bad\nname")).toBe(false);
  expect(isValidOrgName("bad\x7fname")).toBe(false);
});

test("listOrgs fetches organizations with optional pagination and classifies errors", async () => {
  const fetchFn = rs
    .fn<typeof fetch>()
    .mockResolvedValueOnce(jsonResponse({ orgs: [SAMPLE_ORG], next: "cur_2" }))
    .mockResolvedValueOnce(jsonResponse({ orgs: [SAMPLE_SANDBOX] }))
    .mockResolvedValueOnce(jsonResponse({ bad: true }))
    .mockResolvedValueOnce(jsonResponse({ error: { code: "unauthenticated" } }, 401))
    .mockResolvedValueOnce(jsonResponse({ code: "org_not_found" }, 404))
    .mockResolvedValueOnce(new Response("boom", { status: 503 }))
    .mockResolvedValueOnce(jsonResponse({ error: "weird" }, 400))
    .mockRejectedValueOnce(new Error("offline"));

  const first = await listOrgs({ limit: 10, cursor: "cur_1" }, fetchFn);
  expect(first).toEqual({ ok: true, data: { orgs: [SAMPLE_ORG], next: "cur_2" } });
  expect(fetchFn.mock.calls[0]?.[0]).toContain("/api/org?limit=10&cursor=cur_1");

  const second = await listOrgs(undefined, fetchFn);
  expect(second).toEqual({ ok: true, data: { orgs: [SAMPLE_SANDBOX] } });
  expect(fetchFn.mock.calls[1]?.[0]).toMatch(/\/api\/org$/);

  expect(await listOrgs(undefined, fetchFn)).toEqual({ ok: false, code: "unknown" });
  expect(await listOrgs(undefined, fetchFn)).toEqual({ ok: false, code: "unauthenticated" });
  expect(await listOrgs(undefined, fetchFn)).toEqual({ ok: false, code: "org_not_found" });
  expect(await listOrgs(undefined, fetchFn)).toEqual({ ok: false, code: "unavailable" });
  expect(await listOrgs(undefined, fetchFn)).toEqual({ ok: false, code: "unknown" });
  expect(await listOrgs(undefined, fetchFn)).toEqual({ ok: false, code: "network" });
});

test("createSandbox, renameOrg, and deleteSandbox handle success, malformed body, and errors", async () => {
  const fetchFn = rs
    .fn<typeof fetch>()
    .mockResolvedValueOnce(jsonResponse(SAMPLE_SANDBOX, 201))
    .mockResolvedValueOnce(jsonResponse({}, 201))
    .mockResolvedValueOnce(jsonResponse({ error: { code: "sandbox_limit_reached" } }, 409))
    .mockResolvedValueOnce(jsonResponse({ ...SAMPLE_ORG, name: "New Studio" }))
    .mockResolvedValueOnce(jsonResponse({}))
    .mockResolvedValueOnce(jsonResponse({ error: { code: "org_admin_required" } }, 403))
    .mockResolvedValueOnce(jsonResponse({ ...SAMPLE_SANDBOX, status: "deleted" }))
    .mockResolvedValueOnce(jsonResponse({}))
    .mockResolvedValueOnce(jsonResponse({ error: { code: "org_not_sandbox" } }, 409));

  expect(await createSandbox("  Staging  ", fetchFn)).toEqual({
    ok: true,
    data: SAMPLE_SANDBOX,
  });
  expect(await createSandbox("Bad", fetchFn)).toEqual({ ok: false, code: "unknown" });
  expect(await createSandbox("Limit", fetchFn)).toEqual({
    ok: false,
    code: "sandbox_limit_reached",
  });

  expect(await renameOrg("org-1", " New Studio ", fetchFn)).toEqual({
    ok: true,
    data: { ...SAMPLE_ORG, name: "New Studio" },
  });
  expect(await renameOrg("org-1", "Bad", fetchFn)).toEqual({ ok: false, code: "unknown" });
  expect(await renameOrg("org-1", "Nope", fetchFn)).toEqual({
    ok: false,
    code: "org_admin_required",
  });

  expect(await deleteSandbox("sbx-1", fetchFn)).toEqual({
    ok: true,
    data: { ...SAMPLE_SANDBOX, status: "deleted" },
  });
  expect(await deleteSandbox("sbx-1", fetchFn)).toEqual({ ok: false, code: "unknown" });
  expect(await deleteSandbox("org-1", fetchFn)).toEqual({ ok: false, code: "org_not_sandbox" });
});

test("listMembers, searchDirectory, setMemberAdmin, and revokeMember handle all outcomes", async () => {
  const fetchFn = rs
    .fn<typeof fetch>()
    .mockResolvedValueOnce(jsonResponse({ members: [SAMPLE_MEMBER], next: "m_2" }))
    .mockResolvedValueOnce(jsonResponse({ members: [] }))
    .mockResolvedValueOnce(jsonResponse({ bad: true }))
    .mockResolvedValueOnce(jsonResponse({ error: { code: "org_not_standard" } }, 409))
    .mockResolvedValueOnce(jsonResponse({ members: [{ id: "u-2", name: "Hana Takahashi" }] }))
    .mockResolvedValueOnce(jsonResponse({ bad: true }))
    .mockResolvedValueOnce(jsonResponse({ error: { code: "invalid_directory_lookup" } }, 400))
    .mockResolvedValueOnce(jsonResponse({ ...SAMPLE_MEMBER, admin: true }))
    .mockResolvedValueOnce(jsonResponse({}))
    .mockResolvedValueOnce(jsonResponse({ error: { code: "org_last_admin" } }, 409))
    .mockResolvedValueOnce(
      jsonResponse({ ...SAMPLE_MEMBER, status: "revoked", revokedAt: 1700000100 }),
    )
    .mockResolvedValueOnce(jsonResponse({}))
    .mockResolvedValueOnce(jsonResponse({ error: { code: "self_revoke_refused" } }, 403));

  expect(await listMembers("org-1", { limit: 5, cursor: "m_1" }, fetchFn)).toEqual({
    ok: true,
    data: { members: [SAMPLE_MEMBER], next: "m_2" },
  });
  expect(await listMembers("org-1", undefined, fetchFn)).toEqual({
    ok: true,
    data: { members: [] },
  });
  expect(await listMembers("org-1", undefined, fetchFn)).toEqual({ ok: false, code: "unknown" });
  expect(await listMembers("sbx-1", undefined, fetchFn)).toEqual({
    ok: false,
    code: "org_not_standard",
  });

  expect(await searchDirectory("org-1", "ha", fetchFn)).toEqual({
    ok: true,
    data: [{ id: "u-2", name: "Hana Takahashi" }],
  });
  expect(await searchDirectory("org-1", "ha", fetchFn)).toEqual({ ok: false, code: "unknown" });
  expect(await searchDirectory("org-1", "h", fetchFn)).toEqual({
    ok: false,
    code: "invalid_directory_lookup",
  });

  expect(await setMemberAdmin("u-2", true, fetchFn)).toEqual({
    ok: true,
    data: { ...SAMPLE_MEMBER, admin: true },
  });
  expect(await setMemberAdmin("u-2", true, fetchFn)).toEqual({ ok: false, code: "unknown" });
  expect(await setMemberAdmin("u-2", false, fetchFn)).toEqual({
    ok: false,
    code: "org_last_admin",
  });
  expect(
    await setMemberAdmin(
      "u-2",
      false,
      rs
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          jsonResponse({ error: { code: "approval_needed", data: { approvalId: "apr_o1" } } }, 403),
        ),
    ),
  ).toEqual({
    ok: false,
    code: "approval_needed",
    approvalId: "apr_o1",
  });

  expect(await revokeMember("u-2", fetchFn)).toEqual({
    ok: true,
    data: { ...SAMPLE_MEMBER, status: "revoked", revokedAt: 1700000100 },
  });
  expect(await revokeMember("u-2", fetchFn)).toEqual({ ok: false, code: "unknown" });
  expect(await revokeMember("u-1", fetchFn)).toEqual({ ok: false, code: "self_revoke_refused" });
});

test("uses default global fetch when fetchFn is omitted", async () => {
  const originalFetch = globalThis.fetch;
  const stub = rs.fn<typeof fetch>().mockResolvedValue(jsonResponse({ orgs: [] }));
  globalThis.fetch = stub;
  try {
    expect(await listOrgs()).toEqual({ ok: true, data: { orgs: [] } });
    expect(await createSandbox("Test").then((r) => r.ok)).toBe(false);
    expect(await renameOrg("o", "Test").then((r) => r.ok)).toBe(false);
    expect(await deleteSandbox("o").then((r) => r.ok)).toBe(false);
    expect(await listMembers("o").then((r) => r.ok)).toBe(false);
    expect(await searchDirectory("o", "ab").then((r) => r.ok)).toBe(false);
    expect(await setMemberAdmin("u", true).then((r) => r.ok)).toBe(false);
    expect(await revokeMember("u").then((r) => r.ok)).toBe(false);
    expect(stub).toHaveBeenCalledTimes(8);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
