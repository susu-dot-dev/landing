import { describe, expect, test } from "@rstest/core";
import {
  classifyAssertionError,
  isPublicKeyCredential,
  isRequestOptions,
  type LoginCredentialsApi,
  resolveAssertionApi,
  runPasskeyAssertion,
} from "./webauthn";

const statics = { parseRequestOptionsFromJSON: (o: unknown) => o as never };
const validCredential = {
  type: "public-key",
  toJSON: () => ({ id: "cred-1", type: "public-key" }),
} as unknown as Credential;

const makeCredentials = (result: Credential | null | Error): LoginCredentialsApi => ({
  get: async () => {
    if (result instanceof Error) throw result;
    return result;
  },
});

describe("classifyAssertionError", () => {
  test("maps NotAllowedError and AbortError to cancelled and others to authenticator_failed", () => {
    expect(classifyAssertionError(new DOMException("cancel", "NotAllowedError"))).toBe("cancelled");
    expect(classifyAssertionError(new DOMException("abort", "AbortError"))).toBe("cancelled");
    expect(classifyAssertionError(new Error("boom"))).toBe("authenticator_failed");
    expect(classifyAssertionError(null)).toBe("authenticator_failed");
  });
});

describe("type guards", () => {
  test("isRequestOptions checks for a non-null publicKey object", () => {
    expect(isRequestOptions({ publicKey: { challenge: "abc" } })).toBe(true);
    expect(isRequestOptions({ publicKey: null })).toBe(false);
    expect(isRequestOptions(null)).toBe(false);
  });

  test("isPublicKeyCredential checks type and toJSON", () => {
    expect(isPublicKeyCredential(validCredential)).toBe(true);
    expect(isPublicKeyCredential(null)).toBe(false);
    expect(isPublicKeyCredential({ type: "password" } as Credential)).toBe(false);
    expect(isPublicKeyCredential({ type: "public-key" } as Credential)).toBe(false);
  });
});

describe("resolveAssertionApi", () => {
  test("returns null when credentials.get or parseRequestOptionsFromJSON is missing", () => {
    expect(resolveAssertionApi()).toBeNull();
    expect(resolveAssertionApi({ credentials: {} as LoginCredentialsApi, statics })).toBeNull();
    expect(
      resolveAssertionApi({
        credentials: makeCredentials(validCredential),
        statics: {} as typeof statics,
      }),
    ).toBeNull();
  });

  test("returns injected credentials and statics when valid", () => {
    const credentials = makeCredentials(validCredential);
    expect(resolveAssertionApi({ credentials, statics })).toEqual({ credentials, statics });
  });
});

describe("runPasskeyAssertion", () => {
  test("returns unknown when beginBody is not request options", async () => {
    const api = { credentials: makeCredentials(validCredential), statics };
    expect(await runPasskeyAssertion({}, api)).toEqual({ ok: false, code: "unknown" });
  });

  test("returns serialized credential on success", async () => {
    const api = { credentials: makeCredentials(validCredential), statics };
    expect(await runPasskeyAssertion({ publicKey: { challenge: "c" } }, api)).toEqual({
      ok: true,
      credential: { id: "cred-1", type: "public-key" },
    });
  });

  test("maps browser cancellation and non-public-key credentials", async () => {
    const cancelledApi = {
      credentials: makeCredentials(new DOMException("nope", "NotAllowedError")),
      statics,
    };
    expect(await runPasskeyAssertion({ publicKey: { challenge: "c" } }, cancelledApi)).toEqual({
      ok: false,
      code: "cancelled",
    });

    const nullCredApi = { credentials: makeCredentials(null), statics };
    expect(await runPasskeyAssertion({ publicKey: { challenge: "c" } }, nullCredApi)).toEqual({
      ok: false,
      code: "authenticator_failed",
    });
  });
});
