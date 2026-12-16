import { type CSSProperties, useState } from "react";
import type { SootVariant } from "@/components/landing/InkStage";
import { parsePicture, spritePictureUrl, suggestMonogramText } from "@/lib/pictures";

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
 * Renders any supported picture representation (sprite, monogram, or uploaded
 * image URL / descriptor) using the backend-served image URLs, with graceful fallback.
 */
export function PictureAvatar({
  picture,
  previewSrc,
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
        ? {
            kind: "sprite" as const,
            variant: fallbackSprite,
            url: spritePictureUrl(fallbackSprite),
          }
        : { kind: "none" as const };

  const isPrimaryFailed =
    (parsed.kind === "upload" || parsed.kind === "monogram" || parsed.kind === "sprite") &&
    failedUrl === parsed.url;
  const isUsingFallback = isPrimaryFailed || parsed.kind === "none";
  const effective = isUsingFallback ? fallback : parsed;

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
        src={effective.url}
        alt={decorative ? "" : alt}
        style={animStyle}
        data-picture-kind="sprite"
        data-variant={effective.variant}
        aria-hidden={decorative ? true : undefined}
        onError={isUsingFallback ? undefined : () => setFailedUrl(effective.url)}
      />
    );
  }

  const isMonogram = effective.kind === "monogram";
  const mergedClass = ["picture-avatar", className].filter(Boolean).join(" ");
  const srcSet =
    effective.kind === "upload" && effective.smallUrl
      ? `${effective.smallUrl} 64w, ${effective.url} 256w`
      : undefined;

  return (
    <span
      className={mergedClass}
      data-size={size}
      data-picture-kind={effective.kind}
      data-theme={isMonogram ? effective.theme : undefined}
      style={animStyle}
      aria-hidden={decorative ? true : undefined}
    >
      <img
        className="picture-avatar-img"
        src={effective.url}
        srcSet={srcSet}
        sizes={srcSet ? `${px}px` : undefined}
        alt={decorative ? "" : alt}
        onError={() => setFailedUrl(effective.url)}
      />
    </span>
  );
}
