/**
 * Client-side HPKE opening for authsu sealed secrets (see authsu `internal/seal`).
 *
 * Implements RFC 9180 Base mode with the single suite authsu supports:
 * DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, AES-128-GCM.
 *
 * Wire formats (unpadded base64url):
 *   - recipient (`publicKey`): suite byte (1) || 32-byte X25519 public key (44 chars)
 *   - sealed (`sealed`):       suite byte (1) || 32-byte ephemeral public key || ciphertext + 16-byte tag
 *
 * Never throws; failures return `null`.
 */

const SUITE_X25519 = 1;
const KEY_LEN = 32;
const TAG_LEN = 16;
const MIN_SEALED_LEN = 1 + KEY_LEN + TAG_LEN;

const AES_KEY_LEN = 16;
const NONCE_LEN = 12;
const HASH_LEN = 32;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const HPKE_VERSION = encoder.encode("HPKE-v1");
const INFO = encoder.encode("authsu secret v1");
const EMPTY = new Uint8Array(0);
const ZERO_SALT = new Uint8Array(HASH_LEN);
const ONE = new Uint8Array([1]);

const KEM_SUITE_ID = new Uint8Array([0x4b, 0x45, 0x4d, 0x00, 0x20]); // "KEM" || 0x0020
const HPKE_SUITE_ID = new Uint8Array([
  0x48,
  0x50,
  0x4b,
  0x45, // "HPKE"
  0x00,
  0x20, // KEM: DHKEM(X25519, HKDF-SHA256)
  0x00,
  0x01, // KDF: HKDF-SHA256
  0x00,
  0x01, // AEAD: AES-128-GCM
]);

const LABEL_EAE_PRK = encoder.encode("eae_prk");
const LABEL_SHARED_SECRET = encoder.encode("shared_secret");
const LABEL_PSK_ID_HASH = encoder.encode("psk_id_hash");
const LABEL_INFO_HASH = encoder.encode("info_hash");
const LABEL_SECRET = encoder.encode("secret");
const LABEL_KEY = encoder.encode("key");
const LABEL_BASE_NONCE = encoder.encode("base_nonce");

export interface SealingKey {
  /** 44-character unpadded base64url recipient sent as `publicKey`. */
  publicKey: string;
  /** Decrypts a `sealed` value returned by authsu, or returns `null` on failure. */
  open(sealed: string): Promise<string | null>;
}

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (value.length === 0 || value.length % 4 === 1 || !BASE64URL_PATTERN.test(value)) {
    return null;
  }
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = "=".repeat((4 - (padded.length % 4)) % 4);
  try {
    const binary = atob(padded + padding);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function u16be(value: number): Uint8Array {
  return new Uint8Array([(value >> 8) & 0xff, value & 0xff]);
}

async function hmacSha256(
  subtle: SubtleCrypto,
  key: Uint8Array<ArrayBuffer>,
  data: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const cryptoKey = await subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const sig = await subtle.sign("HMAC", cryptoKey, data);
  return new Uint8Array(sig);
}

async function labeledExtract(
  subtle: SubtleCrypto,
  salt: Uint8Array,
  suiteId: Uint8Array,
  label: Uint8Array,
  ikm: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const effectiveSalt = concat(salt.byteLength > 0 ? salt : ZERO_SALT);
  const labeledIkm = concat(HPKE_VERSION, suiteId, label, ikm);
  return hmacSha256(subtle, effectiveSalt, labeledIkm);
}

async function labeledExpand(
  subtle: SubtleCrypto,
  prk: Uint8Array<ArrayBuffer>,
  suiteId: Uint8Array,
  label: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  // All lengths in this suite (12, 16, 32) fit in a single SHA-256 HMAC block.
  const labeledInfo = concat(u16be(length), HPKE_VERSION, suiteId, label, info, ONE);
  const block = await hmacSha256(subtle, prk, labeledInfo);
  return new Uint8Array(block.buffer.slice(0, length));
}

async function openSealed(
  subtle: SubtleCrypto,
  privateKey: CryptoKey,
  publicKeyRaw: Uint8Array,
  sealed: string,
): Promise<string | null> {
  const raw = fromBase64Url(sealed);
  if (!raw || raw.byteLength < MIN_SEALED_LEN || raw[0] !== SUITE_X25519) {
    return null;
  }

  const enc = new Uint8Array(raw.buffer.slice(1, 1 + KEY_LEN));
  const ciphertext = new Uint8Array(raw.buffer.slice(1 + KEY_LEN));

  try {
    const encKey = await subtle.importKey("raw", enc, "X25519", false, []);
    const dhBits = await subtle.deriveBits({ name: "X25519", public: encKey }, privateKey, 256);
    const dh = new Uint8Array(dhBits);

    const kemContext = concat(enc, publicKeyRaw);
    const eaePrk = await labeledExtract(subtle, EMPTY, KEM_SUITE_ID, LABEL_EAE_PRK, dh);
    const sharedSecret = await labeledExpand(
      subtle,
      eaePrk,
      KEM_SUITE_ID,
      LABEL_SHARED_SECRET,
      kemContext,
      HASH_LEN,
    );

    const pskIdHash = await labeledExtract(subtle, EMPTY, HPKE_SUITE_ID, LABEL_PSK_ID_HASH, EMPTY);
    const infoHash = await labeledExtract(subtle, EMPTY, HPKE_SUITE_ID, LABEL_INFO_HASH, INFO);
    const keyScheduleContext = concat(new Uint8Array([0]), pskIdHash, infoHash);

    const secret = await labeledExtract(subtle, sharedSecret, HPKE_SUITE_ID, LABEL_SECRET, EMPTY);
    const key = await labeledExpand(
      subtle,
      secret,
      HPKE_SUITE_ID,
      LABEL_KEY,
      keyScheduleContext,
      AES_KEY_LEN,
    );
    const nonce = await labeledExpand(
      subtle,
      secret,
      HPKE_SUITE_ID,
      LABEL_BASE_NONCE,
      keyScheduleContext,
      NONCE_LEN,
    );

    const aesKey = await subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
    const plaintext = await subtle.decrypt(
      { name: "AES-GCM", iv: nonce, additionalData: EMPTY },
      aesKey,
      ciphertext,
    );
    return decoder.decode(plaintext);
  } catch {
    return null;
  }
}

function defaultSubtle(): SubtleCrypto | undefined {
  return globalThis.crypto?.subtle;
}

/**
 * Generates an ephemeral X25519 sealing key pair for a single request.
 * Returns `null` when Web Crypto X25519 is unavailable.
 */
export async function generateSealingKey(
  subtle: SubtleCrypto | undefined = defaultSubtle(),
): Promise<SealingKey | null> {
  if (!subtle) return null;
  try {
    const keyPair = (await subtle.generateKey({ name: "X25519" }, false, [
      "deriveBits",
    ])) as CryptoKeyPair;
    const rawPublic = new Uint8Array(await subtle.exportKey("raw", keyPair.publicKey));
    const recipient = concat(new Uint8Array([SUITE_X25519]), rawPublic);
    return {
      publicKey: toBase64Url(recipient),
      open: (sealed) => openSealed(subtle, keyPair.privateKey, rawPublic, sealed),
    };
  } catch {
    return null;
  }
}
