import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { PaletteKey } from "@/components/landing/types";
import { PICTURE_LIBRARY_ERROR_MESSAGES } from "@/lib/pictureLibrary";
import {
  isValidName,
  normalizeName,
  PROFILE_ERROR_MESSAGES,
  type UserProfile,
  updateProfile,
} from "@/lib/profile";
import { PictureAvatar } from "./PictureAvatar";
import { PicturePicker, type PictureSelection, resolvePictureSelection } from "./PicturePicker";

export interface ProfileInspectorProps {
  name: string | null;
  email: string | null;
  picture: string | null;
  palette: PaletteKey;
  initialEditing?: boolean;
  onClose: () => void;
  onDoneEditing?: () => void;
  onEnterHouse: () => void;
  onProfileUpdated: (updated: UserProfile) => void;
  onUnauthenticated: () => void;
}

export function ProfileInspector({
  name,
  email,
  picture,
  palette,
  initialEditing = false,
  onClose,
  onDoneEditing,
  onEnterHouse,
  onProfileUpdated,
  onUnauthenticated,
}: ProfileInspectorProps) {
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const prevInitialEditingRef = useRef(initialEditing);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const nameFieldId = useId();

  const [editing, setEditing] = useState(initialEditing);
  const [draftName, setDraftName] = useState(name ?? "");
  const [selection, setSelection] = useState<PictureSelection>(() =>
    picture ? { kind: "descriptor", value: picture } : { kind: "none" },
  );
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [waitingLabel, setWaitingLabel] = useState("Saving profile…");
  const [error, setError] = useState("");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (initialEditing && !prevInitialEditingRef.current) {
      setEditing(true);
      setDraftName(name ?? "");
      setSelection(picture ? { kind: "descriptor", value: picture } : { kind: "none" });
      setError("");
    }
    prevInitialEditingRef.current = initialEditing;
  }, [initialEditing, name, picture]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && document.querySelector("dialog[open]") === null) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const startEditing = () => {
    setDraftName(name ?? "");
    setSelection(picture ? { kind: "descriptor", value: picture } : { kind: "none" });
    setSubmitAttempted(false);
    setError("");
    setEditing(true);
    queueMicrotask(() => nameInputRef.current?.focus());
  };

  const finishEditing = () => {
    if (onDoneEditing) {
      onDoneEditing();
    } else {
      setEditing(false);
    }
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    if (!isValidName(draftName)) {
      nameInputRef.current?.focus();
      return;
    }

    const normalizedNextName = normalizeName(draftName);
    const normalizedCurrentName = normalizeName(name ?? "");
    const nameChanged = normalizedNextName !== normalizedCurrentName;
    const hasPendingDeletes = (selection.pendingDeletes?.length ?? 0) > 0;

    if (selection.kind === "none" && (!nameChanged || picture !== null)) {
      setError(PROFILE_ERROR_MESSAGES.invalid_picture);
      return;
    }

    const pictureMaybeChanged =
      selection.kind === "pending_upload" ||
      (selection.kind === "descriptor" && selection.value !== (picture ?? ""));

    if (!nameChanged && !pictureMaybeChanged && !hasPendingDeletes) {
      finishEditing();
      return;
    }

    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setWaiting(true);
    setWaitingLabel("Saving profile…");
    setError("");

    const resolved = await resolvePictureSelection(selection);
    if (!mountedRef.current) return;
    if (!resolved.ok) {
      inFlightRef.current = false;
      setWaiting(false);
      if (resolved.code === "unauthenticated") onUnauthenticated();
      setError(PICTURE_LIBRARY_ERROR_MESSAGES[resolved.code]);
      return;
    }

    const nextDescriptor =
      resolved.descriptor !== null && resolved.descriptor !== (picture ?? "")
        ? resolved.descriptor
        : null;

    if (!nameChanged && nextDescriptor === null) {
      inFlightRef.current = false;
      setWaiting(false);
      setSubmitAttempted(false);
      finishEditing();
      return;
    }

    const patch: { name?: string; picture?: string | null } = {};
    if (nameChanged) patch.name = normalizedNextName;
    if (nextDescriptor !== null) patch.picture = nextDescriptor;
    const patchRes = await updateProfile(patch);
    if (!mountedRef.current) return;
    inFlightRef.current = false;
    setWaiting(false);
    if (!patchRes.ok) {
      if (patchRes.code === "unauthenticated") onUnauthenticated();
      setError(PROFILE_ERROR_MESSAGES[patchRes.code]);
      return;
    }

    setSubmitAttempted(false);
    onProfileUpdated(patchRes.data);
    finishEditing();
  };

  const displayName = name?.trim() ? name.trim() : "Your Account";
  const previewPicture = editing
    ? selection.kind === "descriptor"
      ? selection.value
      : null
    : picture;
  const previewSrc =
    editing && (selection.kind === "descriptor" || selection.kind === "pending_upload")
      ? (selection.previewUrl ?? null)
      : null;
  const showNameHint = submitAttempted && !isValidName(draftName);

  return (
    <div className="profile-inspector-dock profile-ui-reveal">
      <aside className="landing-dialog-sheet profile-inspector" aria-label="Profile details">
        <div className="landing-dialog-topbar">
          <span className="landing-dialog-brand" aria-hidden="true">
            <span className="landing-dialog-seal" />
            susu.dev
          </span>
          <button
            type="button"
            className="landing-dialog-close"
            aria-label="Close details"
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="landing-dialog-hero org-inspector-hero" data-has-soot="true">
          <div className="landing-dialog-heading">
            <p className="profile-inspector-eyebrow">Account</p>
            <h2 className="profile-inspector-title">{displayName}</h2>
            {email && <p className="profile-inspector-sub">{email}</p>}
          </div>
          <div className="landing-dialog-soot" aria-hidden="true">
            <PictureAvatar
              picture={previewPicture}
              previewSrc={previewSrc}
              palette={palette}
              fallbackName={editing ? draftName || name : name}
              size="lg"
              imgClassName="landing-dialog-soot-img"
            />
          </div>
        </div>

        <div className="landing-dialog-body profile-inspector-body">
          {!editing ? (
            <div className="profile-inspector-actions">
              <button type="button" className="profile-action-btn" onClick={startEditing}>
                Edit profile
              </button>
              <button
                type="button"
                className="profile-action-btn profile-action-btn-primary"
                onClick={onEnterHouse}
              >
                Manage agents →
              </button>
            </div>
          ) : (
            <form
              className="landing-dialog-form profile-inspector-rename"
              onSubmit={(event) => void handleSave(event)}
              noValidate
            >
              <div className="landing-field">
                <label htmlFor={nameFieldId} className="landing-field-label">
                  Display name
                </label>
                <input
                  ref={nameInputRef}
                  id={nameFieldId}
                  name="display-name"
                  type="text"
                  autoComplete="name"
                  className="landing-field-input"
                  value={draftName}
                  disabled={waiting}
                  onChange={(event) => {
                    setDraftName(event.target.value);
                    if (error !== "") setError("");
                  }}
                />
                {showNameHint && (
                  <span className="landing-field-hint">
                    {draftName.trim() === ""
                      ? "Please enter a display name."
                      : "Please enter a shorter, plain display name without invisible characters."}
                  </span>
                )}
              </div>

              <fieldset className="landing-field profile-scope-fieldset">
                <legend className="landing-field-label">Picture</legend>
                <PicturePicker
                  initialPicture={picture}
                  palette={palette}
                  nameHint={draftName}
                  disabled={waiting}
                  onSelectionChange={(next) => {
                    setSelection(next);
                    if (error !== "") setError("");
                  }}
                  onUnauthenticated={onUnauthenticated}
                />
              </fieldset>

              {waiting && (
                <p role="status" aria-live="polite" className="landing-dialog-status">
                  <span className="landing-dialog-status-row">
                    <span className="landing-dialog-pulse" aria-hidden="true" />
                    {waitingLabel}
                  </span>
                </p>
              )}

              {error !== "" && (
                <p role="alert" className="landing-dialog-alert">
                  {error}
                </p>
              )}

              <div className="profile-inspector-actions">
                <button
                  type="submit"
                  className="profile-action-btn profile-action-btn-primary"
                  disabled={waiting}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="profile-action-btn profile-action-btn-ghost"
                  disabled={waiting}
                  onClick={() => {
                    setSubmitAttempted(false);
                    setError("");
                    finishEditing();
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </aside>
    </div>
  );
}
