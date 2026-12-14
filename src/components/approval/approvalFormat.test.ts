import { describe, expect, test } from "@rstest/core";
import type { Approval } from "@/lib/approvals";
import {
  describeApprovalHeading,
  describeApprovalRequest,
  describeApprovalRoute,
  formatApprovalLevel,
  formatCredentialKind,
  formatDetailKey,
  formatDetailValue,
  formatRemainingTime,
  isDestructiveRoute,
  isPrimitiveArray,
} from "./approvalFormat";

const BASE_APPROVAL: Approval = {
  id: "apr_1",
  route: "DELETE /api/user/{id}",
  status: "pending",
  level: "platform_admin",
  target: { kind: "platform" },
  details: { userId: "u_1" },
  requester: {
    credentialKind: "api_key",
    credentialId: "key_1",
    agentId: "ag_1",
    ip: "203.0.113.7",
    userAgent: "susu-cli/1",
    country: "US",
  },
  publicKey: "pub_123",
  createdAt: 1700000000,
  expiresAt: 1700000600,
};

describe("approval presentation helpers", () => {
  test("describeApprovalRoute, describeApprovalHeading, describeApprovalRequest, and isDestructiveRoute", () => {
    expect(describeApprovalRoute("DELETE /api/user/{id}")).toBe("Delete user account");
    expect(describeApprovalRoute("POST /api/custom")).toBe("POST /api/custom");
    expect(isDestructiveRoute("DELETE /api/user/{id}")).toBe(true);
    expect(isDestructiveRoute("POST /api/key")).toBe(false);

    expect(describeApprovalHeading("DELETE /api/user/{id}")).toBe("Approve deletion");
    expect(describeApprovalHeading("POST /api/key")).toBe("Approve API key");
    expect(describeApprovalHeading("DELETE /api/custom/{id}")).toBe("Approve deletion");
    expect(describeApprovalHeading("POST /api/custom")).toBe("Approve action");

    expect(describeApprovalRequest(BASE_APPROVAL)).toBe(
      "The susu CLI is requesting to delete a user account. Check the details below, then approve to continue.",
    );
    expect(
      describeApprovalRequest({
        ...BASE_APPROVAL,
        route: "POST /api/custom",
        requester: { credentialKind: "api_key", credentialId: "k1" },
      }),
    ).toBe(
      "An API key is requesting to run POST /api/custom. Check the details below, then approve to continue.",
    );
    expect(
      describeApprovalRequest(
        {
          ...BASE_APPROVAL,
          route: "POST /api/key",
          requester: { credentialKind: "oauth_access", credentialId: "t1", agentId: "ag_1" },
        },
        "claude-code",
      ),
    ).toBe(
      'Agent "claude-code" is requesting to create an API key. Check the details below, then approve to continue.',
    );
    expect(
      describeApprovalRequest({
        ...BASE_APPROVAL,
        route: "POST /api/key",
        requester: { credentialKind: "oauth_access", credentialId: "t1" },
      }),
    ).toBe(
      "A connected app is requesting to create an API key. Check the details below, then approve to continue.",
    );
    expect(
      describeApprovalRequest({
        ...BASE_APPROVAL,
        route: "POST /api/key",
        requester: { credentialKind: "oauth_token", credentialId: "t1" },
      }),
    ).toBe(
      "A connected app is requesting to create an API key. Check the details below, then approve to continue.",
    );
    expect(
      describeApprovalRequest({
        ...BASE_APPROVAL,
        route: "POST /api/invitation",
        requester: { credentialKind: "session", credentialId: "s1" },
      }),
    ).toBe(
      "A browser session is requesting to create an invitation. Check the details below, then approve to continue.",
    );
    expect(
      describeApprovalRequest({
        ...BASE_APPROVAL,
        route: "POST /api/invitation",
        requester: { credentialKind: "other", credentialId: "x1" },
      }),
    ).toBe(
      "A client is requesting to create an invitation. Check the details below, then approve to continue.",
    );
  });

  test("formatApprovalLevel maps admin levels and omits user level", () => {
    expect(formatApprovalLevel("user")).toBeNull();
    expect(formatApprovalLevel("org_admin")).toBe("Requires organization admin");
    expect(formatApprovalLevel("platform_admin")).toBe("Requires platform admin");
  });

  test("formatCredentialKind maps known kinds and falls back", () => {
    expect(formatCredentialKind("api_key")).toBe("API key");
    expect(formatCredentialKind("oauth_access")).toBe("Connected app");
    expect(formatCredentialKind("oauth_token")).toBe("Connected app");
    expect(formatCredentialKind("session")).toBe("Browser session");
    expect(formatCredentialKind("custom_kind")).toBe("custom_kind");
  });

  test("formatDetailKey formats camelCase, snake_case, acronyms, and blank keys", () => {
    expect(formatDetailKey("userId")).toBe("User ID");
    expect(formatDetailKey("expires_in_days")).toBe("Expires in days");
    expect(formatDetailKey("mcpUrl")).toBe("MCP URL");
    expect(formatDetailKey("___")).toBe("___");
    expect(formatDetailKey("   ")).toBe("   ");
  });

  test("isPrimitiveArray and formatDetailValue handle primitives, null, and objects", () => {
    expect(isPrimitiveArray(["a", 1, true])).toBe(true);
    expect(isPrimitiveArray([])).toBe(false);
    expect(isPrimitiveArray([{ nested: 1 }])).toBe(false);
    expect(isPrimitiveArray("abc")).toBe(false);

    expect(formatDetailValue(null)).toBe("null");
    expect(formatDetailValue("abc")).toBe("abc");
    expect(formatDetailValue(42)).toBe("42");
    expect(formatDetailValue(false)).toBe("false");
    expect(formatDetailValue({ a: 1 })).toBe('{\n  "a": 1\n}');
  });

  test("formatRemainingTime formats minutes, seconds, and expired", () => {
    expect(formatRemainingTime(100, 100_000)).toBeNull();
    expect(formatRemainingTime(100, 105_000)).toBeNull();
    expect(formatRemainingTime(145, 100_000)).toBe("45s");
    expect(formatRemainingTime(225, 100_000)).toBe("2m 05s");
  });
});
