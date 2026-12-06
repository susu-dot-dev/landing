import { afterEach, expect, rs, test } from "@rstest/core";
import {
  type CliLoopback,
  checkCliSealingKey,
  parseCliLoopback,
  reportCliApprovalResult,
} from "./cliLoopback";

const VALID_TOKEN = "0123456789abcdef0123456789abcdef";
const LOOPBACK: CliLoopback = { port: 43210, token: VALID_TOKEN };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  rs.restoreAllMocks();
});

test("parseCliLoopback parses valid port and token and strips only CLI params", () => {
  expect(parseCliLoopback(`?port=43210&token=${VALID_TOKEN}`)).toEqual({
    loopback: { port: 43210, token: VALID_TOKEN },
    hasCliParams: true,
    cleanSearch: "",
  });

  expect(parseCliLoopback(`?theme=nocturne&port=1&token=${VALID_TOKEN}&mock=ready`)).toEqual({
    loopback: { port: 1, token: VALID_TOKEN },
    hasCliParams: true,
    cleanSearch: "?theme=nocturne&mock=ready",
  });

  expect(parseCliLoopback(`?port=65535&token=${VALID_TOKEN}`)).toEqual({
    loopback: { port: 65535, token: VALID_TOKEN },
    hasCliParams: true,
    cleanSearch: "",
  });
});

test("parseCliLoopback returns null loopback when params are missing or invalid, while still stripping them", () => {
  expect(parseCliLoopback("")).toEqual({
    loopback: null,
    hasCliParams: false,
    cleanSearch: "",
  });

  expect(parseCliLoopback("?theme=sumi")).toEqual({
    loopback: null,
    hasCliParams: false,
    cleanSearch: "?theme=sumi",
  });

  expect(parseCliLoopback("?port=43210")).toEqual({
    loopback: null,
    hasCliParams: true,
    cleanSearch: "",
  });

  expect(parseCliLoopback(`?token=${VALID_TOKEN}`)).toEqual({
    loopback: null,
    hasCliParams: true,
    cleanSearch: "",
  });

  // Invalid ports: 0, >65535, leading zero, non-numeric
  expect(parseCliLoopback(`?port=0&token=${VALID_TOKEN}`).loopback).toBeNull();
  expect(parseCliLoopback(`?port=65536&token=${VALID_TOKEN}`).loopback).toBeNull();
  expect(parseCliLoopback(`?port=08080&token=${VALID_TOKEN}`).loopback).toBeNull();
  expect(parseCliLoopback(`?port=abc&token=${VALID_TOKEN}`).loopback).toBeNull();

  // Invalid tokens: wrong length, uppercase hex, non-hex
  expect(parseCliLoopback("?port=43210&token=0123456789abcdef").loopback).toBeNull();
  expect(parseCliLoopback(`?port=43210&token=${VALID_TOKEN.toUpperCase()}`).loopback).toBeNull();
  expect(
    parseCliLoopback("?port=43210&token=zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz").loopback,
  ).toBeNull();
});

test("checkCliSealingKey posts flat JSON to literal 127.0.0.1 /key and returns holds boolean", async () => {
  const fetchFn = rs.fn(async () => jsonResponse({ holds: true }));
  const result = await checkCliSealingKey(LOOPBACK, "pubkey_123", fetchFn as typeof fetch);

  expect(result).toEqual({ ok: true, holds: true });
  expect(fetchFn).toHaveBeenCalledWith("http://127.0.0.1:43210/key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ token: VALID_TOKEN, publicKey: "pubkey_123" }),
  });

  const falseFetch = rs.fn(async () => jsonResponse({ holds: false }));
  expect(await checkCliSealingKey(LOOPBACK, "pubkey_123", falseFetch as typeof fetch)).toEqual({
    ok: true,
    holds: false,
  });
});

test("checkCliSealingKey returns unreachable on network errors, non-200, or malformed JSON", async () => {
  const networkFetch = rs.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  expect(await checkCliSealingKey(LOOPBACK, "pubkey_123", networkFetch as typeof fetch)).toEqual({
    ok: false,
    kind: "unreachable",
  });

  const forbiddenFetch = rs.fn(async () => new Response(null, { status: 403 }));
  expect(await checkCliSealingKey(LOOPBACK, "pubkey_123", forbiddenFetch as typeof fetch)).toEqual({
    ok: false,
    kind: "unreachable",
  });

  const badJsonFetch = rs.fn(async () => new Response("not json", { status: 200 }));
  expect(await checkCliSealingKey(LOOPBACK, "pubkey_123", badJsonFetch as typeof fetch)).toEqual({
    ok: false,
    kind: "unreachable",
  });

  const wrongShapeFetch = rs.fn(async () => jsonResponse({ holds: "yes" }));
  expect(await checkCliSealingKey(LOOPBACK, "pubkey_123", wrongShapeFetch as typeof fetch)).toEqual(
    {
      ok: false,
      kind: "unreachable",
    },
  );
});

test("reportCliApprovalResult posts status to /result and handles ok and failure responses", async () => {
  const fetchFn = rs.fn(async () => jsonResponse({ ok: true }));
  expect(await reportCliApprovalResult(LOOPBACK, "approved", fetchFn as typeof fetch)).toEqual({
    ok: true,
  });
  expect(fetchFn).toHaveBeenCalledWith("http://127.0.0.1:43210/result", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ token: VALID_TOKEN, status: "approved" }),
  });

  const notOkBody = rs.fn(async () => jsonResponse({ ok: false }));
  expect(await reportCliApprovalResult(LOOPBACK, "rejected", notOkBody as typeof fetch)).toEqual({
    ok: false,
  });

  const networkErr = rs.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  expect(await reportCliApprovalResult(LOOPBACK, "failed", networkErr as typeof fetch)).toEqual({
    ok: false,
  });
});

test("default fetchFn falls back to globalThis.fetch", async () => {
  const fetchSpy = rs
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(jsonResponse({ holds: true }))
    .mockResolvedValueOnce(jsonResponse({ ok: true }));

  expect(await checkCliSealingKey(LOOPBACK, "pubkey_123")).toEqual({ ok: true, holds: true });
  expect(await reportCliApprovalResult(LOOPBACK, "approved")).toEqual({ ok: true });
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});
