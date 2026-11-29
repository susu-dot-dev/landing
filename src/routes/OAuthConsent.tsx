import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type { PaletteKey } from "@/canvas/types";
import {
  InkSheetPage,
  resolveInitialPalette,
  type SootVariant,
  sootSrc,
  sootSrcSet,
} from "@/components/landing/InkStage";
import { LoginDialog, type View } from "@/components/landing/LoginDialog";
import "@/components/oauth/consent.css";
import {
  AGENT_SCOPE_PRESETS,
  AGENT_SCOPES,
  AGENT_SPRITES,
  type Agent,
  type AgentScopePreset,
  type AgentScopePresetId,
  DEFAULT_AGENT_SCOPE_PRESET,
  DEFAULT_AGENT_SPRITE,
  isSelectableConsentAgent,
  isValidAgentName,
  listAllAgents,
  STANDARD_AGENT_SCOPES,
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
import { fetchSession } from "@/lib/session";
import { navigateTo } from "./OAuthLogin";

/**
 * Third-party / MCP OAuth consent screen. authsu's authorize endpoint sends the browser here as
 * `/oauth/consent?request=<sealed>` for any non-first-party resource (such as an MCP server).
 *
 * The page:
 *   1. loads the pending request details (`GET /api/oauth/request`) and checks for a session;
 *   2. runs passkey sign-in if the user is signed out;
 *   3. loads the user's active non-first-party, non-sandbox agents (`GET /api/agent`);
 *   4. lets the user pick an existing agent or create a new one (name, soot sprite, and
 *      authsu scopes tied to the agent itself);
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

function randomAgentSprite(): SootVariant {
  const index = Math.floor(Math.random() * AGENT_SPRITES.length);
  return (AGENT_SPRITES[index] as (typeof AGENT_SPRITES)[number]).id;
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
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentsLoadFailed, setAgentsLoadFailed] = useState(false);

  const [pickerMode, setPickerMode] = useState<PickerMode>("create");
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [sprite, setSprite] = useState<SootVariant>(randomAgentSprite);
  const [scopeMode, setScopeMode] = useState<ScopeMode>(DEFAULT_AGENT_SCOPE_PRESET);
  const [selectedScopes, setSelectedScopes] = useState<string[]>(() => [...STANDARD_AGENT_SCOPES]);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitError, setSubmitError] = useState<ConsentErrorCode | null>(null);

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

  const loadAgents = useCallback(async () => {
    setState({ kind: "loading_agents" });
    setAgentsLoadFailed(false);
    const result = await listAllAgents();
    if (!mountedRef.current) return;

    if (!result.ok) {
      if (result.code === "unauthenticated") {
        setState(SIGN_IN);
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
  }, []);

  useEffect(() => {
    if (request === null) return;
    let cancelled = false;
    void Promise.all([fetchOAuthRequest(request), fetchSession()]).then(([view, session]) => {
      if (cancelled) return;
      if (!view) {
        clearPendingRequest();
        setState({ kind: "error", code: "invalid_request" });
        return;
      }
      setRequestView(view);
      if (session) {
        void loadAgents();
      } else {
        setState(SIGN_IN);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [request, loadAgents]);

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
        setState(SIGN_IN);
        return;
      }

      if (TERMINAL.has(result.code)) {
        clearPendingRequest();
        setState({ kind: "error", code: result.code });
        return;
      }

      answeringRef.current = false;
      setSubmitError(result.code);
      setState({ kind: "ready" });
    },
    [request],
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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    if (pickerMode === "existing") {
      void answer(true, { id: selectedAgentId as string });
      return;
    }

    setSubmitAttempted(true);
    if (!isValidAgentName(newName)) {
      nameInputRef.current?.focus();
      return;
    }

    const scopes = activePreset ? [...activePreset.scopes] : selectedScopes;
    void answer(true, {
      new: {
        name: newName.trim(),
        profile: { sprite },
        scopes,
      },
    });
  };

  const toggleScope = (scopeId: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((id) => id !== scopeId) : [...prev, scopeId],
    );
    setSubmitError(null);
  };

  const app = requestView?.clientName ?? requestView?.clientHost ?? "this app";
  const signedOut = state.kind === "signin";
  const isError = state.kind === "error" || state.kind === "missing";
  const showNameHint = submitAttempted && pickerMode === "create" && !isValidAgentName(newName);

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
          ? `Pick an agent for ${app}.`
          : state.kind === "working" || state.kind === "redirecting"
            ? state.approve
              ? `Taking you back to ${app} now.`
              : `Letting ${app} know you declined.`
            : state.kind === "abandoned"
              ? `You can close this tab, or head back to ${app} anytime.`
              : undefined;

  return (
    <InkSheetPage
      initialPalette={palette}
      title={sheetTitle}
      description={sheetDescription}
      soot={
        isError ? "blazer" : state.kind === "ready" && pickerMode === "create" ? sprite : "courier"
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
                    const agentSprite = agent.profile.sprite ?? DEFAULT_AGENT_SPRITE;
                    const selected = selectedAgentId === agent.id;
                    return (
                      <label
                        key={agent.id}
                        className="consent-agent-card"
                        data-selected={selected ? "true" : undefined}
                      >
                        <input
                          type="radio"
                          name="selected-agent"
                          className="consent-agent-radio"
                          checked={selected}
                          onChange={() => {
                            setSelectedAgentId(agent.id);
                            setSubmitError(null);
                          }}
                        />
                        <img
                          className="consent-agent-sprite"
                          src={sootSrc(palette, agentSprite)}
                          srcSet={sootSrcSet(palette, agentSprite)}
                          sizes="44px"
                          alt=""
                          aria-hidden="true"
                        />
                        <span className="consent-agent-info">
                          <span className="consent-agent-name">{agent.name}</span>
                          {agent.scopes.length > 0 ? (
                            <ul className="consent-scope-chips" aria-label={`${agent.name} scopes`}>
                              {agent.scopes.map((scope) => (
                                <li key={scope}>
                                  <code>{scope}</code>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="consent-agent-empty-scopes">No authsu scopes</span>
                          )}
                        </span>
                      </label>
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
                    placeholder={requestView.clientName ?? "e.g. Claude Code"}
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
                        : "Agent names must be 256 characters or fewer without control characters."}
                    </span>
                  )}
                </div>

                <fieldset className="landing-field consent-fieldset">
                  <legend className="landing-field-label">Agent permissions</legend>
                  <div className="consent-section-toggle">
                    {AGENT_SCOPE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className="consent-toggle-btn"
                        aria-pressed={scopeMode === preset.id}
                        onClick={() => {
                          setScopeMode(preset.id);
                          setSubmitError(null);
                        }}
                      >
                        {preset.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="consent-toggle-btn"
                      aria-pressed={scopeMode === "custom"}
                      onClick={() => {
                        setScopeMode("custom");
                        setSubmitError(null);
                      }}
                    >
                      Custom
                    </button>
                  </div>

                  {activePreset ? (
                    <ul
                      className="consent-scope-chips"
                      aria-label={`${activePreset.label} agent scopes`}
                    >
                      {activePreset.scopes.map((scope) => (
                        <li key={scope}>
                          <code>{scope}</code>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <>
                      <p className="landing-field-hint">
                        Choose which permissions this agent holds.
                      </p>
                      <div className="consent-scope-list">
                        {AGENT_SCOPES.map((scope) => (
                          <label key={scope.id} className="consent-scope-option">
                            <input
                              type="checkbox"
                              checked={selectedScopes.includes(scope.id)}
                              onChange={() => toggleScope(scope.id)}
                            />
                            <span className="consent-scope-meta">
                              <span className="consent-scope-name">{scope.label}</span>
                              <code className="consent-scope-id">{scope.id}</code>
                              <span className="consent-scope-desc">{scope.description}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                </fieldset>

                <fieldset className="landing-field consent-fieldset">
                  <legend className="landing-field-label">Character</legend>
                  <div className="consent-sprite-grid">
                    {AGENT_SPRITES.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className="consent-sprite-option"
                        aria-pressed={sprite === option.id}
                        onClick={() => setSprite(option.id)}
                      >
                        <img
                          className="consent-sprite-thumb"
                          src={sootSrc(palette, option.id)}
                          srcSet={sootSrcSet(palette, option.id)}
                          sizes="44px"
                          alt=""
                          aria-hidden="true"
                        />
                        <span>{option.label}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              </>
            )}

            {submitError && (
              <p role="alert" className="landing-dialog-alert">
                {AGENT_CONSENT_ERROR_MESSAGES[submitError]}
              </p>
            )}

            <div className="consent-actions">
              <button type="submit" className="landing-dialog-submit">
                Approve
              </button>
              <button
                type="button"
                className="landing-dialog-link consent-deny-btn"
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
        onSignedIn={() => void loadAgents()}
      />
    </InkSheetPage>
  );
}
