import { describe, expect, test } from "@rstest/core";
import { classifyFirstRunError, generateFirstRunSecret, triggerFirstRun } from "./firstRun";
import { isValidCode } from "./register";

describe("classifyFirstRunError", () => {
  test.each([
    [409, "invitation_accepted", "invitation_accepted"],
    [409, "first_run_blocked", "first_run_blocked"],
    [409, "other", "unknown"],
    [500, "missing_secret", "missing_secret"],
    [500, "internal_error", "unavailable"],
    [503, undefined, "unavailable"],
    [400, "bad_request", "unknown"],
  ] as const)("maps %i / %s to %s", (status, code, expected) => {
    expect(classifyFirstRunError(status, code)).toBe(expected);
  });
});

describe("triggerFirstRun", () => {
  test("sends POST /api/first-run with JSON headers and no body", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const fetchFn: typeof fetch = async (input, init) => {
      seenUrl = String(input);
      seenInit = init;
      return new Response(JSON.stringify({ status: "invitation_pending" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    };

    const result = await triggerFirstRun({ fetchFn });
    expect(result).toEqual({ ok: true, status: "invitation_pending", created: true });
    expect(seenUrl).toBe("/api/first-run");
    expect(seenInit?.method).toBe("POST");
    expect(seenInit?.headers).toEqual({
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    expect(seenInit?.credentials).toBe("include");
    expect(seenInit?.cache).toBe("no-store");
    expect(seenInit?.body).toBeUndefined();
  });

  test("returns created: false when server answers 200 invitation_pending", async () => {
    const fetchFn: typeof fetch = async () =>
      new Response(JSON.stringify({ status: "invitation_pending" }), { status: 200 });

    expect(await triggerFirstRun({ fetchFn })).toEqual({
      ok: true,
      status: "invitation_pending",
      created: false,
    });
  });

  test("maps 409 invitation_accepted, 409 first_run_blocked, and 500 missing_secret", async () => {
    const reply =
      (status: number, code: string): typeof fetch =>
      async () =>
        new Response(JSON.stringify({ error: { code, message: "msg" } }), { status });

    expect(await triggerFirstRun({ fetchFn: reply(409, "invitation_accepted") })).toEqual({
      ok: false,
      code: "invitation_accepted",
    });
    expect(await triggerFirstRun({ fetchFn: reply(409, "first_run_blocked") })).toEqual({
      ok: false,
      code: "first_run_blocked",
    });
    expect(await triggerFirstRun({ fetchFn: reply(500, "missing_secret") })).toEqual({
      ok: false,
      code: "missing_secret",
    });
  });

  test("handles network failure, non-JSON error, and unexpected 2xx bodies", async () => {
    const network: typeof fetch = async () => {
      throw new TypeError("offline");
    };
    expect(await triggerFirstRun({ fetchFn: network })).toEqual({ ok: false, code: "network" });

    const html503: typeof fetch = async () => new Response("<html>", { status: 503 });
    expect(await triggerFirstRun({ fetchFn: html503 })).toEqual({
      ok: false,
      code: "unavailable",
    });

    const wrongBody: typeof fetch = async () =>
      new Response(JSON.stringify({ status: "unexpected" }), { status: 200 });
    expect(await triggerFirstRun({ fetchFn: wrongBody })).toEqual({ ok: false, code: "unknown" });

    const nonJsonOk: typeof fetch = async () => new Response("nope", { status: 200 });
    expect(await triggerFirstRun({ fetchFn: nonJsonOk })).toEqual({ ok: false, code: "unknown" });
  });

  test("uses global fetch when fetchFn is omitted", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ status: "invitation_pending" }), { status: 200 });
    try {
      expect(await triggerFirstRun()).toEqual({
        ok: true,
        status: "invitation_pending",
        created: false,
      });
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("generateFirstRunSecret", () => {
  test("creates a valid invitation-shaped token", () => {
    const secret = generateFirstRunSecret();
    expect(secret.startsWith("susu_inv_")).toBe(true);
    expect(secret.length).toBe("susu_inv_".length + 43);
    expect(isValidCode(secret)).toBe(true);
  });
});
