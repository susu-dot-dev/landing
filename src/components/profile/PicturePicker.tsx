import { type ChangeEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { type SootVariant, sootSrc, sootSrcSet } from "@/components/landing/InkStage";
import type { PaletteKey } from "@/components/landing/types";
import { AGENT_SPRITES, DEFAULT_AGENT_SPRITE } from "@/lib/agents";
import {
  deleteLibraryPicture,
  type LibraryPicture,
  listLibraryPictures,
  MAX_LIBRARY_PICTURES,
  PICTURE_LIBRARY_ERROR_MESSAGES,
  type PictureLibraryErrorCode,
  uploadLibraryPicture,
} from "@/lib/pictureLibrary";
import {
  ALLOWED_PICTURE_MIME_TYPES,
  DEFAULT_MONOGRAM_THEME,
  formatMonogramPicture,
  formatSpritePicture,
  getMonogramTheme,
  isValidMonogramText,
  MAX_MONOGRAM_RUNES,
  MONOGRAM_THEMES,
  type MonogramThemeId,
  PICTURE_ERROR_MESSAGES,
  parsePicture,
  suggestMonogramText,
  type UploadableImageType,
  validatePictureFile,
} from "@/lib/pictures";

export type PictureSelection =
  | {
      kind: "descriptor";
      value: string;
      previewUrl?: string;
      pendingDeletes?: readonly string[];
    }
  | {
      kind: "pending_upload";
      file: File;
      contentType: UploadableImageType;
      previewUrl: string;
      pendingDeletes?: readonly string[];
    }
  | { kind: "none"; pendingDeletes?: readonly string[] };

export interface PendingUploadItem {
  file: File;
  contentType: UploadableImageType;
  previewUrl: string;
}

/** Commits any staged photo upload and deletions when the parent form is saved. */
export async function resolvePictureSelection(
  selection: PictureSelection,
): Promise<{ ok: true; descriptor: string | null } | { ok: false; code: PictureLibraryErrorCode }> {
  if (selection.pendingDeletes) {
    for (const id of selection.pendingDeletes) {
      const del = await deleteLibraryPicture(id);
      if (!del.ok) return { ok: false, code: del.code };
    }
  }
  if (selection.kind === "pending_upload") {
    const uploaded = await uploadLibraryPicture(selection.file, selection.contentType);
    if (!uploaded.ok) return { ok: false, code: uploaded.code };
    return { ok: true, descriptor: uploaded.data.descriptor };
  }
  if (selection.kind === "descriptor") {
    return { ok: true, descriptor: selection.value };
  }
  return { ok: true, descriptor: null };
}

export type PictureActiveKind = "sprite" | "monogram" | "photo";

export interface PicturePickerProps {
  initialPicture?: string | null;
  palette: PaletteKey;
  nameHint?: string | null;
  disabled?: boolean;
  onSelectionChange: (selection: PictureSelection) => void;
  onUnauthenticated?: () => void;
}

function initialKindFor(picture: string | null | undefined): PictureActiveKind | null {
  const parsed = parsePicture(picture);
  if (parsed.kind === "sprite") return "sprite";
  if (parsed.kind === "monogram") return "monogram";
  if (parsed.kind === "upload") return "photo";
  return null;
}

function matchesInitialUpload(item: LibraryPicture, initialUrl: string): boolean {
  return item.url === initialUrl || item.url.endsWith(initialUrl);
}

/** Human-readable label and subtitle for the current picture selection. */
export function describePictureSelection(selection: PictureSelection): {
  title: string;
  subtitle: string;
} {
  if (selection.kind === "descriptor") {
    const parsed = parsePicture(selection.value);
    if (parsed.kind === "sprite") {
      const option = AGENT_SPRITES.find(
        (item) => item.id === parsed.variant,
      ) as (typeof AGENT_SPRITES)[number];
      return { title: option.label, subtitle: "Preset" };
    }
    if (parsed.kind === "monogram") {
      return {
        title: parsed.text,
        subtitle: `${getMonogramTheme(parsed.theme).label} initials`,
      };
    }
    return { title: "Uploaded photo", subtitle: "Your photos" };
  }
  if (selection.kind === "pending_upload") {
    return { title: "Uploaded photo", subtitle: "Your photos" };
  }
  return { title: "No picture", subtitle: "Default initials" };
}

/** Picks another random preset (or another color swatch when currently on initials). */
export function shufflePictureSelection(selection: PictureSelection): PictureSelection {
  const deletes = selection.pendingDeletes ? { pendingDeletes: selection.pendingDeletes } : {};
  const parsed = selection.kind === "descriptor" ? parsePicture(selection.value) : null;
  if (parsed?.kind === "monogram") {
    const pool = MONOGRAM_THEMES.filter((item) => item.id !== parsed.theme);
    const next = pool[Math.floor(Math.random() * pool.length)] as (typeof MONOGRAM_THEMES)[number];
    return {
      kind: "descriptor",
      value: formatMonogramPicture(next.id, parsed.text) as string,
      ...deletes,
    };
  }
  const currentSprite = parsed?.kind === "sprite" ? parsed.variant : null;
  const pool = AGENT_SPRITES.filter((item) => item.id !== currentSprite);
  const next = pool[Math.floor(Math.random() * pool.length)] as (typeof AGENT_SPRITES)[number];
  return { kind: "descriptor", value: formatSpritePicture(next.id), ...deletes };
}

/**
 * Unified hand-inked picture gallery: shows the user's reusable uploaded photos
 * alongside built-in presets and an inline-expandable Initials badge option.
 */
export function PicturePicker({
  initialPicture,
  palette,
  nameHint,
  disabled = false,
  onSelectionChange,
  onUnauthenticated,
}: PicturePickerProps) {
  const parsedInitial = parsePicture(initialPicture);
  const initialUploadUrl = parsedInitial.kind === "upload" ? parsedInitial.url : null;

  const monogramInputId = useId();
  const uploadInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const initialUploadUrlRef = useRef(initialUploadUrl);
  const onUnauthenticatedRef = useRef(onUnauthenticated);
  onUnauthenticatedRef.current = onUnauthenticated;

  const [activeKind, setActiveKind] = useState<PictureActiveKind | null>(() =>
    initialKindFor(initialPicture),
  );
  const [sprite, setSprite] = useState<SootVariant>(
    parsedInitial.kind === "sprite" ? parsedInitial.variant : DEFAULT_AGENT_SPRITE,
  );
  const [monogramTheme, setMonogramTheme] = useState<MonogramThemeId>(
    parsedInitial.kind === "monogram" ? parsedInitial.theme : DEFAULT_MONOGRAM_THEME,
  );
  const [monogramText, setMonogramText] = useState<string>(
    parsedInitial.kind === "monogram" ? parsedInitial.text : suggestMonogramText(nameHint),
  );

  const [library, setLibrary] = useState<LibraryPicture[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [libraryStatus, setLibraryStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<LibraryPicture | null>(null);
  const [pendingUpload, setPendingUpload] = useState<PendingUploadItem | null>(null);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [photoError, setPhotoError] = useState("");
  const pendingUrlRef = useRef<string | null>(null);
  const lastBaseSelectionRef = useRef<
    | { kind: "descriptor"; value: string; previewUrl?: string }
    | { kind: "pending_upload"; file: File; contentType: UploadableImageType; previewUrl: string }
    | { kind: "none" }
  >(
    typeof initialPicture === "string" && initialPicture !== ""
      ? { kind: "descriptor", value: initialPicture }
      : { kind: "none" },
  );

  const emitSelection = (
    base:
      | { kind: "descriptor"; value: string; previewUrl?: string }
      | { kind: "pending_upload"; file: File; contentType: UploadableImageType; previewUrl: string }
      | { kind: "none" },
    deletes: readonly string[] = pendingDeleteIds,
  ) => {
    lastBaseSelectionRef.current = base;
    onSelectionChange(deletes.length > 0 ? { ...base, pendingDeletes: deletes } : base);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pendingUrlRef.current) {
        URL.revokeObjectURL(pendingUrlRef.current);
      }
    };
  }, []);

  const loadLibrary = useCallback(async () => {
    setLibraryStatus("loading");
    setPhotoError("");
    const result = await listLibraryPictures();
    if (!mountedRef.current) return;
    if (!result.ok) {
      if (result.code === "unauthenticated") onUnauthenticatedRef.current?.();
      setPhotoError(PICTURE_LIBRARY_ERROR_MESSAGES[result.code]);
      setLibraryStatus("error");
      return;
    }
    setLibrary(result.data.pictures);
    setNextCursor(result.data.next);
    setLibraryStatus("ready");
    const targetUrl = initialUploadUrlRef.current;
    if (targetUrl) {
      const match = result.data.pictures.find((item) => matchesInitialUpload(item, targetUrl));
      if (match) setSelectedPhoto(match);
    }
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const handleLoadMore = async () => {
    const cursor = nextCursor as string;
    setLoadingMore(true);
    setPhotoError("");
    const result = await listLibraryPictures({ cursor });
    if (!mountedRef.current) return;
    setLoadingMore(false);
    if (!result.ok) {
      if (result.code === "unauthenticated") onUnauthenticatedRef.current?.();
      setPhotoError(PICTURE_LIBRARY_ERROR_MESSAGES[result.code]);
      return;
    }
    setLibrary((prev) => [...prev, ...result.data.pictures]);
    setNextCursor(result.data.next);
  };

  const handleSpriteSelect = (variant: SootVariant) => {
    setActiveKind("sprite");
    setSprite(variant);
    setPhotoError("");
    emitSelection({ kind: "descriptor", value: formatSpritePicture(variant) });
  };

  const handleInitialsSelect = () => {
    setActiveKind("monogram");
    setPhotoError("");
    const nextText = monogramText.trim() === "" ? suggestMonogramText(nameHint) : monogramText;
    if (nextText !== monogramText) setMonogramText(nextText);
    const formatted = formatMonogramPicture(monogramTheme, nextText) as string;
    emitSelection({ kind: "descriptor", value: formatted });
  };

  const handleMonogramTextChange = (raw: string) => {
    setMonogramText(raw);
    const formatted = formatMonogramPicture(monogramTheme, raw);
    emitSelection(formatted ? { kind: "descriptor", value: formatted } : { kind: "none" });
  };

  const handleMonogramThemeSelect = (theme: MonogramThemeId) => {
    setMonogramTheme(theme);
    const formatted = formatMonogramPicture(theme, monogramText);
    emitSelection(formatted ? { kind: "descriptor", value: formatted } : { kind: "none" });
  };

  const handlePhotoSelect = (item: LibraryPicture) => {
    setActiveKind("photo");
    setSelectedPhoto(item);
    setPhotoError("");
    emitSelection({
      kind: "descriptor",
      value: item.descriptor,
      previewUrl: item.url,
    });
  };

  const handlePendingPhotoSelect = (item: PendingUploadItem) => {
    setActiveKind("photo");
    setSelectedPhoto(null);
    setPhotoError("");
    emitSelection({
      kind: "pending_upload",
      file: item.file,
      contentType: item.contentType,
      previewUrl: item.previewUrl,
    });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const validation = validatePictureFile(file);
    if (!validation.ok) {
      setPhotoError(PICTURE_ERROR_MESSAGES[validation.code]);
      return;
    }
    if (pendingUrlRef.current) {
      URL.revokeObjectURL(pendingUrlRef.current);
    }
    const previewUrl = URL.createObjectURL(file);
    pendingUrlRef.current = previewUrl;
    const staged: PendingUploadItem = {
      file,
      contentType: validation.contentType,
      previewUrl,
    };
    setPendingUpload(staged);
    setSelectedPhoto(null);
    setActiveKind("photo");
    setPhotoError("");
    emitSelection({
      kind: "pending_upload",
      file,
      contentType: validation.contentType,
      previewUrl,
    });
  };

  const handleDeletePendingPhoto = () => {
    URL.revokeObjectURL(pendingUrlRef.current as string);
    pendingUrlRef.current = null;
    setPendingUpload(null);
    if (activeKind === "photo" && selectedPhoto === null) {
      setActiveKind(null);
      emitSelection({ kind: "none" });
    }
  };

  const handleDeletePhoto = (item: LibraryPicture) => {
    const nextDeletes = [...pendingDeleteIds, item.id];
    setPendingDeleteIds(nextDeletes);
    setPhotoError("");
    if (selectedPhoto?.id === item.id) {
      setSelectedPhoto(null);
      if (activeKind === "photo") {
        setActiveKind(null);
        emitSelection({ kind: "none" }, nextDeletes);
        return;
      }
    }
    emitSelection(lastBaseSelectionRef.current, nextDeletes);
  };

  const monogramInvalid = !isValidMonogramText(monogramText);
  const activeMonogramTheme = getMonogramTheme(monogramTheme);
  const initialsBadgeText =
    monogramText.trim() !== "" ? monogramText.trim() : suggestMonogramText(nameHint);
  const visibleLibrary = library.filter((item) => !pendingDeleteIds.includes(item.id));
  const atLimit = visibleLibrary.length + (pendingUpload ? 1 : 0) >= MAX_LIBRARY_PICTURES;

  return (
    <div className="picture-picker">
      <div className="picture-gallery-section">
        <p className="picture-gallery-heading">Your photos</p>
        <input
          ref={fileInputRef}
          id={uploadInputId}
          type="file"
          accept={ALLOWED_PICTURE_MIME_TYPES.join(",")}
          className="picture-upload-input"
          disabled={disabled}
          onChange={handleFileChange}
        />

        {libraryStatus === "loading" && (
          <p role="status" className="picture-library-status">
            Loading your photos…
          </p>
        )}

        {libraryStatus === "error" && (
          <div className="picture-library-error-row">
            <p role="alert" className="landing-dialog-alert">
              {photoError}
            </p>
            <button
              type="button"
              className="landing-dialog-link"
              disabled={disabled}
              onClick={() => void loadLibrary()}
            >
              Try again
            </button>
          </div>
        )}

        {libraryStatus === "ready" && visibleLibrary.length === 0 && !pendingUpload && (
          <button
            type="button"
            className="picture-upload-dropzone"
            disabled={disabled}
            onClick={() => fileInputRef.current?.click()}
          >
            <span className="picture-upload-title">Upload photo</span>
            <span className="picture-upload-hint">
              PNG, JPEG, or WebP · up to 1 MiB · reusable across your profile and agents
            </span>
          </button>
        )}

        {libraryStatus === "ready" && (visibleLibrary.length > 0 || pendingUpload !== null) && (
          <>
            <div className="picture-library-grid">
              <button
                type="button"
                className="picture-library-upload-tile"
                disabled={disabled || atLimit}
                onClick={() => fileInputRef.current?.click()}
              >
                <span aria-hidden="true" className="picture-library-upload-plus">
                  +
                </span>
                <span>Upload</span>
              </button>
              {pendingUpload && (
                <div className="picture-library-item">
                  <button
                    type="button"
                    className="picture-library-thumb-btn"
                    aria-label={
                      activeKind === "photo" && selectedPhoto === null
                        ? "Selected photo"
                        : "Select photo"
                    }
                    aria-pressed={activeKind === "photo" && selectedPhoto === null}
                    disabled={disabled}
                    onClick={() => handlePendingPhotoSelect(pendingUpload)}
                  >
                    <img
                      src={pendingUpload.previewUrl}
                      alt=""
                      className="picture-library-thumb-img"
                    />
                  </button>
                  <button
                    type="button"
                    className="picture-library-delete"
                    aria-label="Delete photo"
                    disabled={disabled}
                    onClick={handleDeletePendingPhoto}
                  >
                    ×
                  </button>
                </div>
              )}
              {visibleLibrary.map((item) => {
                const isSelected = activeKind === "photo" && selectedPhoto?.id === item.id;
                return (
                  <div key={item.id} className="picture-library-item">
                    <button
                      type="button"
                      className="picture-library-thumb-btn"
                      aria-label={isSelected ? "Selected photo" : "Select photo"}
                      aria-pressed={isSelected}
                      disabled={disabled}
                      onClick={() => handlePhotoSelect(item)}
                    >
                      <img src={item.url} alt="" className="picture-library-thumb-img" />
                    </button>
                    {item.inUse > 0 ? (
                      <span
                        className="picture-library-inuse"
                        title="In use by your profile or an agent"
                      >
                        In use
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="picture-library-delete"
                        aria-label="Delete photo"
                        disabled={disabled}
                        onClick={() => handleDeletePhoto(item)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {nextCursor && (
              <button
                type="button"
                className="landing-dialog-link picture-library-more"
                disabled={disabled || loadingMore}
                onClick={() => void handleLoadMore()}
              >
                {loadingMore ? "Loading…" : "Load more photos"}
              </button>
            )}

            {atLimit && (
              <p className="picture-library-hint">
                {MAX_LIBRARY_PICTURES} / {MAX_LIBRARY_PICTURES} photos — delete an unused photo to
                upload another.
              </p>
            )}
          </>
        )}

        {libraryStatus !== "error" && photoError !== "" && (
          <p role="alert" className="landing-dialog-alert">
            {photoError}
          </p>
        )}
      </div>

      <div className="picture-gallery-section">
        <p className="picture-gallery-heading">Presets</p>
        <div className="profile-sprite-picker">
          {AGENT_SPRITES.map((option) => (
            <button
              key={option.id}
              type="button"
              className="profile-sprite-option"
              aria-pressed={activeKind === "sprite" && sprite === option.id}
              disabled={disabled}
              onClick={() => handleSpriteSelect(option.id)}
            >
              <img
                className="profile-sprite-thumb"
                src={sootSrc(palette, option.id)}
                srcSet={sootSrcSet(palette, option.id)}
                sizes="36px"
                alt=""
              />
              <span className="profile-sprite-label">{option.label}</span>
            </button>
          ))}
          <button
            type="button"
            className="profile-sprite-option"
            aria-pressed={activeKind === "monogram"}
            disabled={disabled}
            onClick={handleInitialsSelect}
          >
            <span
              className="picture-initials-tile-badge"
              style={{ background: activeMonogramTheme.gradient, color: activeMonogramTheme.ink }}
              aria-hidden="true"
            >
              {initialsBadgeText}
            </span>
            <span className="profile-sprite-label">Initials</span>
          </button>
        </div>

        {activeKind === "monogram" && (
          <div className="picture-monogram-panel">
            <div className="landing-field">
              <label htmlFor={monogramInputId} className="landing-field-label">
                Initials (1–{MAX_MONOGRAM_RUNES} characters)
              </label>
              <input
                id={monogramInputId}
                name="monogram-text"
                type="text"
                autoComplete="off"
                maxLength={6}
                className="landing-field-input picture-monogram-input"
                placeholder="e.g. DU"
                value={monogramText}
                disabled={disabled}
                onChange={(event) => handleMonogramTextChange(event.target.value)}
              />
              {monogramInvalid && (
                <span className="landing-field-hint">
                  Enter 1 to 3 letters or numbers with no spaces or symbols.
                </span>
              )}
            </div>

            <fieldset className="picture-fieldset picture-theme-swatches">
              <legend className="sr-only">Initials color</legend>
              {MONOGRAM_THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  className="picture-theme-swatch"
                  aria-label={theme.label}
                  aria-pressed={monogramTheme === theme.id}
                  disabled={disabled}
                  style={{ background: theme.gradient, color: theme.ink }}
                  onClick={() => handleMonogramThemeSelect(theme.id)}
                >
                  <span className="picture-theme-swatch-check" aria-hidden="true">
                    ✓
                  </span>
                </button>
              ))}
            </fieldset>
          </div>
        )}
      </div>
    </div>
  );
}
