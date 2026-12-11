import { expect, test } from "@rstest/core";
import type { Org, OrgMember } from "@/lib/orgs";
import {
  computeMillingMemberPositions,
  computeSandboxPositions,
  formatSandboxTimeLeft,
  formatUnixDate,
  memberDisplayName,
  memberShortLabel,
  SOOT_VARIANTS,
  sootVariantForMember,
} from "./orgHelpers";

function makeMember(id: string, overrides: Partial<OrgMember> = {}): OrgMember {
  return {
    id,
    orgId: "org-1",
    name: `Member ${id}`,
    admin: false,
    status: "active",
    createdAt: 1700000000,
    ...overrides,
  };
}

function makeSandbox(id: string, overrides: Partial<Org> = {}): Org {
  return {
    id,
    kind: "sandbox",
    name: `Sandbox ${id}`,
    createdBy: "u-1",
    createdAt: 1700000000,
    expiresAt: 1700500000,
    status: "active",
    ...overrides,
  };
}

test("sootVariantForMember deterministically picks a valid soot variant", () => {
  const first = sootVariantForMember("user_hana");
  expect(SOOT_VARIANTS).toContain(first);
  expect(sootVariantForMember("user_hana")).toBe(first);
});

test("memberDisplayName, memberShortLabel, and formatUnixDate format values cleanly", () => {
  expect(memberDisplayName(makeMember("user_123456", { name: "  Hana Takahashi  " }))).toBe(
    "Hana Takahashi",
  );
  expect(memberDisplayName(makeMember("user_123456", { name: undefined }))).toBe("Member 123456");
  expect(memberShortLabel(makeMember("u1", { name: "Hana Takahashi" }))).toBe("Hana");
  expect(memberShortLabel(makeMember("u2", { name: "AlexandrinaMontgomery" }))).toBe(
    "AlexandrinaMo…",
  );
  expect(formatUnixDate(1700000000)).toContain("2023");
});

test("computeMillingMemberPositions places current user, admins, colleagues, revoked, and overflow spotlights", () => {
  const members: OrgMember[] = [
    makeMember("u-rev-1", { status: "revoked", revokedAt: 1700000100 }),
    makeMember("u-admin", { admin: true, createdAt: 1700000002 }),
    makeMember("u-me", { admin: true, createdAt: 1700000001 }),
    ...Array.from({ length: 18 }, (_, i) => makeMember(`u-c-${i}`, { createdAt: 1700000010 + i })),
  ];

  const base = computeMillingMemberPositions(members, "u-me");
  expect(base.visible[0]?.isCurrentUser).toBe(true);
  expect(base.hiddenCount).toBe(4);

  const spotlighted = computeMillingMemberPositions(members, "u-me", new Set(["u-c-17"]));
  expect(spotlighted.hiddenCount).toBe(3);
  expect(spotlighted.visible.some((item) => item.member.id === "u-c-17")).toBe(true);
});

test("formatSandboxTimeLeft handles expired, active, days, singular/plural hours, and default clock", () => {
  expect(formatSandboxTimeLeft(makeSandbox("s1", { status: "expired" }), 1700000000)).toBe(
    "Expired",
  );
  expect(formatSandboxTimeLeft(makeSandbox("s2", { expiresAt: undefined }), 1700000000)).toBe(
    "Active",
  );
  expect(formatSandboxTimeLeft(makeSandbox("s3", { expiresAt: 1699999000 }), 1700000000)).toBe(
    "Expired",
  );
  expect(
    formatSandboxTimeLeft(makeSandbox("s4", { expiresAt: 1700000000 + 86400 * 5 }), 1700000000),
  ).toBe("5 days left");
  expect(
    formatSandboxTimeLeft(makeSandbox("s5", { expiresAt: 1700000000 + 7200 }), 1700000000),
  ).toBe("2 hours left");
  expect(
    formatSandboxTimeLeft(makeSandbox("s6", { expiresAt: 1700000000 + 1800 }), 1700000000),
  ).toBe("1 hour left");
  expect(formatSandboxTimeLeft(makeSandbox("s7", { expiresAt: 1700000000 }))).toBe("Expired");
});

test("computeSandboxPositions places sandboxes and create button including overflow", () => {
  const two = computeSandboxPositions([makeSandbox("s1"), makeSandbox("s2")]);
  expect(two.sandboxes).toHaveLength(2);
  expect(two.createPos).toEqual({ x: 0.535, y: 0.84 });

  const seven = computeSandboxPositions(Array.from({ length: 7 }, (_, i) => makeSandbox(`s${i}`)));
  expect(seven.sandboxes).toHaveLength(7);
  expect(seven.createPos).toEqual({ x: 0.495, y: 0.86 });
});
