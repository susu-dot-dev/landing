import type { SootVariant } from "@/components/landing/InkStage";
import { isSootVariant } from "./agentPermissions";

export const MAX_PICTURE_UPLOAD_BYTES = 1_048_576;
export const MAX_MONOGRAM_RUNES = 3;

export const ALLOWED_PICTURE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type UploadableImageType = (typeof ALLOWED_PICTURE_MIME_TYPES)[number];

export type MonogramThemeId = "vermilion" | "indigo" | "moss" | "ochre" | "plum" | "slate";

export interface MonogramTheme {
  id: MonogramThemeId;
  label: string;
  gradient: string;
  ink: string;
}

export const DEFAULT_MONOGRAM_THEME: MonogramThemeId = "vermilion";

export const MONOGRAM_THEMES: readonly MonogramTheme[] = [
  {
    id: "vermilion",
    label: "Vermilion",
    gradient: "linear-gradient(145deg, #d85a3f 0%, #9f2d1b 100%)",
    ink: "#fdf8f0",
  },
  {
    id: "indigo",
    label: "Indigo",
    gradient: "linear-gradient(145deg, #3c5d87 0%, #1f334f 100%)",
    ink: "#f6f2e9",
  },
  {
    id: "moss",
    label: "Moss",
    gradient: "linear-gradient(145deg, #4b7858 0%, #2b4c35 100%)",
    ink: "#f6f3ea",
  },
  {
    id: "ochre",
    label: "Ochre",
    gradient: "linear-gradient(145deg, #cf8a32 0%, #8d5518 100%)",
    ink: "#fdf8ef",
  },
  {
    id: "plum",
    label: "Plum",
    gradient: "linear-gradient(145deg, #7d4a68 0%, #4d293e 100%)",
    ink: "#fbf4f0",
  },
  {
    id: "slate",
    label: "Slate",
    gradient: "linear-gradient(145deg, #525d6b 0%, #2b323b 100%)",
    ink: "#f5f2eb",
  },
];

const THEME_BY_ID: ReadonlyMap<string, MonogramTheme> = new Map(
  MONOGRAM_THEMES.map((theme) => [theme.id, theme]),
);

export type PictureErrorCode =
  | "invalid_picture"
  | "picture_not_found"
  | "invalid_picture_image"
  | "unsupported_picture_format"
  | "animated_picture_not_allowed"
  | "invalid_picture_dimensions"
  | "body_too_large"
  | "picture_processing_failed"
  | "picture_storage_failed";

export const PICTURE_ERROR_MESSAGES: Record<PictureErrorCode, string> = {
  invalid_picture: "That picture selection isn't valid. Pick an illustration, initials, or photo.",
  picture_not_found:
    "That photo is no longer in your library. Pick another photo or upload a new one.",
  invalid_picture_image: "That file couldn't be read as a PNG, JPEG, or WebP image.",
  unsupported_picture_format: "Please choose a PNG, JPEG, or WebP image.",
  animated_picture_not_allowed: "Animated images aren't supported. Choose a still image instead.",
  invalid_picture_dimensions:
    "Images must be between 16 and 4,096 pixels on each side (at most 4:1 aspect ratio).",
  body_too_large: "Images must be 1 MiB or smaller.",
  picture_processing_failed: "Image processing isn't available right now. Please try again.",
  picture_storage_failed: "Picture storage isn't available right now. Please try again.",
};

export const KNOWN_PICTURE_ERROR_CODES: ReadonlySet<string> = new Set(
  Object.keys(PICTURE_ERROR_MESSAGES),
);

export type ParsedPicture =
  | { kind: "none" }
  | { kind: "sprite"; variant: SootVariant }
  | { kind: "monogram"; theme: MonogramThemeId; rawTheme: string; text: string }
  | { kind: "upload"; url: string; smallUrl?: string };

const THEME_TOKEN_PATTERN = /^[a-z0-9_-]{1,32}$/;
const MONOGRAM_TEXT_PATTERN = /^[\p{L}\p{N}]{1,3}$/u;

/** Returns the curated monogram theme for `id`, falling back to `DEFAULT_MONOGRAM_THEME`. */
export function getMonogramTheme(id: MonogramThemeId): MonogramTheme {
  return THEME_BY_ID.get(id) as MonogramTheme;
}

function resolveThemeId(rawTheme: string): MonogramThemeId {
  const known = THEME_BY_ID.get(rawTheme);
  if (known) return known.id;
  let hash = 0;
  for (let i = 0; i < rawTheme.length; i++) {
    hash = (hash * 31 + rawTheme.charCodeAt(i)) >>> 0;
  }
  return (MONOGRAM_THEMES[hash % MONOGRAM_THEMES.length] as MonogramTheme).id;
}

/** Normalizes monogram text to NFC with surrounding whitespace trimmed. */
export function normalizeMonogramText(text: string): string {
  return text.normalize("NFC").trim();
}

/** Reports whether `text` is 1 to 3 Unicode letters or digits (after NFC + trim). */
export function isValidMonogramText(text: string): boolean {
  const normalized = normalizeMonogramText(text);
  return MONOGRAM_TEXT_PATTERN.test(normalized);
}

/** Formats a `sprite:<variant>` picture descriptor. */
export function formatSpritePicture(variant: SootVariant): string {
  return `sprite:${variant}`;
}

/** Formats a `monogram:<theme>:<text>` descriptor, or returns `null` when text is invalid. */
export function formatMonogramPicture(theme: MonogramThemeId, text: string): string | null {
  const normalized = normalizeMonogramText(text);
  if (!isValidMonogramText(normalized)) return null;
  return `monogram:${theme}:${normalized}`;
}

/** Suggests 1–2 uppercase initials from a display name, falling back to `"SU"`. */
export function suggestMonogramText(name: string | null | undefined): string {
  const trimmed = normalizeMonogramText(name ?? "");
  if (trimmed === "") return "SU";
  const words = trimmed
    .split(/[\s_-]+/)
    .map((part) => Array.from(part).filter((ch) => /[\p{L}\p{N}]/u.test(ch)))
    .filter((chars) => chars.length > 0);
  if (words.length === 0) return "SU";
  if (words.length === 1) {
    return (words[0] as string[]).slice(0, 2).join("").toUpperCase();
  }
  return `${(words[0] as string[])[0]}${(words[1] as string[])[0]}`.toUpperCase();
}

function isSafePictureUrl(value: string): boolean {
  if (value.startsWith("/picture/")) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function deriveSmallUploadUrl(url: string): string | undefined {
  if (url.endsWith("/256")) {
    return `${url.slice(0, -4)}/64`;
  }
  return undefined;
}

/** Parses a stored descriptor (`sprite:...`, `monogram:...`) or public upload URL. */
export function parsePicture(value: string | null | undefined): ParsedPicture {
  if (typeof value !== "string" || value === "") return { kind: "none" };

  if (value.startsWith("sprite:")) {
    const variant = value.slice("sprite:".length);
    return isSootVariant(variant) ? { kind: "sprite", variant } : { kind: "none" };
  }

  if (value.startsWith("monogram:")) {
    const rest = value.slice("monogram:".length);
    const sep = rest.indexOf(":");
    if (sep <= 0) return { kind: "none" };
    const rawTheme = rest.slice(0, sep);
    const rawText = rest.slice(sep + 1);
    const text = rawText.normalize("NFC");
    if (
      !THEME_TOKEN_PATTERN.test(rawTheme) ||
      text !== rawText ||
      !MONOGRAM_TEXT_PATTERN.test(text)
    ) {
      return { kind: "none" };
    }
    return {
      kind: "monogram",
      theme: resolveThemeId(rawTheme),
      rawTheme,
      text,
    };
  }

  if (isSafePictureUrl(value)) {
    const smallUrl = deriveSmallUploadUrl(value);
    return smallUrl === undefined
      ? { kind: "upload", url: value }
      : { kind: "upload", url: value, smallUrl };
  }

  return { kind: "none" };
}

/** Type guard for allowed binary upload MIME types (`image/png`, `image/jpeg`, `image/webp`). */
export function isUploadableImageType(type: string): type is UploadableImageType {
  return (ALLOWED_PICTURE_MIME_TYPES as readonly string[]).includes(type);
}

/** Validates a file's MIME type and size before uploading to `/picture`. */
export function validatePictureFile(
  file: Pick<File, "type" | "size">,
):
  | { ok: true; contentType: UploadableImageType }
  | { ok: false; code: "unsupported_picture_format" | "body_too_large" | "invalid_picture_image" } {
  const mime = file.type.trim().toLowerCase();
  if (!isUploadableImageType(mime)) {
    return { ok: false, code: "unsupported_picture_format" };
  }
  if (file.size <= 0) {
    return { ok: false, code: "invalid_picture_image" };
  }
  if (file.size > MAX_PICTURE_UPLOAD_BYTES) {
    return { ok: false, code: "body_too_large" };
  }
  return { ok: true, contentType: mime };
}
