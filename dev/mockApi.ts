import type { IncomingMessage, ServerResponse } from "node:http";

/** Seals a mock secret using RFC 9180 HPKE Base mode (X25519 / HKDF-SHA256 / AES-128-GCM). */
async function sealMockSecret(rawPublicKey: Uint8Array, plaintext: string): Promise<string> {
  const subtle = globalThis.crypto.subtle;
  const encoder = new TextEncoder();
  const hpkeVersion = encoder.encode("HPKE-v1");
  const kemSuiteId = new Uint8Array([0x4b, 0x45, 0x4d, 0x00, 0x20]);
  const hpkeSuiteId = new Uint8Array([0x48, 0x50, 0x4b, 0x45, 0x00, 0x20, 0x00, 0x01, 0x00, 0x01]);
  const empty = new Uint8Array(0);
  const zeroSalt = new Uint8Array(32);

  const concat = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
    const out = new Uint8Array(new ArrayBuffer(parts.reduce((sum, p) => sum + p.byteLength, 0)));
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.byteLength;
    }
    return out;
  };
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

  const pkR = concat(rawPublicKey);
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
  return Buffer.from(concat(new Uint8Array([1]), enc, ct)).toString("base64url");
}

/**
 * Dev-only Connect middleware for `MOCK_API=1 pnpm dev`.
 *
 * Serves canned JSON responses for `/api/*` so every UI route and state can be driven in a
 * browser without running `authsu` on :8787. Production builds (`rsbuild build`) never load this.
 *
 * Scenario selection (highest priority first):
 *   1. `?mock=<scenario>` on the page URL (read from `Referer`)
 *   2. `susu_mock=<scenario>` cookie
 *   3. `MOCK_SCENARIO` environment variable (defaults to `"ready"`)
 *
 * Scenarios:
 *   - `ready` (default): signed in, 2 active agents, 2 API keys, valid OAuth request
 *   - `empty`: signed in, 0 agents, 0 API keys, valid OAuth request
 *   - `signed-out`: 401 on session/agents/keys, 200 on `/api/oauth/request`
 *   - `invalid`: 400 `invalid_oauth_request` on `/api/oauth/request` and `/api/oauth/consent`
 *   - `agents-error`: signed in, 500 `unavailable` on `/api/agent`
 */
export type MockScenario =
  | "ready"
  | "empty"
  | "signed-out"
  | "invalid"
  | "agents-error"
  | "forbidden";

const SCENARIOS: ReadonlySet<string> = new Set<MockScenario>([
  "ready",
  "empty",
  "signed-out",
  "invalid",
  "agents-error",
  "forbidden",
]);

function parseScenario(value: string | null | undefined): MockScenario | null {
  return value && SCENARIOS.has(value) ? (value as MockScenario) : null;
}

function resolveScenario(req: IncomingMessage): MockScenario {
  const referer = req.headers.referer;
  if (referer) {
    try {
      const fromReferer = parseScenario(new URL(referer).searchParams.get("mock"));
      if (fromReferer) return fromReferer;
    } catch {
      // Ignore malformed Referer headers.
    }
  }

  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    for (const part of cookieHeader.split(";")) {
      const [rawName, ...rest] = part.trim().split("=");
      if (rawName === "susu_mock") {
        const fromCookie = parseScenario(decodeURIComponent(rest.join("=")));
        if (fromCookie) return fromCookie;
      }
    }
  }

  return parseScenario(process.env.MOCK_SCENARIO) ?? "ready";
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function readRawBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", () => resolve(Buffer.alloc(0)));
  });
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readRawBody(req);
  try {
    const parsed = JSON.parse(raw.toString("utf8")) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const DEMO_OAUTH_REQUEST = {
  clientName: "Claude Code",
  clientHost: "claude.ai",
  clientId: "https://claude.ai/oauth/client.json",
  redirectHost: "localhost:54321",
  resource: "https://app.susu.dev",
  resourceName: "Susu Pages",
  scopes: ["pages:read", "pages:write", "mcp:read", "mcp:write"],
  openid: false,
  expiresAt: Math.floor(Date.now() / 1000) + 600,
};

interface MockAgent {
  id: string;
  name: string;
  scopes: string[];
  appScopes: string[];
  status: "active" | "revoked";
  revokedAt?: number;
  createdAt: number;
  labels: string[];
  sandboxId?: string;
  picture?: string;
}

function createInitialAgents(): MockAgent[] {
  return [
    {
      id: "ag_demo_1",
      name: "Claude Code",
      scopes: ["agent:read", "org:read", "directory:read", "sandbox:create", "sandbox:revoke"],
      appScopes: ["pages:read", "pages:write", "mcp:read", "mcp:write"],
      status: "active",
      createdAt: NOW_SECONDS - 42 * DAY_SECONDS,
      labels: ["cli"],
      picture: "/picture/sprite?variant=courier",
    },
    {
      id: "ag_demo_2",
      name: "Researcher",
      scopes: ["agent:read", "org:read"],
      appScopes: ["pages:read", "mcp:read"],
      status: "active",
      createdAt: NOW_SECONDS - 18 * DAY_SECONDS,
      labels: [],
      picture: "/picture/monogram?text=RS&theme=indigo",
    },
    {
      id: "ag_demo_3",
      name: "Staging Runner",
      scopes: ["agent:read", "org:read"],
      appScopes: ["pages:read", "pages:write"],
      status: "active",
      createdAt: NOW_SECONDS - 4 * DAY_SECONDS,
      labels: ["ci"],
      sandboxId: "org_sbx_1",
      picture: "/picture/sprite?variant=cape",
    },
    {
      id: "ag_demo_5",
      name: "QA Sweeper",
      scopes: ["agent:read"],
      appScopes: ["pages:read"],
      status: "active",
      createdAt: NOW_SECONDS - 2 * DAY_SECONDS,
      labels: ["qa"],
      sandboxId: "org_sbx_3",
      picture: "/picture/monogram?text=QA&theme=moss",
    },
    {
      id: "ag_demo_4",
      name: "Old Triage Bot",
      scopes: ["agent:read"],
      appScopes: ["pages:read"],
      status: "revoked",
      createdAt: NOW_SECONDS - 90 * DAY_SECONDS,
      revokedAt: NOW_SECONDS - 10 * DAY_SECONDS,
      labels: [],
      picture: "/picture/sprite?variant=coat",
    },
  ];
}

const NOW_SECONDS = Math.floor(Date.now() / 1000);
const DAY_SECONDS = 86400;

interface MockOrg {
  id: string;
  kind: "standard" | "sandbox";
  name: string;
  createdBy: string;
  createdAt: number;
  expiresAt?: number;
  status: "active" | "expired" | "deleted";
}

interface MockMember {
  id: string;
  orgId: string;
  name?: string;
  picture?: string;
  admin: boolean;
  status: "active" | "revoked";
  createdAt: number;
  revokedAt?: number;
}

function createInitialOrgs(): MockOrg[] {
  return [
    {
      id: "org_demo",
      kind: "standard",
      name: "Acme Studio",
      createdBy: "user_demo",
      createdAt: NOW_SECONDS - 180 * DAY_SECONDS,
      status: "active",
    },
    {
      id: "org_sbx_1",
      kind: "sandbox",
      name: "Staging",
      createdBy: "user_demo",
      createdAt: NOW_SECONDS - 5 * DAY_SECONDS,
      expiresAt: NOW_SECONDS + 25 * DAY_SECONDS,
      status: "active",
    },
    {
      id: "org_sbx_2",
      kind: "sandbox",
      name: "Docs Preview",
      createdBy: "user_demo",
      createdAt: NOW_SECONDS - 18 * DAY_SECONDS,
      expiresAt: NOW_SECONDS + 12 * DAY_SECONDS,
      status: "active",
    },
    {
      id: "org_sbx_3",
      kind: "sandbox",
      name: "QA Lab",
      createdBy: "user_demo",
      createdAt: NOW_SECONDS - 9 * DAY_SECONDS,
      expiresAt: NOW_SECONDS + 21 * DAY_SECONDS,
      status: "active",
    },
    {
      id: "org_sbx_4",
      kind: "sandbox",
      name: "Release Prep",
      createdBy: "user_demo",
      createdAt: NOW_SECONDS - 2 * DAY_SECONDS,
      expiresAt: NOW_SECONDS + 28 * DAY_SECONDS,
      status: "active",
    },
  ];
}

function createInitialMembers(): MockMember[] {
  return [
    {
      id: "user_demo",
      orgId: "org_demo",
      name: "Demo User",
      picture: "/picture/monogram?text=DU&theme=vermilion",
      admin: true,
      status: "active",
      createdAt: NOW_SECONDS - 180 * DAY_SECONDS,
    },
    {
      id: "user_hana",
      orgId: "org_demo",
      name: "Hana Takahashi",
      picture: "/picture/sprite?variant=sari",
      admin: true,
      status: "active",
      createdAt: NOW_SECONDS - 165 * DAY_SECONDS,
    },
    {
      id: "user_mira",
      orgId: "org_demo",
      name: "Mira Solis",
      picture: "/picture/monogram?text=MS&theme=indigo",
      admin: false,
      status: "active",
      createdAt: NOW_SECONDS - 140 * DAY_SECONDS,
    },
    {
      id: "user_kofi",
      orgId: "org_demo",
      name: "Kofi Mensah",
      picture: "/picture/monogram?text=KM&theme=ochre",
      admin: false,
      status: "active",
      createdAt: NOW_SECONDS - 115 * DAY_SECONDS,
    },
    {
      id: "user_soren",
      orgId: "org_demo",
      name: "Soren Lindqvist",
      admin: false,
      status: "active",
      createdAt: NOW_SECONDS - 92 * DAY_SECONDS,
    },
    {
      id: "user_priya",
      orgId: "org_demo",
      name: "Priya Nair",
      admin: false,
      status: "active",
      createdAt: NOW_SECONDS - 74 * DAY_SECONDS,
    },
    {
      id: "user_tomas",
      orgId: "org_demo",
      name: "Tomas Vega",
      admin: false,
      status: "active",
      createdAt: NOW_SECONDS - 51 * DAY_SECONDS,
    },
    {
      id: "user_lin",
      orgId: "org_demo",
      name: "Lin Wei",
      admin: false,
      status: "active",
      createdAt: NOW_SECONDS - 33 * DAY_SECONDS,
    },
    {
      id: "user_amara",
      orgId: "org_demo",
      name: "Amara Okafor",
      admin: false,
      status: "active",
      createdAt: NOW_SECONDS - 19 * DAY_SECONDS,
    },
    {
      id: "user_jules",
      orgId: "org_demo",
      name: "Jules Moreau",
      admin: false,
      status: "revoked",
      createdAt: NOW_SECONDS - 150 * DAY_SECONDS,
      revokedAt: NOW_SECONDS - 22 * DAY_SECONDS,
    },
  ];
}

let mockAgents: MockAgent[] = createInitialAgents();
let mockOrgs: MockOrg[] = createInitialOrgs();
let mockMembers: MockMember[] = createInitialMembers();
let mockProfile = {
  id: "user_demo",
  orgId: "org_demo",
  role: "admin",
  name: "Demo User",
  email: "demo@susu.dev",
  picture: "/picture/monogram?text=DU&theme=vermilion",
};
interface MockLibraryPicture {
  id: string;
  token: string;
  url: string;
  descriptor: string;
  createdAt: number;
}

const mockUploadedPictures = new Map<string, { body: Buffer; contentType: string }>();
let mockLibraryPictures: MockLibraryPicture[] = [];
let mockPictureCounter = 1;

function countPictureInUse(url: string): number {
  let count = 0;
  if (mockProfile.picture === url) count += 1;
  for (const agent of mockAgents) {
    if (agent.status === "active" && agent.picture === url) count += 1;
  }
  return count;
}

function presentLibraryPicture(item: MockLibraryPicture) {
  return {
    id: item.id,
    url: item.url,
    descriptor: item.descriptor,
    inUse: countPictureInUse(item.url),
    createdAt: item.createdAt,
  };
}

const DEFAULT_MOCK_MONOGRAM = { start: "#d85a3f", end: "#9f2d1b", ink: "#fdf8f0" };

const MOCK_MONOGRAM_THEMES: Record<string, { start: string; end: string; ink: string }> = {
  vermilion: DEFAULT_MOCK_MONOGRAM,
  indigo: { start: "#3c5d87", end: "#1f334f", ink: "#f6f2e9" },
  moss: { start: "#4b7858", end: "#2b4c35", ink: "#f6f3ea" },
  ochre: { start: "#cf8a32", end: "#8d5518", ink: "#fdf8ef" },
  plum: { start: "#7d4a68", end: "#4d293e", ink: "#fbf4f0" },
  slate: { start: "#525d6b", end: "#2b323b", ink: "#f5f2eb" },
};

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function mockMonogramSvg(theme: string, text: string): string {
  const palette = MOCK_MONOGRAM_THEMES[theme] ?? DEFAULT_MOCK_MONOGRAM;
  const fontSize = Array.from(text).length === 3 ? 50 : 72;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${palette.start}"/><stop offset="1" stop-color="${palette.end}"/></linearGradient></defs><circle cx="80" cy="80" r="80" fill="url(#g)"/><text x="80" y="80" fill="${palette.ink}" font-family="system-ui,sans-serif" font-size="${fontSize}" font-weight="700" letter-spacing="1.5" text-anchor="middle" dominant-baseline="central">${escapeXml(text)}</text></svg>`;
}

function resolveMockPicture(value: string): string | null {
  if (value.startsWith("picture:")) {
    const id = value.slice("picture:".length);
    const match = mockLibraryPictures.find((item) => item.id === id);
    return match ? match.url : null;
  }
  if (value.startsWith("sprite:")) {
    const variant = value.slice("sprite:".length);
    return `/picture/sprite?variant=${encodeURIComponent(variant)}`;
  }
  if (value.startsWith("monogram:")) {
    const rest = value.slice("monogram:".length);
    const sep = rest.indexOf(":");
    if (sep > 0) {
      const theme = rest.slice(0, sep);
      const text = rest.slice(sep + 1);
      const query = new URLSearchParams({ text, theme });
      return `/picture/monogram?${query.toString()}`;
    }
  }
  return value;
}

function syncDemoUserMember(): void {
  mockMembers = mockMembers.map((member) =>
    member.id === mockProfile.id
      ? {
          ...member,
          name: mockProfile.name,
          ...(mockProfile.picture !== ""
            ? { picture: mockProfile.picture }
            : { picture: undefined }),
        }
      : member,
  );
}

const DEMO_KEYS = [
  {
    id: "key_demo_1",
    name: "Local CLI",
    scopes: ["key:read", "agent:read", "sandbox:create"],
    status: "active",
    createdAt: 1732800000,
    expiresAt: 1740576000,
  },
  {
    id: "key_demo_2",
    name: "CI Deploy",
    scopes: ["sandbox:create", "sandbox:revoke"],
    status: "revoked",
    createdAt: 1732000000,
    expiresAt: 1739776000,
    revokedAt: 1732500000,
  },
];

export function mockApiMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
): void {
  const rawUrl = req.url ?? "";
  if (
    !rawUrl.startsWith("/api/") &&
    !rawUrl.startsWith("/picture/") &&
    rawUrl !== "/oauth/userinfo" &&
    !rawUrl.startsWith("/oauth/userinfo?")
  ) {
    next();
    return;
  }

  const url = new URL(rawUrl, "http://localhost:3000");
  const path = url.pathname;
  const method = (req.method ?? "GET").toUpperCase();
  const scenario = resolveScenario(req);

  if (path === "/picture/sprite" && (method === "GET" || method === "HEAD")) {
    const variant = url.searchParams.get("variant") ?? "";
    if (!variant) {
      sendJson(res, 400, { error: { code: "invalid_picture" } });
      return;
    }
    res.statusCode = 302;
    res.setHeader("Location", `/soots/sumi/${encodeURIComponent(variant)}-160.webp`);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end();
    return;
  }

  if (path === "/picture/monogram" && (method === "GET" || method === "HEAD")) {
    const theme = url.searchParams.get("theme") ?? "";
    const text = url.searchParams.get("text") ?? "";
    if (!theme || !text) {
      sendJson(res, 400, { error: { code: "invalid_picture" } });
      return;
    }
    const svg = mockMonogramSvg(theme, text);
    res.statusCode = 200;
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(method === "HEAD" ? undefined : svg);
    return;
  }

  const pictureServeMatch = /^\/picture\/([^/]+)\/(64|256)$/.exec(path);
  if (pictureServeMatch && (method === "GET" || method === "HEAD")) {
    const token = pictureServeMatch[1] ?? "";
    const stored = mockUploadedPictures.get(token);
    if (!stored) {
      sendJson(res, 404, { error: { code: "picture_not_found" } });
      return;
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", stored.contentType);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(method === "HEAD" ? undefined : stored.body);
    return;
  }

  const isPictureUploadRoute = method === "POST" && path === "/api/pictures";

  if (method !== "GET" && method !== "HEAD") {
    const contentType = req.headers["content-type"];
    const mediaType =
      typeof contentType === "string" ? contentType.split(";")[0]?.trim().toLowerCase() : "";
    if (isPictureUploadRoute) {
      if (mediaType !== "image/png" && mediaType !== "image/jpeg" && mediaType !== "image/webp") {
        sendJson(res, 415, {
          error: {
            code: "unsupported_media_type",
            message: "request Content-Type must be image/png, image/jpeg, or image/webp",
          },
        });
        return;
      }
    } else if (mediaType !== "application/json") {
      sendJson(res, 415, {
        error: {
          code: "unsupported_media_type",
          message: "request Content-Type must be application/json",
        },
      });
      return;
    }
  }

  if (path === "/oauth/userinfo" && method === "GET") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: "unauthenticated" });
    } else {
      sendJson(res, 200, {
        sub: mockProfile.id,
        oid: mockProfile.orgId,
        name: mockProfile.name,
        email: mockProfile.email,
        email_verified: false,
        ...(mockProfile.picture !== "" ? { picture: mockProfile.picture } : {}),
      });
    }
    return;
  }

  if (path === "/api/profile") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    if (method === "GET") {
      sendJson(res, 200, {
        ...mockProfile,
        ...(mockProfile.picture !== "" ? { picture: mockProfile.picture } : { picture: undefined }),
      });
      return;
    }
    if (method === "PATCH") {
      void readJsonBody(req).then((body) => {
        const nextName = typeof body.name === "string" ? body.name.trim() : undefined;
        if (nextName !== undefined && nextName.length === 0) {
          sendJson(res, 400, { error: { code: "invalid_name" } });
          return;
        }
        const rawPicture =
          body.picture === null ? "" : typeof body.picture === "string" ? body.picture : undefined;
        let nextPicture = rawPicture;
        if (typeof rawPicture === "string" && rawPicture !== "") {
          const resolved = resolveMockPicture(rawPicture);
          if (resolved === null) {
            sendJson(res, 404, { error: { code: "picture_not_found" } });
            return;
          }
          nextPicture = resolved;
        }
        if (nextName === undefined && nextPicture === undefined) {
          sendJson(res, 400, { error: { code: "profile_nothing_to_change" } });
          return;
        }
        mockProfile = {
          ...mockProfile,
          ...(nextName !== undefined ? { name: nextName } : {}),
          ...(nextPicture !== undefined ? { picture: nextPicture } : {}),
        };
        syncDemoUserMember();
        sendJson(res, 200, {
          id: mockProfile.id,
          orgId: mockProfile.orgId,
          role: mockProfile.role,
          name: mockProfile.name,
          email: mockProfile.email,
          ...(mockProfile.picture !== "" ? { picture: mockProfile.picture } : {}),
        });
      });
      return;
    }
  }

  if (path === "/api/pictures") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    if (method === "GET") {
      sendJson(res, 200, {
        pictures: mockLibraryPictures.map(presentLibraryPicture),
      });
      return;
    }
    if (method === "POST") {
      if (mockLibraryPictures.length >= 50) {
        sendJson(res, 409, { error: { code: "picture_limit_reached" } });
        return;
      }
      const contentType =
        String(req.headers["content-type"] ?? "image/png")
          .split(";")[0]
          ?.trim()
          .toLowerCase() ?? "image/png";
      void readRawBody(req).then((raw) => {
        if (raw.length === 0) {
          sendJson(res, 400, { error: { code: "invalid_picture_image" } });
          return;
        }
        if (raw.length > 1_048_576) {
          sendJson(res, 413, { error: { code: "body_too_large" } });
          return;
        }
        const seq = mockPictureCounter++;
        const id = `pic_demo_${seq}`;
        const token = String(seq).padStart(32, "0");
        mockUploadedPictures.set(token, { body: raw, contentType });
        const item: MockLibraryPicture = {
          id,
          token,
          url: `/picture/${token}/256`,
          descriptor: `picture:${id}`,
          createdAt: Math.floor(Date.now() / 1000),
        };
        mockLibraryPictures = [item, ...mockLibraryPictures];
        sendJson(res, 201, presentLibraryPicture(item));
      });
      return;
    }
  }

  const pictureItemMatch = /^\/api\/pictures\/([^/]+)$/.exec(path);
  if (pictureItemMatch) {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    const pictureId = decodeURIComponent(pictureItemMatch[1] ?? "");
    const existing = mockLibraryPictures.find((item) => item.id === pictureId);
    if (!existing) {
      sendJson(res, 404, { error: { code: "picture_not_found" } });
      return;
    }
    if (method === "GET") {
      sendJson(res, 200, presentLibraryPicture(existing));
      return;
    }
    if (method === "DELETE") {
      if (countPictureInUse(existing.url) > 0) {
        sendJson(res, 409, { error: { code: "picture_in_use" } });
        return;
      }
      mockLibraryPictures = mockLibraryPictures.filter((item) => item.id !== pictureId);
      mockUploadedPictures.delete(existing.token);
      sendJson(res, 200, presentLibraryPicture(existing));
      return;
    }
  }

  if (path === "/api/logout" && method === "POST") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (path === "/api/oauth/request" && method === "GET") {
    if (scenario === "invalid") {
      sendJson(res, 400, { error: "invalid_oauth_request" });
    } else {
      sendJson(res, 200, DEMO_OAUTH_REQUEST);
    }
    return;
  }

  if (path === "/api/oauth/consent" && method === "POST") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: "unauthenticated" });
    } else if (scenario === "invalid") {
      sendJson(res, 400, { error: "invalid_oauth_request" });
    } else {
      sendJson(res, 200, { redirect: "http://localhost:3000/profile" });
    }
    return;
  }

  if (path === "/api/agent" && method === "GET") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
    } else if (scenario === "agents-error") {
      sendJson(res, 500, { error: { code: "unavailable" } });
    } else {
      sendJson(res, 200, { agents: scenario === "empty" ? [] : mockAgents });
    }
    return;
  }

  const agentGetMatch = /^\/api\/agent\/([^/]+)$/.exec(path);
  if (agentGetMatch && method === "GET") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
    } else if (scenario === "agents-error") {
      sendJson(res, 500, { error: { code: "unavailable" } });
    } else {
      const agentId = decodeURIComponent(agentGetMatch[1] ?? "");
      const found = mockAgents.find((agent) => agent.id === agentId);
      if (!found) {
        sendJson(res, 404, { error: { code: "agent_not_found" } });
      } else {
        sendJson(res, 200, found);
      }
    }
    return;
  }

  if (path === "/api/agent" && method === "POST") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    void readJsonBody(req).then((body) => {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (name.length === 0 || name.length > 256) {
        sendJson(res, 400, { error: { code: "invalid_agent_name" } });
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      const scopes = Array.isArray(body.scopes)
        ? body.scopes.filter((s): s is string => typeof s === "string")
        : ["agent:read", "org:read", "directory:read"];
      const appScopes = Array.isArray(body.appScopes)
        ? body.appScopes.filter((s): s is string => typeof s === "string")
        : [];
      const rawPicture = typeof body.picture === "string" ? body.picture : undefined;
      const picture = rawPicture !== undefined ? resolveMockPicture(rawPicture) : undefined;
      if (picture === null) {
        sendJson(res, 404, { error: { code: "picture_not_found" } });
        return;
      }
      const sandboxId =
        typeof body.sandboxId === "string" && body.sandboxId !== "" ? body.sandboxId : undefined;
      const created: MockAgent = {
        id: `ag_demo_${now}`,
        name,
        scopes,
        appScopes,
        status: "active",
        createdAt: now,
        labels: [],
        ...(sandboxId !== undefined ? { sandboxId } : {}),
        ...(picture !== undefined ? { picture } : {}),
      };
      mockAgents = [created, ...mockAgents];
      sendJson(res, 201, {
        agent: created,
        key: {
          id: `key_ag_${now}`,
          token: `susu_agent_mock_${now}_preview_only`,
          scopes,
          expiresAt: now + 90 * DAY_SECONDS,
        },
      });
    });
    return;
  }

  const agentItemMatch = /^\/api\/agent\/([^/]+)$/.exec(path);
  if (agentItemMatch) {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    const agentId = decodeURIComponent(agentItemMatch[1] ?? "");
    const existing = mockAgents.find((item) => item.id === agentId);
    if (!existing) {
      sendJson(res, 404, { error: { code: "agent_not_found" } });
      return;
    }
    if (method === "GET") {
      sendJson(res, 200, existing);
      return;
    }
    if (method === "PATCH") {
      if (existing.status === "revoked") {
        sendJson(res, 409, { error: { code: "agent_revoked" } });
        return;
      }
      void readJsonBody(req).then((body) => {
        let nextName = existing.name;
        if (body.name !== undefined) {
          const trimmed = typeof body.name === "string" ? body.name.trim() : "";
          if (trimmed.length === 0 || trimmed.length > 256) {
            sendJson(res, 400, { error: { code: "invalid_agent_name" } });
            return;
          }
          nextName = trimmed;
        }
        let nextPicture = existing.picture;
        if (body.picture === null) {
          nextPicture = undefined;
        } else if (typeof body.picture === "string") {
          const resolved = resolveMockPicture(body.picture);
          if (resolved === null) {
            sendJson(res, 404, { error: { code: "picture_not_found" } });
            return;
          }
          nextPicture = resolved;
        }
        const updated: MockAgent = { ...existing, name: nextName };
        if (nextPicture !== undefined) updated.picture = nextPicture;
        else delete updated.picture;
        mockAgents = mockAgents.map((item) => (item.id === agentId ? updated : item));
        sendJson(res, 200, updated);
      });
      return;
    }
    if (method === "DELETE") {
      const updated: MockAgent = {
        ...existing,
        status: "revoked",
        revokedAt: existing.revokedAt ?? Math.floor(Date.now() / 1000),
      };
      mockAgents = mockAgents.map((item) => (item.id === agentId ? updated : item));
      sendJson(res, 200, updated);
      return;
    }
  }

  if (path === "/api/key" && method === "GET") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: "unauthenticated" });
    } else {
      sendJson(res, 200, { keys: scenario === "empty" ? [] : DEMO_KEYS });
    }
    return;
  }

  if (path === "/api/key" && method === "POST") {
    void readJsonBody(req).then(async (body) => {
      if (typeof body.publicKey !== "string" || body.publicKey.length === 0) {
        sendJson(res, 400, {
          error: {
            code: "public_key_required",
            message: "publicKey is required: a secret is only sent sealed to a key",
          },
        });
        return;
      }
      const recipient = Buffer.from(body.publicKey, "base64url");
      if (recipient.length !== 33 || recipient[0] !== 1) {
        sendJson(res, 400, {
          error: {
            code: "invalid_public_key",
            message:
              "publicKey must be exactly 44 base64url characters: the suite byte 1 and a 32-byte X25519 public key",
          },
        });
        return;
      }
      const sealed = await sealMockSecret(
        recipient.subarray(1),
        "susu_key_mock_token_preview_only",
      );
      const now = Math.floor(Date.now() / 1000);
      sendJson(res, 201, {
        id: `key_demo_${now}`,
        name: typeof body.name === "string" ? body.name : "New Key",
        scopes: Array.isArray(body.scopes) ? body.scopes : [],
        status: "active",
        createdAt: now,
        expiresAt: now + 90 * 86400,
        sealed,
      });
    });
    return;
  }

  if (path.startsWith("/api/key/") && (method === "PATCH" || method === "DELETE")) {
    if (method === "DELETE") {
      sendJson(res, 200, {
        ...DEMO_KEYS[0],
        status: "revoked",
        revokedAt: Math.floor(Date.now() / 1000),
      });
      return;
    }
    void readJsonBody(req).then((body) => {
      sendJson(res, 200, {
        ...DEMO_KEYS[0],
        name: typeof body.name === "string" ? body.name : DEMO_KEYS[0]?.name,
      });
    });
    return;
  }

  if (path === "/api/org" && method === "GET") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
    } else if (scenario === "empty") {
      sendJson(res, 200, { orgs: [mockOrgs[0]] });
    } else {
      sendJson(res, 200, { orgs: mockOrgs.filter((org) => org.status !== "deleted") });
    }
    return;
  }

  if (path === "/api/org" && method === "POST") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    void readJsonBody(req).then((body) => {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (name.length === 0 || name.length > 256) {
        sendJson(res, 400, { error: { code: "invalid_org_name" } });
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      const created: MockOrg = {
        id: `org_sbx_${now}`,
        kind: "sandbox",
        name,
        createdBy: "user_demo",
        createdAt: now,
        expiresAt: now + 30 * DAY_SECONDS,
        status: "active",
      };
      mockOrgs = [created, ...mockOrgs];
      sendJson(res, 201, created);
    });
    return;
  }

  const orgDirectoryMatch = /^\/api\/org\/([^/]+)\/directory$/.exec(path);
  if (orgDirectoryMatch && method === "POST") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    const orgId = decodeURIComponent(orgDirectoryMatch[1] ?? "");
    void readJsonBody(req).then((body) => {
      const query = typeof body.query === "string" ? body.query : "";
      const memberId = typeof body.memberId === "string" ? body.memberId : "";
      if (query === "" && memberId !== "") {
        const match = mockMembers.find(
          (m) =>
            m.orgId === orgId &&
            m.id === memberId &&
            m.id !== "user_demo" &&
            m.status === "active" &&
            typeof m.name === "string" &&
            m.name.length > 0,
        );
        sendJson(res, 200, {
          members: match?.name
            ? [
                {
                  id: match.id,
                  name: match.name,
                  ...(match.picture ? { picture: match.picture } : {}),
                },
              ]
            : [],
        });
        return;
      }
      if (memberId !== "" || [...query].length < 2) {
        sendJson(res, 400, { error: { code: "invalid_directory_lookup" } });
        return;
      }
      const needle = query.toLowerCase();
      const matches = mockMembers
        .filter(
          (m) =>
            m.orgId === orgId &&
            m.id !== "user_demo" &&
            m.status === "active" &&
            typeof m.name === "string" &&
            m.name.toLowerCase().includes(needle),
        )
        .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""))
        .slice(0, 10)
        .map((m) => ({
          id: m.id,
          name: m.name ?? "",
          ...(m.picture ? { picture: m.picture } : {}),
        }));
      sendJson(res, 200, { members: matches });
    });
    return;
  }

  const orgMemberMatch = /^\/api\/org\/([^/]+)\/member$/.exec(path);
  if (orgMemberMatch && method === "GET") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    const orgId = decodeURIComponent(orgMemberMatch[1] ?? "");
    const org = mockOrgs.find((item) => item.id === orgId && item.status !== "deleted");
    if (!org) {
      sendJson(res, 404, { error: { code: "org_not_found" } });
      return;
    }
    if (org.kind !== "standard") {
      sendJson(res, 409, { error: { code: "org_not_standard" } });
      return;
    }
    const members =
      scenario === "empty"
        ? mockMembers.filter((m) => m.id === "user_demo")
        : mockMembers.filter((m) => m.orgId === orgId);
    sendJson(res, 200, { members });
    return;
  }

  const orgItemMatch = /^\/api\/org\/([^/]+)$/.exec(path);
  if (orgItemMatch) {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    const orgId = decodeURIComponent(orgItemMatch[1] ?? "");
    const existing = mockOrgs.find((item) => item.id === orgId && item.status !== "deleted");
    if (!existing) {
      sendJson(res, 404, { error: { code: "org_not_found" } });
      return;
    }
    if (method === "GET") {
      sendJson(res, 200, existing);
      return;
    }
    if (method === "PATCH") {
      void readJsonBody(req).then((body) => {
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (name.length === 0 || name.length > 256) {
          sendJson(res, 400, { error: { code: "invalid_org_name" } });
          return;
        }
        const updated: MockOrg = { ...existing, name };
        mockOrgs = mockOrgs.map((item) => (item.id === orgId ? updated : item));
        sendJson(res, 200, updated);
      });
      return;
    }
    if (method === "DELETE") {
      if (existing.kind !== "sandbox") {
        sendJson(res, 409, { error: { code: "org_not_sandbox" } });
        return;
      }
      const deleted: MockOrg = { ...existing, status: "deleted" };
      mockOrgs = mockOrgs.map((item) => (item.id === orgId ? deleted : item));
      sendJson(res, 200, deleted);
      return;
    }
  }

  const memberItemMatch = /^\/api\/member\/([^/]+)$/.exec(path);
  if (memberItemMatch) {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    const memberId = decodeURIComponent(memberItemMatch[1] ?? "");
    const existing = mockMembers.find((item) => item.id === memberId);
    if (!existing) {
      sendJson(res, 404, { error: { code: "member_not_found" } });
      return;
    }
    if (method === "PATCH") {
      void readJsonBody(req).then((body) => {
        if (typeof body.admin !== "boolean") {
          sendJson(res, 400, { error: { code: "invalid_org_admin" } });
          return;
        }
        if (existing.status === "revoked" && body.admin) {
          sendJson(res, 409, { error: { code: "member_revoked" } });
          return;
        }
        const activeAdmins = mockMembers.filter(
          (m) => m.orgId === existing.orgId && m.status === "active" && m.admin,
        );
        if (!body.admin && existing.admin && activeAdmins.length <= 1) {
          sendJson(res, 409, { error: { code: "org_last_admin" } });
          return;
        }
        const updated: MockMember = { ...existing, admin: body.admin };
        mockMembers = mockMembers.map((item) => (item.id === memberId ? updated : item));
        sendJson(res, 200, updated);
      });
      return;
    }
    if (method === "DELETE") {
      if (memberId === "user_demo") {
        sendJson(res, 403, { error: { code: "self_revoke_refused" } });
        return;
      }
      const updated: MockMember = {
        ...existing,
        admin: false,
        status: "revoked",
        revokedAt: Math.floor(Date.now() / 1000),
      };
      mockMembers = mockMembers.map((item) => (item.id === memberId ? updated : item));
      sendJson(res, 200, updated);
      return;
    }
  }

  const approvalBeginMatch = /^\/api\/approval\/([^/]+)\/begin$/.exec(path);
  if (approvalBeginMatch && method === "POST") {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    if (scenario === "forbidden") {
      sendJson(res, 403, { error: { code: "admin_required" } });
      return;
    }
    const approvalId = decodeURIComponent(approvalBeginMatch[1] ?? "");
    if (scenario === "invalid" || approvalId === "apr_demo_missing") {
      sendJson(res, 404, { error: { code: "approval_not_found" } });
      return;
    }
    if (approvalId === "apr_demo_approved") {
      sendJson(res, 409, { error: { code: "approval_decided" } });
      return;
    }
    sendJson(res, 200, {
      publicKey: {
        challenge: "bW9ja19hcHByb3ZhbF9jaGFsbGVuZ2VfZGVtbw",
        rpId: "localhost",
        timeout: 300000,
        userVerification: "required",
        allowCredentials: [],
      },
    });
    return;
  }

  const approvalItemMatch = /^\/api\/approval\/([^/]+)$/.exec(path);
  if (approvalItemMatch && (method === "GET" || method === "PATCH")) {
    if (scenario === "signed-out") {
      sendJson(res, 401, { error: { code: "unauthenticated" } });
      return;
    }
    if (scenario === "forbidden") {
      sendJson(res, 403, { error: { code: "admin_required" } });
      return;
    }
    const approvalId = decodeURIComponent(approvalItemMatch[1] ?? "");
    if (scenario === "invalid" || approvalId === "apr_demo_missing") {
      sendJson(res, 404, { error: { code: "approval_not_found" } });
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    const buildDemoApproval = (status: "pending" | "approved") => {
      const isSealed = approvalId === "apr_demo_sealed";
      const base = {
        id: approvalId,
        route: isSealed ? "POST /api/key" : "DELETE /api/user/{id}",
        status,
        level: isSealed ? "user" : "platform_admin",
        target: isSealed ? { kind: "none" } : { kind: "platform" },
        details: isSealed
          ? {
              name: "Production deploy key",
              scopes: ["sandbox:create", "sandbox:revoke", "org:read"],
              expiresInDays: 90,
            }
          : {
              userId: "0196a3f0-9c2d-7a11-b310-4c9e2f10a8b4",
              email: "jules.moreau@acme.example",
              org: "Acme Studio",
            },
        requester: {
          credentialKind: isSealed ? "oauth_access" : "api_key",
          credentialId: "0196a3e8-4f10-7000-8b2a-9c0011223344",
          agentId: "ag_demo_1",
          ip: "203.0.113.7",
          userAgent: "susu-cli/0.4.2 (darwin; arm64)",
          country: "US",
        },
        ...(isSealed
          ? {
              publicKey: "MCowBQYDK2VwAyEAxK3m8vQ9nR2pL7tW4yZ1cB6fH0jN5sV8uE2gA9dM3kQ",
            }
          : {}),
        createdAt: now - 45,
        expiresAt: status === "approved" ? now + 300 : now + 555,
        ...(status === "approved"
          ? {
              approvedAt: now - 5,
              approver: {
                ip: "198.51.100.9",
                userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
                country: "US",
              },
            }
          : {}),
      };
      return base;
    };

    if (method === "GET") {
      sendJson(
        res,
        200,
        buildDemoApproval(approvalId === "apr_demo_approved" ? "approved" : "pending"),
      );
      return;
    }

    void readJsonBody(req).then((body) => {
      if (body.approved === false) {
        sendJson(res, 200, { id: approvalId, status: "rejected" });
        return;
      }
      if (body.approved === true && body.credential) {
        sendJson(res, 200, buildDemoApproval("approved"));
        return;
      }
      sendJson(res, 400, { error: { code: "invalid_decision" } });
    });
    return;
  }

  if (path === "/api/first-run" && method === "POST") {
    const mode = req.headers["x-mock-first-run"];
    if (mode === "accepted") {
      sendJson(res, 409, {
        error: { code: "invitation_accepted", message: "first-run setup has already completed" },
      });
      return;
    }
    if (mode === "blocked") {
      sendJson(res, 409, {
        error: {
          code: "first_run_blocked",
          message: "first-run setup cannot finish with this database: wipe it and redeploy",
        },
      });
      return;
    }
    if (mode === "missing") {
      sendJson(res, 500, {
        error: { code: "missing_secret", message: "FIRST_RUN_SECRET is missing or invalid" },
      });
      return;
    }
    sendJson(res, 200, { status: "invitation_pending" });
    return;
  }

  if (path === "/api/pre-register" && method === "POST") {
    void readJsonBody(req).then((body) => {
      const code = typeof body.invitationCode === "string" ? body.invitationCode : "";
      if (code.endsWith("bad")) {
        sendJson(res, 400, { error: "invalid_invitation" });
      } else {
        sendJson(res, 200, { org: { name: "Acme Studio", role: "member" } });
      }
    });
    return;
  }

  sendJson(res, 404, { error: "not_found" });
}
