import { type FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type { PaletteKey } from "@/canvas/types";
import {
  InkSheetPage,
  resolveInitialPalette,
  type SootVariant,
} from "@/components/landing/InkStage";
import { LoginDialog, type View } from "@/components/landing/LoginDialog";
import "@/components/oauth/consent.css";
import { AppearanceField } from "@/components/profile/AppearanceField";
import { PictureAvatar } from "@/components/profile/PictureAvatar";
import {
  describePictureSelection,
  type PictureSelection,
  resolvePictureSelection,
  shufflePictureSelection,
} from "@/components/profile/PicturePicker";
import { useSession } from "@/hooks/useSession";
import {
  AGENT_PERMISSION_GROUPS,
  AGENT_PERMISSIONS,
  AGENT_SCOPE_PRESETS,
  AGENT_SPRITES,
  type Agent,
  type AgentPermission,
  type AgentScopePreset,
  type AgentScopePresetId,
  combineAgentPermissions,
  DEFAULT_AGENT_SCOPE_PRESET,
  DEFAULT_AGENT_SPRITE,
  isSelectableConsentAgent,
  isValidAgentName,
  listAllAgents,
  missingRequestedPermissions,
  permissionLabel,
  resolveStandardPermissions,
  splitAgentPermissions,
} from "@/lib/agents";
import {
  type ConsentAgentChoice,
  type ConsentErrorCode,
  clearPendingRequest,
  fetchOAuthRequest,
  loadPendingRequest,
  type OAuthRequestView,
  REQUEST_PARAM,
  savePendingRequest,
  submitConsent,
} from "@/lib/oauth";
import { AGENT_CONSENT_ERROR_MESSAGES } from "@/lib/passkeyMessages";
import { PICTURE_LIBRARY_ERROR_MESSAGES } from "@/lib/pictureLibrary";
import { formatSpritePicture } from "@/lib/pictures";
import { fetchSession } from "@/lib/session";
import { navigateTo } from "./OAuthLogin";

/**
 * Third-party / MCP OAuth consent screen. authsu's authorize endpoint sends the browser here as
 * `/oauth/consent?request=<sealed>` for any non-trusted client.
 *
 * The page:
 *   1. loads the pending request details (`GET /api/oauth/request`) and checks for a session;
 *   2. runs passkey sign-in if the user is signed out;
 *   3. loads the user's active non-sandbox agents (`GET /api/agent`);
 *   4. lets the user pick an existing agent or create a new one with unified permissions
 *      (partitioned into `scopes` and `appScopes` on submit);
 *   5. submits `POST /api/oauth/consent` and navigates to the returned redirect.
 */

type State =
  | { kind: "checking" }
  | { kind: "signin"; mode: View; dialog: boolean }
  | { kind: "loading_agents" }
  | { kind: "ready" }
  | { kind: "working"; approve: boolean }
  | { kind: "redirecting"; approve: boolean }
  | { kind: "error"; code: ConsentErrorCode }
  | { kind: "abandoned" }
  | { kind: "missing" };

type PickerMode = "existing" | "create";
type ScopeMode = AgentScopePresetId | "custom";

/** Errors after which trying again with the same sealed request cannot succeed. */
const TERMINAL: ReadonlySet<ConsentErrorCode> = new Set([
  "consent_replayed",
  "invalid_request",
  "invalid_consent",
]);

const SIGN_IN: State = { kind: "signin", mode: "login", dialog: true };

const MAX_AGENT_CARD_PILLS = 5;

function PermissionCheckboxList({
  items,
  selectedPermissions,
  onToggle,
  className = "consent-scope-list",
}: {
  items: readonly AgentPermission[];
  selectedPermissions: readonly string[];
  onToggle: (id: string) => void;
  className?: string;
}) {
  return (
    <div className={className}>
      {items.map((permission) => (
        <label key={permission.id} className="consent-scope-option">
          <input
            type="checkbox"
            checked={selectedPermissions.includes(permission.id)}
            onChange={() => onToggle(permission.id)}
          />
          <span className="consent-scope-meta">
            <span className="consent-scope-name">{permission.label}</span>
            <span className="consent-scope-desc">{permission.description}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

function randomAgentSprite(): SootVariant {
  const index = Math.floor(Math.random() * AGENT_SPRITES.length);
  return (AGENT_SPRITES[index] as (typeof AGENT_SPRITES)[number]).id;
}

function defaultAgentName(view: OAuthRequestView): string {
  const client = (view.clientName ?? "").trim();
  if (client !== "") return client;
  return (view.clientHost ?? "").trim();
}

export function OAuthConsent() {
  const [params] = useSearchParams();
  const fromUrl = params.get(REQUEST_PARAM);
  const [request] = useState(() => (fromUrl ? fromUrl : loadPendingRequest()));
  const [palette] = useState<PaletteKey>(() => resolveInitialPalette());

  const [state, setState] = useState<State>(
    request === null ? { kind: "missing" } : { kind: "checking" },
  );
  const [requestView, setRequestView] = useState<OAuthRequestView | null>(null);
  const {
    session,
    signingOut: switchingAccount,
    signOutError,
    refresh: refreshSession,
    signOut,
    clearSession,
    clearSignOutError,
  } = useSession();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentsLoadFailed, setAgentsLoadFailed] = useState(false);

  const [pickerMode, setPickerMode] = useState<PickerMode>("create");
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [expandedAgentIds, setExpandedAgentIds] = useState<ReadonlySet<string>>(() => new Set());
  const [newName, setNewName] = useState("");
  const [initialSprite] = useState<SootVariant>(randomAgentSprite);
  const [pictureSelection, setPictureSelection] = useState<PictureSelection>(() => ({
    kind: "descriptor",
    value: formatSpritePicture(initialSprite),
  }));
  const [appearanceExpanded, setAppearanceExpanded] = useState(false);
  const [appearanceSyncKey, setAppearanceSyncKey] = useState(0);
  const [scopeMode, setScopeMode] = useState<ScopeMode>(DEFAULT_AGENT_SCOPE_PRESET);
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>(() =>
    resolveStandardPermissions(),
  );
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const answeringRef = useRef(false);
  const mountedRef = useRef(true);
  const nameId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (request !== null) savePendingRequest(request);
  }, [request]);

  const handleUnauthenticated = useCallback(() => {
    clearSession();
    setState(SIGN_IN);
  }, [clearSession]);

  const loadAgents = useCallback(async () => {
    setState({ kind: "loading_agents" });
    setAgentsLoadFailed(false);
    const result = await listAllAgents();
    if (!mountedRef.current) return;

    if (!result.ok) {
      if (result.code === "unauthenticated") {
        handleUnauthenticated();
        return;
      }
      setAgents([]);
      setAgentsLoadFailed(true);
      setPickerMode("create");
      setSelectedAgentId(null);
      setState({ kind: "ready" });
      return;
    }

    const selectable = result.data.filter(isSelectableConsentAgent);
    setAgents(selectable);
    const first = selectable[0];
    if (first) {
      setPickerMode("existing");
      setSelectedAgentId(first.id);
    } else {
      setPickerMode("create");
      setSelectedAgentId(null);
    }
    setState({ kind: "ready" });
  }, [handleUnauthenticated]);

  useEffect(() => {
    if (request === null) return;
    let cancelled = false;
    void Promise.all([fetchOAuthRequest(request), refreshSession()]).then(([view, nextSession]) => {
      if (cancelled) return;
      if (!view) {
        clearPendingRequest();
        setState({ kind: "error", code: "invalid_request" });
        return;
      }
      setRequestView(view);
      setNewName(defaultAgentName(view));
      setSelectedPermissions(resolveStandardPermissions(view.scopes));
      if (nextSession) {
        void loadAgents();
      } else {
        handleUnauthenticated();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [request, refreshSession, loadAgents, handleUnauthenticated]);

  const answer = useCallback(
    async (approve: boolean, agent?: ConsentAgentChoice) => {
      if (answeringRef.current) return;
      answeringRef.current = true;
      setSubmitError(null);
      setState({ kind: "working", approve });

      const result = await submitConsent(request as string, approve, agent);
      if (!mountedRef.current) return;

      if (result.ok) {
        clearPendingRequest();
        setState({ kind: "redirecting", approve });
        navigateTo(result.redirect);
        return;
      }

      if (result.code === "unauthenticated") {
        answeringRef.current = false;
        handleUnauthenticated();
        return;
      }

      if (TERMINAL.has(result.code)) {
        clearPendingRequest();
        setState({ kind: "error", code: result.code });
        return;
      }

      answeringRef.current = false;
      setSubmitError(AGENT_CONSENT_ERROR_MESSAGES[result.code]);
      setState({ kind: "ready" });
    },
    [request, handleUnauthenticated],
  );

  const cancelSignedOut = async () => {
    if (await fetchSession()) {
      void answer(false);
    } else if (mountedRef.current) {
      clearPendingRequest();
      setState({ kind: "abandoned" });
    }
  };

  const activePreset =
    scopeMode === "custom"
      ? null
      : (AGENT_SCOPE_PRESETS.find((preset) => preset.id === scopeMode) as AgentScopePreset);

  const presetPermissions = useMemo(() => {
    if (!activePreset) return selectedPermissions;
    if (activePreset.id === "standard") {
      return resolveStandardPermissions(requestView?.scopes);
    }
    return [...activePreset.permissions];
  }, [activePreset, requestView?.scopes, selectedPermissions]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    if (pickerMode === "existing") {
      void answer(true, { id: selectedAgentId as string });
      return;
    }

    setSubmitAttempted(true);
    if (!isValidAgentName(newName)) {
      setAppearanceExpanded(true);
      nameInputRef.current?.focus();
      return;
    }

    if (pictureSelection.kind === "none") {
      setAppearanceExpanded(true);
      setSubmitError(AGENT_CONSENT_ERROR_MESSAGES.invalid_picture);
      return;
    }

    setSubmitting(true);
    const resolved = await resolvePictureSelection(pictureSelection);
    if (!mountedRef.current) return;
    setSubmitting(false);
    if (!resolved.ok) {
      if (resolved.code === "unauthenticated") {
        handleUnauthenticated();
        return;
      }
      setSubmitError(PICTURE_LIBRARY_ERROR_MESSAGES[resolved.code]);
      return;
    }

    const { scopes, appScopes } = splitAgentPermissions(presetPermissions);
    void answer(true, {
      new: {
        name: newName.trim(),
        picture: resolved.descriptor as string,
        scopes,
        appScopes,
      },
    });
  };

  const togglePermission = (permissionId: string) => {
    setSelectedPermissions((prev) =>
      prev.includes(permissionId)
        ? prev.filter((id) => id !== permissionId)
        : [...prev, permissionId],
    );
    setSubmitError(null);
  };

  const toggleAgentPermissions = (agentId: string) => {
    setExpandedAgentIds((prev) => {
      const next = new Set(prev);
      if (next.has(agentId)) next.delete(agentId);
      else next.add(agentId);
      return next;
    });
  };

  const selectScopeMode = (nextMode: ScopeMode) => {
    if (nextMode === "custom" && scopeMode !== "custom") {
      setSelectedPermissions(presetPermissions);
    }
    setScopeMode(nextMode);
    setSubmitError(null);
  };

  const app = requestView?.clientName ?? requestView?.clientHost ?? "this app";
  const signedOut = state.kind === "signin";
  const isError = state.kind === "error" || state.kind === "missing";

  const handleSwitchAccount = async () => {
    setSubmitError(null);
    const ok = await signOut("Couldn't sign out to switch accounts. Please try again.");
    if (!mountedRef.current || !ok) return;
    setAgents([]);
    setSelectedAgentId(null);
    setState(SIGN_IN);
  };

  const handleSignedIn = async () => {
    clearSignOutError();
    setState({ kind: "loading_agents" });
    const nextSession = await refreshSession();
    if (!mountedRef.current) return;
    if (!nextSession) {
      handleUnauthenticated();
      return;
    }
    await loadAgents();
  };

  const showNameHint = submitAttempted && pickerMode === "create" && !isValidAgentName(newName);

  const selectedAgent =
    pickerMode === "existing" ? agents.find((a) => a.id === selectedAgentId) : undefined;
  const heroPicture = isError
    ? formatSpritePicture("blazer")
    : state.kind === "ready"
      ? pickerMode === "create"
        ? pictureSelection.kind === "descriptor"
          ? pictureSelection.value
          : null
        : (selectedAgent?.picture ?? null)
      : formatSpritePicture("courier");

  const sheetTitle =
    state.kind === "abandoned"
      ? "Authorization cancelled"
      : isError
        ? `Couldn't authorize ${app}`
        : `Authorize ${app}`;

  const sheetDescription =
    state.kind === "checking" || state.kind === "loading_agents"
      ? "Preparing your authorization…"
      : signedOut
        ? `Sign in to choose an agent for ${app}.`
        : state.kind === "ready"
          ? pickerMode === "existing"
            ? `Choose which agent acts for ${app}.`
            : `Create an agent and choose its permissions.`
          : state.kind === "working" || state.kind === "redirecting"
            ? state.approve
              ? `Taking you back to ${app} now.`
              : `Letting ${app} know you declined.`
            : state.kind === "abandoned"
              ? `You can close this tab, or head back to ${app} anytime.`
              : undefined;

  const appearanceSummary = describePictureSelection(pictureSelection);

  const shuffleAppearance = () => {
    setPictureSelection((current) => shufflePictureSelection(current));
    setAppearanceSyncKey((k) => k + 1);
    setSubmitError(null);
  };

  const primaryGroups = AGENT_PERMISSION_GROUPS.filter((g) => !g.advanced);
  const advancedPermissions = AGENT_PERMISSIONS.filter((p) => p.group === "advanced");
  const selectedAdvancedCount = advancedPermissions.filter((p) =>
    selectedPermissions.includes(p.id),
  ).length;

  const signedInAccountLabel = session?.name ?? session?.email ?? "Signed in";
  const topbarAction =
    session && (state.kind === "ready" || state.kind === "loading_agents") ? (
      <div className="consent-account-chip">
        <PictureAvatar
          picture={session.picture}
          palette={palette}
          fallbackName={signedInAccountLabel}
          size="xs"
        />
        <span className="consent-account-name" title={session.email ?? signedInAccountLabel}>
          {signedInAccountLabel}
        </span>
        <span className="consent-account-sep" aria-hidden="true">
          ·
        </span>
        <button
          type="button"
          className="consent-switch-account"
          disabled={switchingAccount || submitting}
          onClick={() => void handleSwitchAccount()}
        >
          {switchingAccount ? "Switching…" : "Switch account"}
        </button>
      </div>
    ) : undefined;

  return (
    <InkSheetPage
      initialPalette={palette}
      title={sheetTitle}
      description={sheetDescription}
      topbarAction={topbarAction}
      heroMedia={
        <PictureAvatar
          picture={heroPicture}
          previewSrc={
            state.kind === "ready" &&
            pickerMode === "create" &&
            (pictureSelection.kind === "descriptor" || pictureSelection.kind === "pending_upload")
              ? (pictureSelection.previewUrl ?? null)
              : null
          }
          palette={palette}
          fallbackName={
            state.kind === "ready"
              ? pickerMode === "create"
                ? newName
                : selectedAgent?.name
              : undefined
          }
          fallbackSprite={DEFAULT_AGENT_SPRITE}
          size="lg"
          imgClassName="landing-dialog-soot-img"
        />
      }
      wide={state.kind === "ready"}
    >
      <div aria-live="polite" className="landing-dialog-form">
        {state.kind === "missing" && (
          <p role="alert" className="landing-dialog-alert">
            This authorization link looks incomplete. Go back to the app and start again.
          </p>
        )}

        {(state.kind === "checking" || state.kind === "loading_agents") && (
          <p role="status" className="landing-dialog-status">
            <span className="landing-dialog-status-row">
              <span className="landing-dialog-pulse" aria-hidden="true" />
              {state.kind === "checking" ? "Checking your sign-in status…" : "Loading your agents…"}
            </span>
          </p>
        )}

        {signedOut && (
          <div className="ink-sheet-actions">
            <button
              type="button"
              className="landing-dialog-submit"
              onClick={() => setState({ kind: "signin", mode: "login", dialog: true })}
            >
              Sign in
            </button>
            <div className="ink-sheet-links">
              <button
                type="button"
                className="landing-dialog-link"
                onClick={() => setState({ kind: "signin", mode: "register", dialog: true })}
              >
                Have an invitation? Create an account
              </button>
              <button
                type="button"
                className="landing-dialog-link"
                onClick={() => void cancelSignedOut()}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {state.kind === "ready" && requestView && (
          <form className="landing-dialog-form" onSubmit={handleSubmit} noValidate>
            <section className="consent-request-card" aria-label="Authorization details">
              <div className="consent-request-hosts">
                {requestView.clientHost && (
                  <span className="consent-host-badge">{requestView.clientHost}</span>
                )}
                {requestView.clientHost && requestView.resourceName && (
                  <span className="consent-host-arrow" aria-hidden="true">
                    →
                  </span>
                )}
                {requestView.resourceName && (
                  <span className="consent-resource-name">{requestView.resourceName}</span>
                )}
              </div>
              {(requestView.scopes.length > 0 || requestView.openid) && (
                <div className="consent-request-asks">
                  <span className="consent-request-label">Requesting</span>
                  <ul className="consent-perm-pills" aria-label="Requested permissions">
                    {requestView.scopes.map((scope) => (
                      <li key={scope} className="consent-perm-pill">
                        {permissionLabel(scope)}
                      </li>
                    ))}
                    {requestView.scopes.length === 0 && requestView.openid && (
                      <li className="consent-perm-pill">Sign-in identity</li>
                    )}
                  </ul>
                </div>
              )}
            </section>

            {agentsLoadFailed && (
              <div role="alert" className="landing-dialog-alert consent-warning-row">
                <span>Couldn't load your existing agents. You can still create a new one.</span>
                <button
                  type="button"
                  className="landing-dialog-link"
                  onClick={() => void loadAgents()}
                >
                  Retry
                </button>
              </div>
            )}

            {pickerMode === "existing" ? (
              <fieldset className="landing-field consent-fieldset">
                <legend className="landing-field-label">Select an agent</legend>
                <div className="consent-agent-list">
                  {agents.map((agent) => {
                    const selected = selectedAgentId === agent.id;
                    const permissions = combineAgentPermissions(agent);
                    const expanded = expandedAgentIds.has(agent.id);
                    const visible = expanded
                      ? permissions
                      : permissions.slice(0, MAX_AGENT_CARD_PILLS);
                    const overflow = permissions.length - MAX_AGENT_CARD_PILLS;
                    const missing = selected
                      ? missingRequestedPermissions(agent, requestView.scopes)
                      : [];
                    const radioId = `${nameId}-agent-${agent.id}`;
                    return (
                      <div
                        key={agent.id}
                        className="consent-agent-card"
                        data-selected={selected ? "true" : undefined}
                      >
                        <input
                          id={radioId}
                          type="radio"
                          name="selected-agent"
                          className="consent-agent-radio"
                          checked={selected}
                          onChange={() => {
                            setSelectedAgentId(agent.id);
                            setSubmitError(null);
                          }}
                        />
                        <label htmlFor={radioId} className="consent-agent-sprite-link">
                          <PictureAvatar
                            picture={agent.picture}
                            palette={palette}
                            fallbackName={agent.name}
                            size="sm"
                            className="consent-agent-sprite"
                            imgClassName="consent-agent-sprite"
                          />
                        </label>
                        <div className="consent-agent-info">
                          <label htmlFor={radioId} className="consent-agent-name">
                            {agent.name}
                          </label>
                          {permissions.length > 0 ? (
                            <ul
                              className="consent-perm-pills"
                              aria-label={`${agent.name} permissions`}
                            >
                              {visible.map((id) => (
                                <li key={id} className="consent-perm-pill">
                                  {permissionLabel(id)}
                                </li>
                              ))}
                              {overflow > 0 && (
                                <li>
                                  <button
                                    type="button"
                                    className="consent-perm-pill consent-perm-pill-toggle"
                                    aria-expanded={expanded}
                                    onClick={() => toggleAgentPermissions(agent.id)}
                                  >
                                    {expanded ? "Show less" : `+${overflow} more`}
                                  </button>
                                </li>
                              )}
                            </ul>
                          ) : (
                            <span className="consent-agent-empty-scopes">No permissions</span>
                          )}
                          {missing.length > 0 && (
                            <span className="consent-agent-missing">
                              Missing requested access:{" "}
                              {missing.map((id) => permissionLabel(id)).join(", ")}. Approve to
                              continue with this agent&apos;s current permissions, or create a new
                              agent below.
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="consent-create-trigger"
                  onClick={() => {
                    setPickerMode("create");
                    setSubmitError(null);
                  }}
                >
                  <span aria-hidden="true">+</span> Create new agent
                </button>
              </fieldset>
            ) : (
              <>
                {agents.length > 0 && (
                  <div className="consent-mode-back">
                    <button
                      type="button"
                      className="landing-dialog-link"
                      onClick={() => {
                        setPickerMode("existing");
                        setSubmitError(null);
                      }}
                    >
                      <span aria-hidden="true">←</span> Use an existing agent
                    </button>
                  </div>
                )}

                <AppearanceField
                  fieldsetClassName="landing-field consent-fieldset"
                  selection={pictureSelection}
                  defaultPicture={formatSpritePicture(initialSprite)}
                  palette={palette}
                  nameHint={newName}
                  imgClassName="consent-agent-sprite"
                  titleText={newName.trim() || "Untitled agent"}
                  subtitleText={`${appearanceSummary.title} · ${appearanceSummary.subtitle}`}
                  expanded={appearanceExpanded}
                  syncKey={appearanceSyncKey}
                  disabled={submitting}
                  onToggleExpanded={() => setAppearanceExpanded((open) => !open)}
                  onShuffle={shuffleAppearance}
                  onSelectionChange={(next) => {
                    setPictureSelection(next);
                    setSubmitError(null);
                  }}
                  onUnauthenticated={handleUnauthenticated}
                  drawerHeader={
                    <div className="landing-field">
                      <label htmlFor={nameId} className="landing-field-label">
                        Agent name
                      </label>
                      <input
                        ref={nameInputRef}
                        id={nameId}
                        name="agent-name"
                        type="text"
                        autoComplete="off"
                        placeholder="e.g. Claude Code"
                        className="landing-field-input"
                        value={newName}
                        onChange={(event) => {
                          setNewName(event.target.value);
                          setSubmitError(null);
                        }}
                      />
                      {showNameHint && (
                        <span className="landing-field-hint">
                          {newName.trim() === ""
                            ? "Please enter a name for this agent."
                            : "Please enter a shorter, plain agent name without invisible characters."}
                        </span>
                      )}
                    </div>
                  }
                />

                <fieldset className="landing-field consent-fieldset">
                  <legend className="landing-field-label">Permissions</legend>
                  <div className="consent-section-toggle">
                    {AGENT_SCOPE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className="consent-toggle-btn"
                        aria-pressed={scopeMode === preset.id}
                        onClick={() => selectScopeMode(preset.id)}
                      >
                        {preset.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="consent-toggle-btn"
                      aria-pressed={scopeMode === "custom"}
                      onClick={() => selectScopeMode("custom")}
                    >
                      Custom
                    </button>
                  </div>

                  {activePreset ? (
                    <div className="consent-preset-summary">
                      <p className="consent-preset-desc">{activePreset.description}</p>
                      <ul
                        className="consent-perm-pills"
                        aria-label={`${activePreset.label} agent permissions`}
                      >
                        {presetPermissions.map((id) => (
                          <li key={id} className="consent-perm-pill">
                            {permissionLabel(id)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="consent-custom-groups">
                      {primaryGroups.map((group) => {
                        const items = AGENT_PERMISSIONS.filter((p) => p.group === group.id);
                        return (
                          <div key={group.id} className="consent-perm-group">
                            <span className="consent-perm-group-title">{group.label}</span>
                            <PermissionCheckboxList
                              items={items}
                              selectedPermissions={selectedPermissions}
                              onToggle={togglePermission}
                            />
                          </div>
                        );
                      })}

                      <details className="consent-advanced">
                        <summary className="consent-advanced-summary">
                          <span>Advanced account access</span>
                          {selectedAdvancedCount > 0 && (
                            <span className="consent-advanced-count">
                              {selectedAdvancedCount} selected
                            </span>
                          )}
                        </summary>
                        <PermissionCheckboxList
                          items={advancedPermissions}
                          selectedPermissions={selectedPermissions}
                          onToggle={togglePermission}
                          className="consent-scope-list consent-advanced-list"
                        />
                      </details>
                    </div>
                  )}
                </fieldset>
              </>
            )}

            {(submitError ?? signOutError) && (
              <p role="alert" className="landing-dialog-alert">
                {submitError ?? signOutError}
              </p>
            )}

            <div className="consent-actions">
              <button type="submit" className="landing-dialog-submit" disabled={submitting}>
                {submitting ? "Authorizing…" : "Approve"}
              </button>
              <button
                type="button"
                className="landing-dialog-link consent-deny-btn"
                disabled={submitting}
                onClick={() => void answer(false)}
              >
                Deny
              </button>
            </div>
          </form>
        )}

        {(state.kind === "working" || state.kind === "redirecting") && (
          <p role="status" className="landing-dialog-status">
            <span className="landing-dialog-status-row">
              <span className="landing-dialog-pulse" aria-hidden="true" />
              {state.approve ? `Authorizing ${app}…` : `Declining ${app}…`}
            </span>
          </p>
        )}

        {state.kind === "error" && (
          <p role="alert" className="landing-dialog-alert">
            {AGENT_CONSENT_ERROR_MESSAGES[state.code]}
          </p>
        )}
      </div>

      <LoginDialog
        open={signedOut && state.dialog}
        mode={signedOut ? state.mode : "login"}
        onClose={() => setState({ kind: "signin", mode: "login", dialog: false })}
        onSignedIn={() => void handleSignedIn()}
      />
    </InkSheetPage>
  );
}
