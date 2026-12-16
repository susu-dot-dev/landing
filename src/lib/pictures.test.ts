import { describe, expect, test } from "@rstest/core";
import {
  ALLOWED_PICTURE_MIME_TYPES,
  DEFAULT_MONOGRAM_THEME,
  formatMonogramPicture,
  formatSpritePicture,
  getMonogramTheme,
  isUploadableImageType,
  isValidMonogramText,
  MAX_MONOGRAM_RUNES,
  MAX_PICTURE_UPLOAD_BYTES,
  MONOGRAM_THEMES,
  monogramPictureUrl,
  normalizeMonogramText,
  PICTURE_ERROR_MESSAGES,
  parsePicture,
  spritePictureUrl,
  suggestMonogramText,
  validatePictureFile,
} from "./pictures";

describe("pictures helpers", () => {
  test("constants and error messages are well formed", () => {
    expect(MAX_PICTURE_UPLOAD_BYTES).toBe(1_048_576);
    expect(MAX_MONOGRAM_RUNES).toBe(3);
    expect(ALLOWED_PICTURE_MIME_TYPES).toEqual(["image/png", "image/jpeg", "image/webp"]);
    expect(MONOGRAM_THEMES.length).toBe(6);
    expect(getMonogramTheme(DEFAULT_MONOGRAM_THEME).id).toBe("vermilion");
    for (const msg of Object.values(PICTURE_ERROR_MESSAGES)) {
      expect(msg.length).toBeGreaterThan(0);
    }
  });

  test("formatSpritePicture, spritePictureUrl, and parsePicture handle sprites", () => {
    expect(formatSpritePicture("courier")).toBe("sprite:courier");
    expect(spritePictureUrl("courier")).toBe("/picture/sprite?variant=courier");
    expect(parsePicture("sprite:courier")).toEqual({
      kind: "sprite",
      variant: "courier",
      url: "/picture/sprite?variant=courier",
    });
    expect(parsePicture("https://auth.susu.dev/picture/sprite?variant=sari")).toEqual({
      kind: "sprite",
      variant: "sari",
      url: "https://auth.susu.dev/picture/sprite?variant=sari",
    });
    expect(parsePicture("/picture/sprite?variant=unknown")).toEqual({ kind: "none" });
    expect(parsePicture("/picture/sprite?variant=courier&extra=1")).toEqual({ kind: "none" });
    expect(parsePicture("sprite:unknown_soot")).toEqual({ kind: "none" });
    expect(parsePicture("")).toEqual({ kind: "none" });
    expect(parsePicture(null)).toEqual({ kind: "none" });
    expect(parsePicture(undefined)).toEqual({ kind: "none" });
  });

  test("monogram formatting, normalization, URLs, and parsing", () => {
    expect(normalizeMonogramText("  ak ")).toBe("ak");
    expect(isValidMonogramText("AK")).toBe(true);
    expect(isValidMonogramText("123")).toBe(true);
    expect(isValidMonogramText("")).toBe(false);
    expect(isValidMonogramText("ABCD")).toBe(false);
    expect(isValidMonogramText("A B")).toBe(false);

    expect(formatMonogramPicture("indigo", " ak ")).toBe("monogram:indigo:ak");
    expect(formatMonogramPicture("indigo", "toolong")).toBeNull();
    expect(monogramPictureUrl("indigo", "AK")).toBe("/picture/monogram?text=AK&theme=indigo");

    expect(parsePicture("monogram:indigo:AK")).toEqual({
      kind: "monogram",
      theme: "indigo",
      rawTheme: "indigo",
      text: "AK",
      url: "/picture/monogram?text=AK&theme=indigo",
    });
    expect(parsePicture("https://auth.susu.dev/picture/monogram?text=AK&theme=indigo")).toEqual({
      kind: "monogram",
      theme: "indigo",
      rawTheme: "indigo",
      text: "AK",
      url: "https://auth.susu.dev/picture/monogram?text=AK&theme=indigo",
    });
    // Unknown valid theme token falls back deterministically to a curated theme.
    const customTheme = parsePicture("monogram:cobalt:CL");
    expect(customTheme.kind).toBe("monogram");
    if (customTheme.kind === "monogram") {
      expect(customTheme.rawTheme).toBe("cobalt");
      expect(customTheme.text).toBe("CL");
      expect(customTheme.url).toBe("/picture/monogram?text=CL&theme=cobalt");
    }

    // Invalid monogram shapes return none.
    expect(parsePicture("monogram:")).toEqual({ kind: "none" });
    expect(parsePicture("monogram::AK")).toEqual({ kind: "none" });
    expect(parsePicture("monogram:bad theme:AK")).toEqual({ kind: "none" });
    expect(parsePicture("monogram:indigo:TOOLONG")).toEqual({ kind: "none" });
    expect(parsePicture("monogram:indigo:e\u0301")).toEqual({ kind: "none" });
    expect(parsePicture("/picture/monogram?theme=indigo")).toEqual({ kind: "none" });
    expect(parsePicture("/picture/monogram?theme=indigo&text=TOOLONG")).toEqual({ kind: "none" });
  });

  test("suggestMonogramText derives 1-2 uppercase initials or falls back to SU", () => {
    expect(suggestMonogramText("Ada Lovelace")).toBe("AL");
    expect(suggestMonogramText("Cher")).toBe("CH");
    expect(suggestMonogramText("K")).toBe("K");
    expect(suggestMonogramText("   ")).toBe("SU");
    expect(suggestMonogramText("...")).toBe("SU");
    expect(suggestMonogramText(null)).toBe("SU");
  });

  test("parsePicture handles upload URLs and rejects unsafe URLs", () => {
    expect(parsePicture("https://auth.susu.dev/picture/abc/256")).toEqual({
      kind: "upload",
      url: "https://auth.susu.dev/picture/abc/256",
      smallUrl: "https://auth.susu.dev/picture/abc/64",
    });
    expect(parsePicture("/picture/abc/256")).toEqual({
      kind: "upload",
      url: "/picture/abc/256",
      smallUrl: "/picture/abc/64",
    });
    expect(parsePicture("http://localhost:8787/custom/img")).toEqual({
      kind: "upload",
      url: "http://localhost:8787/custom/img",
    });
    expect(parsePicture("https://cdn.example.com/picture/sprite?variant=custom")).toEqual({
      kind: "upload",
      url: "https://cdn.example.com/picture/sprite?variant=custom",
    });
    expect(parsePicture("javascript:alert(1)")).toEqual({ kind: "none" });
    expect(parsePicture("ftp://example.com/pic.png")).toEqual({ kind: "none" });
    expect(parsePicture("not a url")).toEqual({ kind: "none" });
  });

  test("isUploadableImageType and validatePictureFile enforce MIME and byte limits", () => {
    expect(isUploadableImageType("image/png")).toBe(true);
    expect(isUploadableImageType("image/gif")).toBe(false);

    expect(validatePictureFile({ type: "IMAGE/PNG", size: 512 })).toEqual({
      ok: true,
      contentType: "image/png",
    });
    expect(validatePictureFile({ type: "image/svg+xml", size: 512 })).toEqual({
      ok: false,
      code: "unsupported_picture_format",
    });
    expect(validatePictureFile({ type: "image/jpeg", size: 0 })).toEqual({
      ok: false,
      code: "invalid_picture_image",
    });
    expect(validatePictureFile({ type: "image/webp", size: MAX_PICTURE_UPLOAD_BYTES + 1 })).toEqual(
      {
        ok: false,
        code: "body_too_large",
      },
    );
  });
});
