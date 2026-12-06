/**
 * Shared WebAuthn assertion and credential-guard primitives used by passkey login,
 * registration, and privileged-operation approvals.
 */

export type RequestOptionsJSON = Parameters<
  typeof PublicKeyCredential.parseRequestOptionsFromJSON
>[0];

/** The WebAuthn assertion surface; injectable so tests need no browser. */
export type LoginCredentialsApi = {
  get(options: { publicKey: PublicKeyCredentialRequestOptions }): Promise<Credential | null>;
};

/** The slice of PublicKeyCredential statics used for assertions. */
export type LoginWebAuthnStatics = {
  parseRequestOptionsFromJSON(options: RequestOptionsJSON): PublicKeyCredentialRequestOptions;
};

export type WebAuthnAssertionDeps = {
  credentials?: LoginCredentialsApi;
  statics?: LoginWebAuthnStatics;
};

export type ResolvedAssertionApi = {
  credentials: LoginCredentialsApi;
  statics: LoginWebAuthnStatics;
};

export type AssertionFailureCode = "cancelled" | "authenticator_failed";

export type AssertionResult =
  | { ok: true; credential: unknown }
  | { ok: false; code: AssertionFailureCode | "unknown" };

/** Maps a failure from navigator.credentials.get to a UI category. */
export function classifyAssertionError(error: unknown): AssertionFailureCode {
  const name = (error as { name?: unknown } | null)?.name;
  // NotAllowedError covers cancel, timeout and "no passkey"; browsers do not tell them apart.
  if (name === "NotAllowedError" || name === "AbortError") return "cancelled";
  return "authenticator_failed";
}

export const isRequestOptions = (body: unknown): body is { publicKey: RequestOptionsJSON } => {
  const publicKey = (body as { publicKey?: unknown } | null | undefined)?.publicKey;
  return typeof publicKey === "object" && publicKey !== null;
};

export const isPublicKeyCredential = (
  credential: Credential | null,
): credential is PublicKeyCredential & { toJSON(): unknown } =>
  credential !== null &&
  credential.type === "public-key" &&
  typeof (credential as { toJSON?: unknown }).toJSON === "function";

/** Resolves the WebAuthn assertion APIs, or returns null when unsupported. */
export function resolveAssertionApi(deps: WebAuthnAssertionDeps = {}): ResolvedAssertionApi | null {
  const credentials = deps.credentials ?? globalThis.navigator?.credentials;
  const statics = deps.statics ?? globalThis.PublicKeyCredential;
  if (
    typeof credentials?.get !== "function" ||
    typeof statics?.parseRequestOptionsFromJSON !== "function"
  ) {
    return null;
  }
  return { credentials, statics };
}

/**
 * Parses a server `/begin` response, prompts for a passkey assertion, and returns its
 * serialized JSON payload (`credential.toJSON()`). Never throws.
 */
export async function runPasskeyAssertion(
  beginBody: unknown,
  api: ResolvedAssertionApi,
): Promise<AssertionResult> {
  if (!isRequestOptions(beginBody)) return { ok: false, code: "unknown" };

  let credential: Credential | null;
  try {
    const publicKey = api.statics.parseRequestOptionsFromJSON(beginBody.publicKey);
    credential = await api.credentials.get({ publicKey });
  } catch (error) {
    return { ok: false, code: classifyAssertionError(error) };
  }
  if (!isPublicKeyCredential(credential)) {
    return { ok: false, code: "authenticator_failed" };
  }
  return { ok: true, credential: credential.toJSON() };
}
