import { afterEach, expect, rs, test } from "@rstest/core";
import { fetchSession, logout } from "./session";

const json = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

test("fetchSession calls GET /oauth/userinfo and parses identity claims", async () => {
  let url = "";
  const fetchFn = (async (input: RequestInfo | URL) => {
    url = String(input);
    return new Response(
      JSON.stringify({
        sub: "u1",
        oid: "org1",
        name: "Ada",
        email: "ada@example.com",
        email_verified: false,
        picture: "monogram:vermilion:AD",
      }),
    );
  }) as typeof fetch;

  expect(await fetchSession(fetchFn)).toEqual({
    userId: "u1",
    orgId: "org1",
    name: "Ada",
    email: "ada@example.com",
    emailVerified: false,
    picture: "monogram:vermilion:AD",
  });
  expect(url).toBe("/oauth/userinfo");

  // Optional claims may be absent or empty.
  expect(await fetchSession(json({ sub: "u2", name: "", email: "", picture: "" }))).toEqual({
    userId: "u2",
    orgId: "",
    name: null,
    email: null,
    emailVerified: null,
    picture: null,
  });
});

test("fetchSession is null when signed out, malformed, or the network fails", async () => {
  expect(await fetchSession(json({ error: { code: "unauthenticated" } }, 401))).toBeNull();
  expect(await fetchSession(json({ oid: "org1" }))).toBeNull();
  expect(await fetchSession(json({ sub: "" }))).toBeNull();
  expect(await fetchSession(json(null))).toBeNull();
  expect(
    await fetchSession((async () => Promise.reject(new Error("down"))) as typeof fetch),
  ).toBeNull();
});

afterEach(() => {
  rs.unstubAllGlobals();
});

test("all session calls default to global fetch with credentials", async () => {
  const inits: RequestInit[] = [];
  rs.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    inits.push(init);
    return new Response(JSON.stringify({ sub: "u", oid: "o", name: "Ada" }));
  });
  expect(await fetchSession()).toEqual({
    userId: "u",
    orgId: "o",
    name: "Ada",
    email: null,
    emailVerified: null,
    picture: null,
  });
  expect(await logout()).toBe(true);
  expect(inits.map((i) => i.credentials)).toEqual(["include", "include"]);
  expect(inits[1]?.headers).toEqual({
    "Content-Type": "application/json",
    Accept: "application/json",
  });
});

test("logout succeeds on 204 or 401 and returns false on server or network failure", async () => {
  expect(await logout(json(null, 204))).toBe(true);
  expect(await logout(json({ error: { code: "unauthenticated" } }, 401))).toBe(true);
  expect(await logout(json({}, 500))).toBe(false);
  expect(await logout((async () => Promise.reject(new Error("offline"))) as typeof fetch)).toBe(
    false,
  );
});
