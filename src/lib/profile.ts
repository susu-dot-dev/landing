import { type ApiRequestResult, isRecord, requestApiJson } from "./api";
import {
  KNOWN_PICTURE_ERROR_CODES,
  PICTURE_ERROR_MESSAGES,
  type PictureErrorCode,
} from "./pictures";
import { isValidName, normalizeName } from "./register";

export { isValidName, normalizeName };

/**
 * Client for authsu's authenticated user profile endpoints (`/api/profile`).
 *
 * Uses the HttpOnly `__Host-session` cookie (`credentials: "include"`). Never throws and keeps
 * `fetchFn` injectable for tests.
 */

export interface UserProfile {
  id: string;
  orgId: string;
  role: string;
  name?: string;
  email?: string;
  picture?: string;
}

export type ProfileErrorCode =
  | "unauthenticated"
  | "profile_not_found"
  | "account_revoked"
  | "profile_nothing_to_change"
  | "invalid_name"
  | PictureErrorCode
  | "unavailable"
  | "network"
  | "unknown";

export const PROFILE_ERROR_MESSAGES: Record<ProfileErrorCode, string> = {
  unauthenticated: "Your session ended. Sign in again to update your profile.",
  profile_not_found: "Your profile could not be found.",
  account_revoked: "This account has been revoked and can no longer be changed.",
  profile_nothing_to_change: "Enter a new name or picture before saving.",
  invalid_name: "Enter a display name between 1 and 128 bytes without control characters.",
  ...PICTURE_ERROR_MESSAGES,
  unavailable: "Profile settings aren't available right now. Please try again in a moment.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong. Please try again.",
};

export type ProfileResult<T> = ApiRequestResult<T, ProfileErrorCode>;

const KNOWN_SERVER_ERROR_CODES: ReadonlySet<string> = new Set<string>([
  "unauthenticated",
  "profile_not_found",
  "account_revoked",
  "profile_nothing_to_change",
  "invalid_name",
  ...KNOWN_PICTURE_ERROR_CODES,
]);

function parseUserProfile(value: unknown): UserProfile | null {
  if (!isRecord(value)) return null;
  const { id, orgId, role, name, email, picture } = value;
  if (
    typeof id !== "string" ||
    id === "" ||
    typeof orgId !== "string" ||
    typeof role !== "string"
  ) {
    return null;
  }
  const out: UserProfile = { id, orgId, role };
  if (typeof name === "string" && name !== "") out.name = name;
  if (typeof email === "string" && email !== "") out.email = email;
  if (typeof picture === "string" && picture !== "") out.picture = picture;
  return out;
}

function classifyProfileError(status: number, code?: string): ProfileErrorCode {
  if (status === 401 || code === "unauthenticated") return "unauthenticated";
  if (code !== undefined && KNOWN_SERVER_ERROR_CODES.has(code)) {
    return code as ProfileErrorCode;
  }
  if (status >= 500) return "unavailable";
  return "unknown";
}

/** GET /api/profile — fetches the signed-in user's profile. */
export async function fetchProfile(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<ProfileResult<UserProfile>> {
  return requestApiJson(
    fetchFn,
    "/api/profile",
    { method: "GET", headers: { Accept: "application/json" } },
    parseUserProfile,
    classifyProfileError,
    "network",
    "unknown",
  );
}

/** PATCH /api/profile — updates display name and/or client-settable picture (`null` clears). */
export async function updateProfile(
  patch: { name?: string; picture?: string | null },
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<ProfileResult<UserProfile>> {
  const payload: Record<string, unknown> = {};
  if (patch.name !== undefined) payload.name = normalizeName(patch.name);
  if (patch.picture !== undefined) payload.picture = patch.picture;

  return requestApiJson(
    fetchFn,
    "/api/profile",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    },
    parseUserProfile,
    classifyProfileError,
    "network",
    "unknown",
  );
}
