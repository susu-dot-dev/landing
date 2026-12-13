import { afterEach, describe, expect, rs, test } from "@rstest/core";
import {
  fetchProfile,
  PROFILE_ERROR_MESSAGES,
  type ProfileErrorCode,
  type UserProfile,
  updateProfile,
} from "./profile";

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

const sampleProfile = (overrides: Partial<UserProfile> = {}): UserProfile => ({
  id: "u_1",
  orgId: "org_1",
  role: "member",
  name: "Ada Lovelace",
  email: "ada@example.com",
  picture: "monogram:vermilion:AL",
  ...overrides,
});

afterEach(() => {
  rs.unstubAllGlobals();
});

describe("profile client", () => {
  test("fetchProfile reads GET /api/profile and handles defaults and errors", async () => {
    const ok = fetcher(json(200, sampleProfile()));
    expect(await fetchProfile(ok.fetchFn)).toEqual({ ok: true, data: sampleProfile() });
    expect(ok.calls[0]?.url).toBe("/api/profile");

    const minimal = fetcher(json(200, { id: "u_2", orgId: "org_1", role: "admin" }));
    expect(await fetchProfile(minimal.fetchFn)).toEqual({
      ok: true,
      data: { id: "u_2", orgId: "org_1", role: "admin" },
    });

    const badShape = fetcher(json(200, { id: "" }));
    expect(await fetchProfile(badShape.fetchFn)).toEqual({ ok: false, code: "unknown" });

    const nonObj = fetcher(json(200, null));
    expect(await fetchProfile(nonObj.fetchFn)).toEqual({ ok: false, code: "unknown" });

    const net = fetcher("network");
    expect(await fetchProfile(net.fetchFn)).toEqual({ ok: false, code: "network" });

    const unauth = fetcher(json(401, { error: { code: "unauthenticated" } }));
    expect(await fetchProfile(unauth.fetchFn)).toEqual({ ok: false, code: "unauthenticated" });

    const serverDown = fetcher(new Response("bad", { status: 503 }));
    expect(await fetchProfile(serverDown.fetchFn)).toEqual({ ok: false, code: "unavailable" });
  });

  test("updateProfile sends PATCH /api/profile with normalized name and picture", async () => {
    const ok = fetcher(json(200, sampleProfile({ name: "Ada Byron", picture: "sprite:courier" })));
    const res = await updateProfile(
      { name: "  Ada Byron ", picture: "sprite:courier" },
      ok.fetchFn,
    );
    expect(res).toEqual({
      ok: true,
      data: sampleProfile({ name: "Ada Byron", picture: "sprite:courier" }),
    });
    expect(ok.calls[0]?.init?.method).toBe("PATCH");
    expect(ok.calls[0]?.init?.body).toBe(
      JSON.stringify({ name: "Ada Byron", picture: "sprite:courier" }),
    );

    const clearPic = fetcher(json(200, { id: "u_1", orgId: "org_1", role: "member" }));
    expect(await updateProfile({ picture: null }, clearPic.fetchFn)).toEqual({
      ok: true,
      data: { id: "u_1", orgId: "org_1", role: "member" },
    });

    const knownErr = fetcher(json(400, { code: "invalid_picture" }));
    expect(await updateProfile({ picture: "bad" }, knownErr.fetchFn)).toEqual({
      ok: false,
      code: "invalid_picture",
    });

    const unknownClient = fetcher(json(400, "not-an-object"));
    expect(await updateProfile({ name: "x" }, unknownClient.fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });

    const missingCodeObj = fetcher(json(400, { detail: "bad" }));
    expect(await updateProfile({ name: "x" }, missingCodeObj.fetchFn)).toEqual({
      ok: false,
      code: "unknown",
    });
  });

  test("every ProfileErrorCode has a non-empty message", () => {
    const codes: ProfileErrorCode[] = [
      "unauthenticated",
      "profile_not_found",
      "account_revoked",
      "profile_nothing_to_change",
      "invalid_name",
      "invalid_picture",
      "picture_not_found",
      "invalid_picture_image",
      "unsupported_picture_format",
      "animated_picture_not_allowed",
      "invalid_picture_dimensions",
      "body_too_large",
      "picture_processing_failed",
      "picture_storage_failed",
      "unavailable",
      "network",
      "unknown",
    ];
    for (const code of codes) {
      expect(PROFILE_ERROR_MESSAGES[code].length).toBeGreaterThan(0);
    }
  });

  test("all profile functions default to global fetch", async () => {
    rs.stubGlobal("fetch", async () => json(200, sampleProfile()));
    expect((await fetchProfile()).ok).toBe(true);
    expect((await updateProfile({ name: "Ada" })).ok).toBe(true);
  });
});
