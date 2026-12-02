import { HARBOR_ANCHOR, type MapPoint } from "@/canvas";
import type { SootVariant } from "@/components/landing/InkStage";
import type { Org, OrgMember } from "@/lib/orgs";

export const SOOT_VARIANTS: readonly SootVariant[] = [
  "nehru",
  "blazer",
  "courier",
  "cape",
  "coat",
  "sari",
];

/** Deterministic soot character variant derived from a member ID. */
export function sootVariantForMember(memberId: string): SootVariant {
  let hash = 2166136261;
  for (let i = 0; i < memberId.length; i++) {
    hash ^= memberId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = (hash >>> 0) % SOOT_VARIANTS.length;
  return SOOT_VARIANTS[index] as SootVariant;
}

/** Formats a member's display name, falling back to a short ID when no profile name is set. */
export function memberDisplayName(member: OrgMember): string {
  const trimmed = member.name?.trim() ?? "";
  if (trimmed.length > 0) return trimmed;
  return `Member ${member.id.slice(-6)}`;
}

/** Formats a compact first-name label for map ribbons. */
export function memberShortLabel(member: OrgMember): string {
  const full = memberDisplayName(member);
  const first = full.split(/\s+/)[0] as string;
  return first.length > 14 ? `${first.slice(0, 13)}…` : first;
}

/** Formats remaining sandbox time in plain language. */
export function formatSandboxTimeLeft(
  org: Org,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): string {
  if (org.status === "expired") return "Expired";
  if (org.expiresAt === undefined) return "Active";
  const remaining = org.expiresAt - nowSeconds;
  if (remaining <= 0) return "Expired";
  const days = Math.ceil(remaining / 86400);
  if (days > 1) return `${days} days left`;
  const hours = Math.max(1, Math.ceil(remaining / 3600));
  return hours === 1 ? "1 hour left" : `${hours} hours left`;
}

/** Formats a Unix timestamp in seconds as a readable calendar date. */
export function formatUnixDate(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

// Organic land spots across the map, staying clear of the top bar, harbor text, and bay.
const MILLING_SLOTS: readonly MapPoint[] = [
  { x: 0.415, y: 0.555 },
  { x: 0.33, y: 0.47 },
  { x: 0.655, y: 0.465 },
  { x: 0.23, y: 0.525 },
  { x: 0.565, y: 0.385 },
  { x: 0.39, y: 0.365 },
  { x: 0.745, y: 0.515 },
  { x: 0.255, y: 0.4 },
  { x: 0.715, y: 0.38 },
  { x: 0.165, y: 0.465 },
  { x: 0.485, y: 0.335 },
  { x: 0.295, y: 0.585 },
  { x: 0.615, y: 0.34 },
  { x: 0.81, y: 0.455 },
  { x: 0.14, y: 0.59 },
];

const REVOKED_SLOTS: readonly MapPoint[] = [
  { x: 0.145, y: 0.63 },
  { x: 0.21, y: 0.65 },
  { x: 0.83, y: 0.585 },
  { x: 0.855, y: 0.515 },
];

export interface MillingMember {
  member: OrgMember;
  variant: SootVariant;
  pos: MapPoint;
  isCurrentUser: boolean;
  bobDelaySec: number;
}

export interface MillingLayout {
  visible: MillingMember[];
  hiddenCount: number;
}

/**
 * Places organization members organically across the open map without implying
 * artificial city or team groupings. Overflow members beyond the curated spots
 * are summarized as `hiddenCount`, and any search-matched overflow member is
 * automatically brought into view.
 */
export function computeMillingMemberPositions(
  members: readonly OrgMember[],
  currentUserId: string | null,
  spotlightIds?: ReadonlySet<string> | null,
): MillingLayout {
  const rank = (member: OrgMember): number => {
    if (member.id === currentUserId) return 0;
    if (member.status !== "active") return 3;
    return member.admin ? 1 : 2;
  };
  const sorted = [...members].sort((a, b) => rank(a) - rank(b) || a.createdAt - b.createdAt);

  const visible: MillingMember[] = [];
  let activeIdx = 0;
  let revokedIdx = 0;
  let hiddenCount = 0;

  for (let i = 0; i < sorted.length; i++) {
    const member = sorted[i] as OrgMember;
    const variant = sootVariantForMember(member.id);
    const isCurrentUser = member.id === currentUserId;
    const bobDelaySec = ((i * 0.47) % 2.6) * -1;

    if (isCurrentUser) {
      visible.push({
        member,
        variant,
        pos: { x: HARBOR_ANCHOR.x + 0.048, y: HARBOR_ANCHOR.y - 0.055 },
        isCurrentUser: true,
        bobDelaySec,
      });
      continue;
    }

    if (member.status === "revoked") {
      const slot = REVOKED_SLOTS[revokedIdx % REVOKED_SLOTS.length] as MapPoint;
      const tier = Math.floor(revokedIdx / REVOKED_SLOTS.length);
      revokedIdx++;
      visible.push({
        member,
        variant,
        pos: {
          x: Math.min(0.88, Math.max(0.1, slot.x + tier * 0.03)),
          y: Math.min(0.67, Math.max(0.28, slot.y - tier * 0.025)),
        },
        isCurrentUser: false,
        bobDelaySec,
      });
      continue;
    }

    if (activeIdx < MILLING_SLOTS.length) {
      const slot = MILLING_SLOTS[activeIdx] as MapPoint;
      activeIdx++;
      visible.push({
        member,
        variant,
        pos: slot,
        isCurrentUser: false,
        bobDelaySec,
      });
      continue;
    }

    const overflowIndex = activeIdx - MILLING_SLOTS.length;
    activeIdx++;
    if (spotlightIds?.has(member.id)) {
      const fallback = MILLING_SLOTS[overflowIndex % MILLING_SLOTS.length] as MapPoint;
      visible.push({
        member,
        variant,
        pos: {
          x: Math.min(0.84, fallback.x + 0.03),
          y: Math.min(0.6, fallback.y + 0.03),
        },
        isCurrentUser: false,
        bobDelaySec,
      });
    } else {
      hiddenCount++;
    }
  }

  return { visible, hiddenCount };
}

const SANDBOX_SLOTS: readonly MapPoint[] = [
  { x: 0.34, y: 0.74 },
  { x: 0.71, y: 0.735 },
  { x: 0.525, y: 0.83 },
  { x: 0.38, y: 0.85 },
  { x: 0.67, y: 0.84 },
  { x: 0.825, y: 0.82 },
];

export interface PositionedSandbox {
  org: Org;
  pos: MapPoint;
}

/** Computes world-map coordinates in Susu Bay for sandboxes and the "+ New sandbox" button. */
export function computeSandboxPositions(sandboxes: readonly Org[]): {
  sandboxes: PositionedSandbox[];
  createPos: MapPoint;
} {
  const positioned: PositionedSandbox[] = sandboxes.map((org, index) => {
    const base = SANDBOX_SLOTS[index % SANDBOX_SLOTS.length] as MapPoint;
    const tier = Math.floor(index / SANDBOX_SLOTS.length);
    return {
      org,
      pos: {
        x: Math.min(0.88, Math.max(0.12, base.x + tier * 0.03)),
        y: Math.min(0.9, base.y + tier * 0.02),
      },
    };
  });

  const createSlot = SANDBOX_SLOTS[sandboxes.length % SANDBOX_SLOTS.length] as MapPoint;
  return {
    sandboxes: positioned,
    createPos: sandboxes.length < SANDBOX_SLOTS.length ? createSlot : { x: 0.495, y: 0.86 },
  };
}
