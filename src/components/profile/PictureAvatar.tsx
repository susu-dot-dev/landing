import { type CSSProperties, useState } from "react";
import { type SootVariant, sootSrc, sootSrcSet } from "@/components/landing/InkStage";
import type { PaletteKey } from "@/components/landing/types";
import { getMonogramTheme, parsePicture, suggestMonogramText } from "@/lib/pictures";

export type PictureAvatarSize = "xs" | "sm" | "md" | "lg";

const SIZE_PX: Record<PictureAvatarSize, number> = {
  xs: 22,
  sm: 36,
  md: 54,
  lg: 96,
};

export interface PictureAvatarProps {
  picture?: string | null;
  previewSrc?: string | null;
  palette: PaletteKey;
  fallbackSprite?: SootVariant;
  fallbackName?: string | null;
  size?: PictureAvatarSize;
  className?: string;
  imgClassName?: string;
  style?: CSSProperties;
  bobDelaySec?: number;
  decorative?: boolean;
  alt?: string;
}

/**
 * Renders any supported picture representation (`sprite:...`, `monogram:...`,
 * or an uploaded image URL) in the hand-inked aesthetic, with graceful fallback.
 */
export function PictureAvatar({
  picture,
  previewSrc,
  palette,
  fallbackSprite,
  fallbackName,
  size = "md",
  className,
  imgClassName,
  style,
  bobDelaySec,
  decorative = true,
  alt = "",
}: PictureAvatarProps) {
  const parsed =
    typeof previewSrc === "string" && previewSrc !== ""
      ? { kind: "upload" as const, url: previewSrc }
      : parsePicture(picture);
  const [failedUrl, setFailedUrl] = useState("");

  const fallback =
    fallbackName !== undefined
      ? { kind: "initials" as const, text: suggestMonogramText(fallbackName) }
      : fallbackSprite !== undefined
        ? { kind: "sprite" as const, variant: fallbackSprite }
        : { kind: "none" as const };

  const effective =
    parsed.kind === "upload" && failedUrl === parsed.url
      ? fallback
      : parsed.kind === "none"
        ? fallback
        : parsed;

  if (effective.kind === "none") return null;

  const px = SIZE_PX[size];
  const animStyle: CSSProperties | undefined =
    bobDelaySec !== undefined ? { ...style, animationDelay: `${bobDelaySec}s` } : style;

  if (effective.kind === "initials") {
    const mergedClass = ["picture-avatar", "picture-avatar-initials", className]
      .filter(Boolean)
      .join(" ");
    if (decorative) {
      return (
        <span
          className={mergedClass}
          data-size={size}
          data-picture-kind="initials"
          style={animStyle}
          aria-hidden="true"
        >
          {effective.text}
        </span>
      );
    }
    return (
      <span
        className={mergedClass}
        data-size={size}
        data-picture-kind="initials"
        style={animStyle}
        role="img"
        aria-label={alt}
      >
        {effective.text}
      </span>
    );
  }

  if (effective.kind === "sprite") {
    return (
      <img
        className={imgClassName ?? className}
        src={sootSrc(palette, effective.variant)}
        srcSet={sootSrcSet(palette, effective.variant)}
        sizes={`${px}px`}
        alt={decorative ? "" : alt}
        style={animStyle}
        data-picture-kind="sprite"
        data-variant={effective.variant}
        aria-hidden={decorative ? true : undefined}
      />
    );
  }

  if (effective.kind === "monogram") {
    const theme = getMonogramTheme(effective.theme);
    const mergedClass = ["picture-avatar", "picture-avatar-monogram", className]
      .filter(Boolean)
      .join(" ");
    const monogramStyle: CSSProperties = {
      ...animStyle,
      background: theme.gradient,
      color: theme.ink,
    };
    if (decorative) {
      return (
        <span
          className={mergedClass}
          data-size={size}
          data-picture-kind="monogram"
          data-theme={effective.theme}
          style={monogramStyle}
          aria-hidden="true"
        >
          <span className="picture-avatar-monogram-text">{effective.text}</span>
        </span>
      );
    }
    return (
      <span
        className={mergedClass}
        data-size={size}
        data-picture-kind="monogram"
        data-theme={effective.theme}
        style={monogramStyle}
        role="img"
        aria-label={alt}
      >
        <span className="picture-avatar-monogram-text">{effective.text}</span>
      </span>
    );
  }

  const mergedClass = ["picture-avatar", "picture-avatar-upload", className]
    .filter(Boolean)
    .join(" ");
  const srcSet = effective.smallUrl
    ? `${effective.smallUrl} 64w, ${effective.url} 256w`
    : undefined;

  return (
    <span
      className={mergedClass}
      data-size={size}
      data-picture-kind="upload"
      style={animStyle}
      aria-hidden={decorative ? true : undefined}
    >
      <img
        className="picture-avatar-upload-img"
        src={effective.url}
        srcSet={srcSet}
        sizes={srcSet ? `${px}px` : undefined}
        alt={decorative ? "" : alt}
        onError={() => setFailedUrl(effective.url)}
      />
    </span>
  );
}
