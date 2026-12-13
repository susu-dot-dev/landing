import type { ReactNode } from "react";
import type { PaletteKey } from "@/components/landing/types";
import { PictureAvatar } from "./PictureAvatar";
import { describePictureSelection, PicturePicker, type PictureSelection } from "./PicturePicker";

export interface AppearanceFieldProps {
  fieldsetClassName: string;
  selection: PictureSelection;
  defaultPicture: string;
  palette: PaletteKey;
  nameHint?: string;
  imgClassName?: string;
  titleText?: string;
  subtitleText?: string;
  expanded: boolean;
  syncKey: number;
  disabled?: boolean;
  onToggleExpanded: () => void;
  onShuffle: () => void;
  onSelectionChange: (next: PictureSelection) => void;
  onUnauthenticated?: () => void;
  drawerHeader?: ReactNode;
}

/**
 * Collapsible agent appearance bar (preview, summary, Shuffle, Customize) with an inline
 * `PicturePicker` drawer, shared between `CreateAgentDialog` and `OAuthConsent`.
 */
export function AppearanceField({
  fieldsetClassName,
  selection,
  defaultPicture,
  palette,
  nameHint,
  imgClassName,
  titleText,
  subtitleText,
  expanded,
  syncKey,
  disabled = false,
  onToggleExpanded,
  onShuffle,
  onSelectionChange,
  onUnauthenticated,
  drawerHeader,
}: AppearanceFieldProps) {
  const summary = describePictureSelection(selection);
  const picture = selection.kind === "descriptor" ? selection.value : null;
  const previewSrc = selection.kind === "descriptor" ? (selection.previewUrl ?? null) : null;

  return (
    <fieldset className={fieldsetClassName}>
      <legend className="landing-field-label">Appearance</legend>
      <div className="picture-appearance-bar">
        <div className="picture-appearance-preview">
          <PictureAvatar
            picture={picture}
            previewSrc={previewSrc}
            palette={palette}
            fallbackName={nameHint}
            size="sm"
            imgClassName={imgClassName}
          />
          <div className="picture-appearance-meta">
            <span className="picture-appearance-title">{titleText ?? summary.title}</span>
            <span className="picture-appearance-subtitle">{subtitleText ?? summary.subtitle}</span>
          </div>
        </div>
        <div className="picture-appearance-actions">
          <button
            type="button"
            className="picture-appearance-btn"
            disabled={disabled}
            onClick={onShuffle}
          >
            Shuffle
          </button>
          <button
            type="button"
            className="picture-appearance-btn"
            aria-expanded={expanded}
            disabled={disabled}
            onClick={onToggleExpanded}
          >
            {expanded ? "Done" : "Customize"}
          </button>
        </div>
      </div>
      {expanded && (
        <div className="picture-appearance-drawer">
          {drawerHeader}
          <PicturePicker
            key={syncKey}
            initialPicture={previewSrc ?? picture ?? defaultPicture}
            palette={palette}
            nameHint={nameHint}
            disabled={disabled}
            onSelectionChange={onSelectionChange}
            onUnauthenticated={onUnauthenticated}
          />
        </div>
      )}
    </fieldset>
  );
}
