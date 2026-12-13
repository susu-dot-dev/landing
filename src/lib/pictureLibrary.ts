import { type ApiRequestResult, isRecord, requestApiJson } from "./api";
import {
  KNOWN_PICTURE_ERROR_CODES,
  PICTURE_ERROR_MESSAGES,
  type PictureErrorCode,
  type UploadableImageType,
} from "./pictures";

/**
 * Client for authsu's per-user picture library (`/api/pictures`).
 *
 * Uses the HttpOnly `__Host-session` cookie (`credentials: "include"`). Never throws and keeps
 * `fetchFn` injectable for tests.
 */

export const MAX_LIBRARY_PICTURES = 50;

export interface LibraryPicture {
  id: string;
  url: string;
  descriptor: string;
  inUse: number;
  createdAt: number;
}

export interface PictureLibraryPage {
  pictures: LibraryPicture[];
  next?: string;
}

export type PictureLibraryErrorCode =
  | "unauthenticated"
  | "account_revoked"
  | "picture_in_use"
  | "picture_limit_reached"
  | "picture_read_failed"
  | PictureErrorCode
  | "unavailable"
  | "network"
  | "unknown";

export const PICTURE_LIBRARY_ERROR_MESSAGES: Record<PictureLibraryErrorCode, string> = {
  unauthenticated: "Your session ended. Sign in again to manage your photos.",
  account_revoked: "This account has been revoked and can no longer be changed.",
  picture_in_use: "This photo is currently in use by your profile or an agent.",
  picture_limit_reached: `You've reached the ${MAX_LIBRARY_PICTURES}-photo limit. Delete an unused photo to upload another.`,
  picture_read_failed: "That photo couldn't be read. Please try again.",
  ...PICTURE_ERROR_MESSAGES,
  unavailable: "Your photo library isn't available right now. Please try again in a moment.",
  network: "Can't reach the server. Check your connection and try again.",
  unknown: "Something went wrong. Please try again.",
};

export type PictureLibraryResult<T> = ApiRequestResult<T, PictureLibraryErrorCode>;

const KNOWN_SERVER_ERROR_CODES: ReadonlySet<string> = new Set<string>([
  "unauthenticated",
  "account_revoked",
  "picture_in_use",
  "picture_limit_reached",
  "picture_read_failed",
  ...KNOWN_PICTURE_ERROR_CODES,
]);

function classifyLibraryError(status: number, code?: string): PictureLibraryErrorCode {
  if (status === 401 || code === "unauthenticated") return "unauthenticated";
  if (status === 413 || code === "body_too_large") return "body_too_large";
  if (status === 415) return "unsupported_picture_format";
  if (code !== undefined && KNOWN_SERVER_ERROR_CODES.has(code)) {
    return code as PictureLibraryErrorCode;
  }
  if (status >= 500) return "unavailable";
  return "unknown";
}

function parseLibraryPicture(value: unknown): LibraryPicture | null {
  if (!isRecord(value)) return null;
  const { id, url, descriptor, inUse, createdAt } = value;
  if (
    typeof id !== "string" ||
    id === "" ||
    typeof url !== "string" ||
    url === "" ||
    typeof descriptor !== "string" ||
    descriptor === "" ||
    typeof inUse !== "number" ||
    typeof createdAt !== "number"
  ) {
    return null;
  }
  return { id, url, descriptor, inUse, createdAt };
}

function parseLibraryPage(value: unknown): PictureLibraryPage | null {
  if (!isRecord(value) || !Array.isArray(value.pictures)) return null;
  const pictures: LibraryPicture[] = [];
  for (const item of value.pictures) {
    const parsed = parseLibraryPicture(item);
    if (!parsed) return null;
    pictures.push(parsed);
  }
  const page: PictureLibraryPage = { pictures };
  if (typeof value.next === "string" && value.next !== "") page.next = value.next;
  return page;
}

/** GET /api/pictures — lists one page of the signed-in user's picture library, newest first. */
export async function listLibraryPictures(
  options: { cursor?: string; limit?: number } = {},
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<PictureLibraryResult<PictureLibraryPage>> {
  const params = new URLSearchParams();
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  const query = params.toString();
  const path = query !== "" ? `/api/pictures?${query}` : "/api/pictures";

  return requestApiJson(
    fetchFn,
    path,
    { method: "GET", headers: { Accept: "application/json" } },
    parseLibraryPage,
    classifyLibraryError,
    "network",
    "unknown",
  );
}

/** POST /api/pictures — uploads a PNG, JPEG, or WebP photo into the user's library. */
export async function uploadLibraryPicture(
  file: Blob,
  contentType: UploadableImageType,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<PictureLibraryResult<LibraryPicture>> {
  return requestApiJson(
    fetchFn,
    "/api/pictures",
    {
      method: "POST",
      headers: { "Content-Type": contentType, Accept: "application/json" },
      body: file,
    },
    parseLibraryPicture,
    classifyLibraryError,
    "network",
    "unknown",
  );
}

/** DELETE /api/pictures/{id} — deletes an unused photo from the user's library. */
export async function deleteLibraryPicture(
  id: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<PictureLibraryResult<LibraryPicture>> {
  return requestApiJson(
    fetchFn,
    `/api/pictures/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
    },
    parseLibraryPicture,
    classifyLibraryError,
    "network",
    "unknown",
  );
}
