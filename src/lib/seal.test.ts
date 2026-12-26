import { describe, expect, rs, test } from "@rstest/core";
import { generateSealingKey } from "./seal";

// Generated with Go's crypto/hpke using authsu's exact suite and info ("authsu secret v1").
const GO_VECTOR = {
  recipient: "ASHaJ7IYYBhHNglN_rXB0chDuwP0kL8octnoxGMB1pA2",
  pkcs8: "MC4CAQAwBQYDK2VuBCIEIADfBMYHEDdmsoa1oz_kjsF-AGrmVR5kQhj0F_eAvAdX",
  plaintext: "susu_key_go_interop_test_123456",
  sealed:
    "ATIeTif1po1UaSeonDGLbx0uUxLbrd1TJ_wb0DSTx8JVUvmQYCXMp_C49XctVBQZkOwJwzz_7cI1YLZ7zu3onclnD2WnBg8Nwz-jkWb9if8",
};

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const buf = Buffer.from(value, "base64url");
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/** Minimal RFC 9180 HPKE Base-mode sealer for test round-trips. */
async function sealForTest(recipientBase64Url: string, plaintext: string): Promise<string> {
  const subtle = crypto.subtle;
  const recipient = fromBase64Url(recipientBase64Url);
  const pkR = recipient.slice(1);
  const encoder = new TextEncoder();
  const hpkeVersion = encoder.encode("HPKE-v1");
  const kemSuiteId = new Uint8Array([0x4b, 0x45, 0x4d, 0x00, 0x20]);
  const hpkeSuiteId = new Uint8Array([0x48, 0x50, 0x4b, 0x45, 0x00, 0x20, 0x00, 0x01, 0x00, 0x01]);
  const empty = new Uint8Array(0);
  const zeroSalt = new Uint8Array(32);

  const hmac = async (key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>) => {
    const k = await subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
    ]);
    return new Uint8Array(await subtle.sign("HMAC", k, data));
  };
  const extract = (salt: Uint8Array, suiteId: Uint8Array, label: string, ikm: Uint8Array) =>
    hmac(
      concat(salt.byteLength ? salt : zeroSalt),
      concat(hpkeVersion, suiteId, encoder.encode(label), ikm),
    );
  const expand = async (
    prk: Uint8Array<ArrayBuffer>,
    suiteId: Uint8Array,
    label: string,
    info: Uint8Array,
    len: number,
  ) => {
    const block = await hmac(
      prk,
      concat(
        new Uint8Array([(len >> 8) & 0xff, len & 0xff]),
        hpkeVersion,
        suiteId,
        encoder.encode(label),
        info,
        new Uint8Array([1]),
      ),
    );
    return new Uint8Array(block.buffer.slice(0, len));
  };

  const eph = (await subtle.generateKey({ name: "X25519" }, false, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const enc = new Uint8Array(await subtle.exportKey("raw", eph.publicKey));
  const peer = await subtle.importKey("raw", pkR, "X25519", false, []);
  const dh = new Uint8Array(
    await subtle.deriveBits({ name: "X25519", public: peer }, eph.privateKey, 256),
  );

  const eaePrk = await extract(empty, kemSuiteId, "eae_prk", dh);
  const sharedSecret = await expand(eaePrk, kemSuiteId, "shared_secret", concat(enc, pkR), 32);

  const pskIdHash = await extract(empty, hpkeSuiteId, "psk_id_hash", empty);
  const infoHash = await extract(
    empty,
    hpkeSuiteId,
    "info_hash",
    encoder.encode("authsu secret v1"),
  );
  const ctx = concat(new Uint8Array([0]), pskIdHash, infoHash);

  const secret = await extract(sharedSecret, hpkeSuiteId, "secret", empty);
  const key = await expand(secret, hpkeSuiteId, "key", ctx, 16);
  const nonce = await expand(secret, hpkeSuiteId, "base_nonce", ctx, 12);

  const aesKey = await subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(
    await subtle.encrypt(
      { name: "AES-GCM", iv: nonce, additionalData: empty },
      aesKey,
      encoder.encode(plaintext),
    ),
  );
  return toBase64Url(concat(new Uint8Array([1]), enc, ct));
}

describe("generateSealingKey", () => {
  test("returns a 44-char base64url suite-1 X25519 recipient and opens a sealed secret", async () => {
    const key = await generateSealingKey();
    expect(key).not.toBeNull();
    if (!key) throw new Error("expected sealing key");

    expect(key.publicKey).toHaveLength(44);
    expect(key.publicKey).toMatch(/^[A-Za-z0-9_-]{44}$/);
    const decoded = fromBase64Url(key.publicKey);
    expect(decoded).toHaveLength(33);
    expect(decoded[0]).toBe(1);

    const sealed = await sealForTest(key.publicKey, "susu_key_round_trip_secret");
    expect(await key.open(sealed)).toBe("susu_key_round_trip_secret");
  });

  test("opens a ciphertext sealed by Go crypto/hpke", async () => {
    const privateKey = await crypto.subtle.importKey(
      "pkcs8",
      fromBase64Url(GO_VECTOR.pkcs8),
      "X25519",
      false,
      ["deriveBits"],
    );
    const recipient = fromBase64Url(GO_VECTOR.recipient);
    const rawPublic = recipient.slice(1);
    const publicKey = await crypto.subtle.importKey("raw", rawPublic, "X25519", true, []);

    const fakeSubtle = Object.create(crypto.subtle) as SubtleCrypto;
    fakeSubtle.generateKey = rs.fn().mockResolvedValue({ publicKey, privateKey });
    fakeSubtle.exportKey = rs.fn().mockResolvedValue(rawPublic.buffer.slice(0));
    fakeSubtle.importKey = crypto.subtle.importKey.bind(crypto.subtle);
    fakeSubtle.deriveBits = crypto.subtle.deriveBits.bind(crypto.subtle);
    fakeSubtle.sign = crypto.subtle.sign.bind(crypto.subtle);
    fakeSubtle.decrypt = crypto.subtle.decrypt.bind(crypto.subtle);

    const key = await generateSealingKey(fakeSubtle);
    expect(key?.publicKey).toBe(GO_VECTOR.recipient);
    expect(await key?.open(GO_VECTOR.sealed)).toBe(GO_VECTOR.plaintext);
  });

  test("returns null for malformed, wrong-suite, short, or tampered sealed values", async () => {
    const key = await generateSealingKey();
    if (!key) throw new Error("expected sealing key");

    expect(await key.open("")).toBeNull();
    expect(await key.open("abcde")).toBeNull(); // length % 4 === 1
    expect(await key.open("bad+chars/==")).toBeNull();
    expect(await key.open(toBase64Url(new Uint8Array(10)))).toBeNull(); // too short
    expect(await key.open(toBase64Url(new Uint8Array(60)))).toBeNull(); // suite byte 0

    const sealed = await sealForTest(key.publicKey, "susu_key_secret");
    const tampered = fromBase64Url(sealed);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
    expect(await key.open(toBase64Url(tampered))).toBeNull();

    // Base64url decoder catch path when atob throws
    const origAtob = globalThis.atob;
    globalThis.atob = () => {
      throw new Error("bad base64");
    };
    try {
      expect(await key.open(sealed)).toBeNull();
    } finally {
      globalThis.atob = origAtob;
    }
  });

  test("returns null when Web Crypto subtle is missing or throws", async () => {
    const broken = {
      generateKey: rs.fn().mockRejectedValue(new Error("unsupported")),
    } as unknown as SubtleCrypto;
    expect(await generateSealingKey(broken)).toBeNull();

    const origCrypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: undefined });
    try {
      expect(await generateSealingKey()).toBeNull();
    } finally {
      if (origCrypto) Object.defineProperty(globalThis, "crypto", origCrypto);
    }
  });
});
