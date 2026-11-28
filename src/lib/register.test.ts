import { afterEach, describe, expect, rs, test } from "@rstest/core";
import {
  type CredentialsApi,
  classifyCredentialError,
  classifyFinishError,
  classifyServerError,
  isValidCode,
  isValidEmail,
  isValidName,
  isValidOrgName,
  isWebAuthnSupported,
  MAX_EMAIL_BYTES,
  normalizeEmail,
  normalizeName,
  normalizeOrgName,
  parseRegisterHash,
  preRegister,
  register,
  type WebAuthnStatics,
} from "./register";

afterEach(() => {
  rs.unstubAllGlobals();
});

describe("name and code validation", () => {
  test("normalizes to trimmed NFC", () => {
    expect(normalizeName("  Cafe\u0301  ")).toBe("Caf\u00e9");
  });

  test("accepts ordinary names, including non-ASCII", () => {
    expect(isValidName("Ada Lovelace")).toBe(true);
    expect(isValidName("Zoë 李")).toBe(true);
  });

  test("rejects empty, over-long, control and format characters", () => {
    expect(isValidName("   ")).toBe(false);
    expect(isValidName("a".repeat(129))).toBe(false);
    expect(isValidName("a".repeat(128))).toBe(true);
    // Counted in bytes, not characters: 43 three-byte characters is 129 bytes.
    expect(isValidName("李".repeat(43))).toBe(false);
    expect(isValidName("bad\u0000name")).toBe(false);
    expect(isValidName("zero\u200bwidth")).toBe(false);
    expect(isValidName("bidi\u202eoverride")).toBe(false);
  });

  test("names never admit the zero-width joiners: a name identifies a person", () => {
    expect(isValidName("می\u200cخواهم")).toBe(false);
    expect(isValidName("a\u200db")).toBe(false);
  });

  test("codes need the susu_inv_ prefix, something after it, and the base64url alphabet", () => {
    const code = `susu_inv_${"c".repeat(43)}`;
    expect(isValidCode("")).toBe(false);
    expect(isValidCode("  ")).toBe(false);
    expect(isValidCode(code)).toBe(true);
    expect(isValidCode(`  ${code}  `)).toBe(true);
    expect(isValidCode("susu_inv_")).toBe(false);
    expect(isValidCode("c".repeat(43))).toBe(false);
    expect(isValidCode(`susu_key_${"c".repeat(43)}`)).toBe(false);
    expect(isValidCode(`susu_inv_${"c".repeat(247)}`)).toBe(true);
    expect(isValidCode(`susu_inv_${"c".repeat(248)}`)).toBe(false);
    for (const bad of ["abc.def", "ab+cd", "ab/cd", "abcd==", "ab cd", "é"]) {
      expect(isValidCode(`susu_inv_${bad}`)).toBe(false);
    }
  });

  test("parseRegisterHash extracts the register param from a URL fragment", () => {
    const code = `susu_inv_${"c".repeat(43)}`;
    expect(parseRegisterHash("")).toBeNull();
    expect(parseRegisterHash("#")).toBeNull();
    expect(parseRegisterHash("#other=123")).toBeNull();
    expect(parseRegisterHash(`#register=${code}`)).toBe(code);
    expect(parseRegisterHash(`register=${code}`)).toBe(code);
    expect(parseRegisterHash(`#register=%20${code}%20`)).toBe(code);
    expect(parseRegisterHash(`#foo=1&register=${code}`)).toBe(code);
    expect(parseRegisterHash("#register=")).toBe("");
    expect(parseRegisterHash("#register")).toBe("");
  });
});

describe("email validation", () => {
  const local = (n: number) => "a".repeat(n);
  // 63-byte labels: 64 + 1 + 63 + 1 + 63 + 1 + 5 = 198 bytes with the local part below.
  const label63 = "b".repeat(63);

  test("normalizeEmail trims and nothing else", () => {
    expect(normalizeEmail("  Ann@Example.org \n")).toBe("Ann@Example.org");
  });

  test("the cap matches the server's", () => {
    expect(MAX_EMAIL_BYTES).toBe(200);
  });

  test.each([
    "a@b.co",
    "ada@example.org",
    "Ann.Lee@Example.ORG",
    "first.last+tag@sub.example.co.uk",
    "a.b.c@x.io",
    "!#$%'*+-/=?^_`{|}~@example.org",
    "user@a-b.example",
    "user@xn--bcher-kva.example",
    "user@example.c0m",
    "user@1a.example",
    "1@2.ab",
    // Surrounding whitespace is trimmed, as the code does before sending.
    "  ada@example.org  ",
    `${local(64)}@example.org`,
    `${local(64)}@${label63}.${label63}.${"c".repeat(200 - 64 - 1 - 63 - 63 - 2)}`,
  ])("accepts %s", (email) => {
    expect(isValidEmail(email)).toBe(true);
  });

  test.each([
    ["empty", ""],
    ["blank", "   "],
    ["no at sign", "example.org"],
    ["two at signs", "a@b@example.org"],
    ["at sign in a quoted local part", '"a@b"@example.org'],
    ["empty local part", "@example.org"],
    ["empty domain", "ada@"],
    ["quoted local part", '"ada"@example.org'],
    ["quoted local part with space", '"a b"@example.org'],
    ["escaped character", "a\\b@example.org"],
    ["comment", "ada(comment)@example.org"],
    ["angle brackets", "<ada@example.org>"],
    ["display name", "Ada <ada@example.org>"],
    ["leading dot", ".ada@example.org"],
    ["trailing dot", "ada.@example.org"],
    ["double dot", "a..da@example.org"],
    ["ampersand in local part", "a&b@example.org"],
    ["ampersand in domain", "ada@exa&mple.org"],
    ["inner space", "a da@example.org"],
    ["comma", "a,b@example.org"],
    ["semicolon", "a;b@example.org"],
    ["non-ASCII local part", "adá@example.org"],
    ["non-ASCII domain", "ada@exámple.org"],
    ["non-ASCII TLD", "ada@example.例え"],
    ["IPv4 literal", "ada@[127.0.0.1]"],
    ["IPv6 literal", "ada@[IPv6:::1]"],
    ["bare IPv4 domain", "ada@1.2.3.4"],
    ["all-digit TLD", "ada@example.123"],
    ["single label domain", "ada@localhost"],
    ["domain with leading dot", "ada@.example.org"],
    ["domain with trailing dot", "ada@example.org."],
    ["domain with double dot", "ada@example..org"],
    ["label starting with hyphen", "ada@-example.org"],
    ["label ending with hyphen", "ada@example-.org"],
    ["TLD starting with hyphen", "ada@example.-org"],
    ["TLD ending with hyphen", "ada@example.org-"],
    ["underscore in domain", "ada@exa_mple.org"],
    ["64-byte local part plus one", `${local(65)}@example.org`],
    ["64-byte label plus one", `ada@${"b".repeat(64)}.org`],
    ["too short", "a@b."],
    [
      "201 bytes in all",
      `${local(64)}@${label63}.${label63}.${"c".repeat(201 - 64 - 1 - 63 - 63 - 2)}`,
    ],
    ["control character", "ada\u0000@example.org"],
    ["tab inside", "a\tda@example.org"],
    ["newline inside", "ada@exam\nple.org"],
  ])("rejects %s", (_name, email) => {
    expect(isValidEmail(email)).toBe(false);
  });

  test("the 200 and 201 byte cases are exactly that long", () => {
    const at200 = `${local(64)}@${label63}.${label63}.${"c".repeat(200 - 64 - 1 - 63 - 63 - 2)}`;
    expect(at200).toHaveLength(200);
    expect(isValidEmail(at200)).toBe(true);
    expect(isValidEmail(`${at200}c`)).toBe(false);
  });

  test("case is kept, never folded", () => {
    expect(isValidEmail("ANN@EXAMPLE.ORG")).toBe(true);
  });
});

describe("classifyFinishError", () => {
  test.each([
    // The passkey itself was refused, however the server worded it.
    [400, "invalid_credential", "invalid_credential"],
    [400, "unknown_field", "invalid_credential"],
    [400, "invalid_field_type", "invalid_credential"],
    [400, "trailing_data", "invalid_credential"],
    [400, undefined, "invalid_credential"],
    // Everything else keeps its normal meaning.
    [400, "invalid_challenge", "invalid_challenge"],
    [400, "invalid_email", "invalid_email"],
    [400, "invalid_invitation", "invalid_invitation"],
    [403, "invalid_invitation", "invitation_rejected"],
    [409, "registration_accept_failed", "conflict"],
    [503, "registration_not_configured", "unavailable"],
    [415, "unsupported_media_type", "unknown"],
  ] as const)("%i %s -> %s", (status, code, expected) => {
    expect(classifyFinishError({ status, code })).toBe(expected);
  });
});

describe("classifyServerError", () => {
  test.each([
    [403, "invalid_invitation", "invitation_rejected"],
    [400, "invalid_invitation", "invalid_invitation"],
    [400, "invalid_name", "invalid_name"],
    [400, "invalid_email", "invalid_email"],
    [400, "invalid_challenge", "invalid_challenge"],
    [400, "invalid_credential", "invalid_credential"],
    [400, "unknown_field", "unknown"],
    [400, undefined, "unknown"],
    [409, "registration_accept_failed", "conflict"],
    [503, "registration_not_configured", "unavailable"],
    [500, "internal", "unavailable"],
    [415, "unsupported_media_type", "unknown"],
    [403, "something_else", "unknown"],
  ] as const)("%i %s -> %s", (status, code, expected) => {
    expect(classifyServerError({ status, code })).toBe(expected);
  });
});

describe("classifyCredentialError", () => {
  test.each([
    [{ name: "NotAllowedError" }, "cancelled"],
    [{ name: "AbortError" }, "cancelled"],
    [{ name: "InvalidStateError" }, "already_registered"],
    [{ name: "NotSupportedError" }, "authenticator_failed"],
    [new Error("boom"), "authenticator_failed"],
    [null, "authenticator_failed"],
  ] as const)("%j -> %s", (error, expected) => {
    expect(classifyCredentialError(error)).toBe(expected);
  });
});

describe("isWebAuthnSupported", () => {
  const credentials: CredentialsApi = { create: async () => null };
  const statics: WebAuthnStatics = { parseCreationOptionsFromJSON: () => ({}) as never };

  test("needs both credentials and the JSON parser", () => {
    expect(isWebAuthnSupported(credentials, statics)).toBe(true);
    expect(isWebAuthnSupported(undefined, statics)).toBe(false);
    expect(isWebAuthnSupported(credentials, undefined)).toBe(false);
    expect(isWebAuthnSupported(credentials, {} as WebAuthnStatics)).toBe(false);
  });
});

describe("register", () => {
  const options = { publicKey: { challenge: "Y2g", rp: { id: "localhost", name: "localhost" } } };
  const parsed = {
    challenge: new Uint8Array([1]),
  } as unknown as PublicKeyCredentialCreationOptions;
  const credentialJSON = { id: "cred", type: "public-key", response: {} };
  const credential = { type: "public-key", toJSON: () => credentialJSON } as unknown as Credential;

  type Reply = { status?: number; body?: unknown; raw?: string } | "network";

  function setup(replies: Reply[], created: Credential | null | Error = credential) {
    const requests: Array<{ url: string; init: RequestInit }> = [];
    const parseCalls: unknown[] = [];
    let n = 0;
    const fetchFn = (async (url: string, init: RequestInit) => {
      requests.push({ url, init });
      const reply = replies[n++];
      if (reply === "network" || reply === undefined) throw new TypeError("offline");
      return new Response(reply.raw ?? JSON.stringify(reply.body), { status: reply.status ?? 200 });
    }) as typeof fetch;
    const credentials: CredentialsApi = {
      create: async () => {
        if (created instanceof Error) throw created;
        return created;
      },
    };
    const statics: WebAuthnStatics = {
      parseCreationOptionsFromJSON: (o) => {
        parseCalls.push(o);
        return parsed;
      },
    };
    return { requests, parseCalls, deps: { fetchFn, credentials, statics } };
  }

  const input = { code: "  the-code ", name: "  Ada Lovelace ", email: "  Ada@Example.org " };

  test("runs begin, create, finish and returns the new account", async () => {
    const { requests, parseCalls, deps } = setup([
      { body: options },
      { status: 201, body: { userId: "u-1", role: "admin" } },
    ]);
    expect(await register(input, deps)).toEqual({ ok: true, userId: "u-1", role: "admin" });

    expect(requests.map((r) => r.url)).toEqual(["/api/register/begin", "/api/register/finish"]);
    for (const { init } of requests) {
      expect(init.method).toBe("POST");
      expect(init.credentials).toBe("include");
      expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    }
    expect(JSON.parse(requests[0]?.init.body as string)).toEqual({
      invitationCode: "the-code",
      name: "Ada Lovelace",
      email: "Ada@Example.org",
    });
    // The wrapper key is unwrapped before parsing, and finish repeats code, name and email.
    expect(parseCalls).toEqual([options.publicKey]);
    expect(JSON.parse(requests[1]?.init.body as string)).toEqual({
      invitationCode: "the-code",
      name: "Ada Lovelace",
      email: "Ada@Example.org",
      credential: credentialJSON,
    });
  });

  test("uses the global fetch by default", async () => {
    const calls: string[] = [];
    rs.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ error: { code: "invalid_invitation" } }), {
        status: 403,
      });
    });
    const { deps } = setup([]);
    expect(await register(input, { ...deps, fetchFn: undefined })).toEqual({
      ok: false,
      code: "invitation_rejected",
    });
    expect(calls).toEqual(["/api/register/begin"]);
  });

  test("defaults to the browser's credentials and statics", async () => {
    rs.stubGlobal("navigator", { credentials: undefined });
    expect(await register(input)).toEqual({ ok: false, code: "unsupported" });
    rs.stubGlobal("navigator", { credentials: { create: async () => null } });
    rs.stubGlobal("PublicKeyCredential", undefined);
    expect(await register(input)).toEqual({ ok: false, code: "unsupported" });
  });

  test("copes with no navigator at all", async () => {
    rs.stubGlobal("navigator", undefined);
    expect(await register(input)).toEqual({ ok: false, code: "unsupported" });
  });

  test("reports unsupported browsers without calling the server", async () => {
    const { requests, deps } = setup([]);
    expect(await register(input, { ...deps, credentials: undefined })).toEqual({
      ok: false,
      code: "unsupported",
    });
    expect(await register(input, { ...deps, statics: {} as WebAuthnStatics })).toEqual({
      ok: false,
      code: "unsupported",
    });
    expect(requests).toHaveLength(0);
  });

  test("a refused email fails at begin, before any passkey prompt", async () => {
    const { requests, deps } = setup([
      { status: 400, body: { error: { code: "invalid_email", message: "x" } } },
    ]);
    expect(await register(input, deps)).toEqual({ ok: false, code: "invalid_email" });
    expect(requests).toHaveLength(1);
  });

  test("a rejected code fails at begin, before any passkey prompt", async () => {
    let prompted = false;
    const { requests, deps } = setup([
      { status: 403, body: { error: { code: "invalid_invitation", message: "x" } } },
    ]);
    deps.credentials.create = async () => {
      prompted = true;
      return credential;
    };
    expect(await register(input, deps)).toEqual({ ok: false, code: "invitation_rejected" });
    expect(prompted).toBe(false);
    expect(requests).toHaveLength(1);
  });

  test("network failures and unreadable error bodies are handled", async () => {
    expect(await register(input, setup(["network"]).deps)).toEqual({ ok: false, code: "network" });
    expect(await register(input, setup([{ status: 503, raw: "<html>" }]).deps)).toEqual({
      ok: false,
      code: "unavailable",
    });
    expect(await register(input, setup([{ status: 400, body: { error: "str" } }]).deps)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(await register(input, setup([{ status: 400, body: null }]).deps)).toEqual({
      ok: false,
      code: "unknown",
    });
    expect(
      await register(input, setup([{ status: 400, body: { error: { code: 5 } } }]).deps),
    ).toEqual({ ok: false, code: "unknown" });
  });

  test("a malformed begin response is an unknown error", async () => {
    for (const body of [{}, null, { publicKey: "no" }, { publicKey: null }]) {
      expect(await register(input, setup([{ body }]).deps)).toEqual({ ok: false, code: "unknown" });
    }
    expect(await register(input, setup([{ raw: "not json" }]).deps)).toEqual({
      ok: false,
      code: "unknown",
    });
  });

  test("passkey prompt failures are categorised", async () => {
    const cancelled = Object.assign(new Error("x"), { name: "NotAllowedError" });
    expect(await register(input, setup([{ body: options }], cancelled).deps)).toEqual({
      ok: false,
      code: "cancelled",
    });
    const dup = Object.assign(new Error("x"), { name: "InvalidStateError" });
    expect(await register(input, setup([{ body: options }], dup).deps)).toEqual({
      ok: false,
      code: "already_registered",
    });
  });

  test("a null or non-passkey credential is an authenticator failure", async () => {
    expect(await register(input, setup([{ body: options }], null).deps)).toEqual({
      ok: false,
      code: "authenticator_failed",
    });
    const password = { type: "password", toJSON: () => ({}) } as unknown as Credential;
    expect(await register(input, setup([{ body: options }], password).deps)).toEqual({
      ok: false,
      code: "authenticator_failed",
    });
    const noJson = { type: "public-key" } as unknown as Credential;
    expect(await register(input, setup([{ body: options }], noJson).deps)).toEqual({
      ok: false,
      code: "authenticator_failed",
    });
  });

  test("finish errors are mapped, and a malformed success body is unknown", async () => {
    expect(
      await register(
        input,
        setup([
          { body: options },
          { status: 409, body: { error: { code: "registration_accept_failed" } } },
        ]).deps,
      ),
    ).toEqual({ ok: false, code: "conflict" });
    // A 400 from finish means the passkey was rejected, even with an unrecognised code.
    for (const code of ["invalid_credential", "unknown_field"]) {
      expect(
        await register(
          input,
          setup([{ body: options }, { status: 400, body: { error: { code } } }]).deps,
        ),
      ).toEqual({ ok: false, code: "invalid_credential" });
    }
    // But begin's 400s are not about the passkey: there is none yet.
    expect(
      await register(
        input,
        setup([{ status: 400, body: { error: { code: "unknown_field" } } }]).deps,
      ),
    ).toEqual({ ok: false, code: "unknown" });
    for (const body of [{}, null, { userId: "u" }, { userId: 1, role: "admin" }]) {
      expect(await register(input, setup([{ body: options }, { status: 201, body }]).deps)).toEqual(
        { ok: false, code: "unknown" },
      );
    }
  });
});

describe("register with the browser globals", () => {
  test("falls back to navigator.credentials, PublicKeyCredential and fetch", async () => {
    rs.stubGlobal("navigator", {
      credentials: {
        create: async () => ({ type: "public-key", toJSON: () => ({ id: "c" }) }),
      },
    });
    rs.stubGlobal("PublicKeyCredential", { parseCreationOptionsFromJSON: (o: unknown) => o });
    const urls: string[] = [];
    rs.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return new Response(
        JSON.stringify(url.endsWith("begin") ? { publicKey: {} } : { userId: "u", role: "member" }),
      );
    });
    expect(await register({ code: "susu_inv_x", name: "Ada", email: "ada@example.org" })).toEqual({
      ok: true,
      userId: "u",
      role: "member",
    });
    expect(urls).toEqual(["/api/register/begin", "/api/register/finish"]);
  });
});

describe("orgName validation", () => {
  test("normalizeOrgName trims and NFC-normalizes", () => {
    expect(normalizeOrgName("  Acme\u0301  ")).toBe("Acm\u00e9");
  });

  test("empty or blank orgName is valid because it is optional", () => {
    expect(isValidOrgName("")).toBe(true);
    expect(isValidOrgName("   ")).toBe(true);
  });

  test("accepts up to 256 runes including joiners with visible text", () => {
    expect(isValidOrgName("Acme Corp")).toBe(true);
    expect(isValidOrgName("a".repeat(256))).toBe(true);
    expect(isValidOrgName("a".repeat(257))).toBe(false);
    expect(isValidOrgName("می\u200cخواهم")).toBe(true);
    expect(isValidOrgName("a\u200db")).toBe(true);
  });

  test("rejects control characters, hidden formatting, and joiner-only strings", () => {
    expect(isValidOrgName("bad\u0000org")).toBe(false);
    expect(isValidOrgName("zero\u200bwidth")).toBe(false);
    expect(isValidOrgName("bidi\u202eoverride")).toBe(false);
    expect(isValidOrgName("\u200c\u200d")).toBe(false);
  });
});

describe("preRegister", () => {
  test("returns org: null when creating a new organization", async () => {
    const requests: Array<{ url: string; init: RequestInit }> = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      requests.push({ url, init });
      return new Response(JSON.stringify({ org: null }), { status: 200 });
    }) as typeof fetch;

    expect(await preRegister("  susu_inv_abc  ", { fetchFn })).toEqual({ ok: true, org: null });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe("/api/pre-register");
    expect(JSON.parse(requests[0]?.init.body as string)).toEqual({
      invitationCode: "susu_inv_abc",
    });
  });

  test("returns org name and role when joining an existing organization", async () => {
    const fetchFn = (async () =>
      new Response(JSON.stringify({ org: { name: "Acme", role: "member" } }), {
        status: 200,
      })) as typeof fetch;

    expect(await preRegister("susu_inv_abc", { fetchFn })).toEqual({
      ok: true,
      org: { name: "Acme", role: "member" },
    });
  });

  test("uses global fetch by default", async () => {
    const urls: string[] = [];
    rs.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ org: null }), { status: 200 });
    });
    expect(await preRegister("susu_inv_abc")).toEqual({ ok: true, org: null });
    expect(urls).toEqual(["/api/pre-register"]);
  });

  test("maps 403/400/network/malformed responses", async () => {
    const reply = (status: number, body: unknown) =>
      (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

    expect(
      await preRegister("susu_inv_abc", {
        fetchFn: reply(403, { error: { code: "invalid_invitation" } }),
      }),
    ).toEqual({ ok: false, code: "invitation_rejected" });

    expect(
      await preRegister("bad", {
        fetchFn: reply(400, { error: { code: "invalid_invitation" } }),
      }),
    ).toEqual({ ok: false, code: "invalid_invitation" });

    for (const body of [{}, null, { org: { name: 123 } }]) {
      expect(
        await preRegister("susu_inv_abc", {
          fetchFn: reply(200, body),
        }),
      ).toEqual({ ok: false, code: "unknown" });
    }

    const offline = (async () => {
      throw new TypeError("offline");
    }) as typeof fetch;
    expect(await preRegister("susu_inv_abc", { fetchFn: offline })).toEqual({
      ok: false,
      code: "network",
    });
  });
});

describe("register with orgName", () => {
  test("passes normalized orgName to begin and finish when non-empty", async () => {
    const bodies: unknown[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string));
      return new Response(
        JSON.stringify(
          url.endsWith("begin")
            ? { publicKey: { challenge: "Y2g" } }
            : { userId: "u-1", role: "admin" },
        ),
        { status: url.endsWith("begin") ? 200 : 201 },
      );
    }) as typeof fetch;
    const credentials: CredentialsApi = {
      create: async () =>
        ({ type: "public-key", toJSON: () => ({ id: "cred" }) }) as unknown as Credential,
    };
    const statics: WebAuthnStatics = {
      parseCreationOptionsFromJSON: (o) => o as unknown as PublicKeyCredentialCreationOptions,
    };

    expect(
      await register(
        { code: "susu_inv_x", name: "Ada", email: "ada@example.org", orgName: "  Acme  " },
        { fetchFn, credentials, statics },
      ),
    ).toEqual({ ok: true, userId: "u-1", role: "admin" });

    expect(bodies).toEqual([
      { invitationCode: "susu_inv_x", name: "Ada", email: "ada@example.org", orgName: "Acme" },
      {
        invitationCode: "susu_inv_x",
        name: "Ada",
        email: "ada@example.org",
        orgName: "Acme",
        credential: { id: "cred" },
      },
    ]);
  });

  test("maps invalid_org_name from begin", async () => {
    const fetchFn = (async () =>
      new Response(JSON.stringify({ error: { code: "invalid_org_name" } }), {
        status: 400,
      })) as typeof fetch;
    const credentials: CredentialsApi = {
      create: async () => null,
    };
    const statics: WebAuthnStatics = {
      parseCreationOptionsFromJSON: (o) => o as unknown as PublicKeyCredentialCreationOptions,
    };

    expect(
      await register(
        { code: "susu_inv_x", name: "Ada", email: "ada@example.org", orgName: "bad" },
        { fetchFn, credentials, statics },
      ),
    ).toEqual({ ok: false, code: "invalid_org_name" });
  });
});
