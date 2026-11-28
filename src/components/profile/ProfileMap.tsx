import { type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  computeMapPinPositions,
  HARBOR_ANCHOR,
  InkMap,
  type MapController,
  type MapOptions,
  type MapPoint,
} from "@/canvas";
import {
  InkDefs,
  PALETTE_STORAGE_KEY,
  resolveInitialPalette,
  type SootVariant,
  sootSrc,
  sootSrcSet,
} from "@/components/landing/InkStage";
import { PALETTE_KEYS, type PaletteKey } from "@/components/landing/types";
import { APP_URL } from "@/lib/app";
import type { ApiKey, CreatedApiKey } from "@/lib/keys";
import { CreateKeyDialog } from "./CreateKeyDialog";
import { KeyDetailSheet } from "./KeyDetailSheet";

export type MapFactory = (canvas: HTMLCanvasElement, options: MapOptions) => MapController;

const defaultCreateMap: MapFactory = (canvas, options) => new InkMap(canvas, options);

const RESIZE_SETTLE_MS = 350;

interface MapSoot {
  id: string;
  variant: SootVariant;
  x: number;
  y: number;
  size: number;
}

const MAP_SOOTS: readonly MapSoot[] = [
  { id: "harbor-host", variant: "nehru", x: 0.535, y: 0.625, size: 42 },
  { id: "west-courier", variant: "courier", x: 0.255, y: 0.585, size: 36 },
  { id: "downs-keeper", variant: "coat", x: 0.405, y: 0.485, size: 36 },
  { id: "grove-wanderer", variant: "sari", x: 0.725, y: 0.495, size: 36 },
];

interface PreviewNode {
  id: string;
  name: string;
  kind: "agent" | "org";
  x: number;
  y: number;
  description: string;
}

const PREVIEW_AGENTS: readonly PreviewNode[] = [
  {
    id: "preview-agent-1",
    name: "Research Agent",
    kind: "agent",
    x: 0.77,
    y: 0.34,
    description:
      "Agents will appear on this layer once agent management is connected. You will be able to inspect each agent and its keys from the map.",
  },
  {
    id: "preview-agent-2",
    name: "Triage Agent",
    kind: "agent",
    x: 0.81,
    y: 0.54,
    description:
      "Agents will appear on this layer once agent management is connected. You will be able to inspect each agent and its keys from the map.",
  },
];

const PREVIEW_ORGS: readonly PreviewNode[] = [
  {
    id: "preview-org-1",
    name: "Organizations",
    kind: "org",
    x: 0.61,
    y: 0.23,
    description:
      "Organization management will appear on this layer so you can view shared memberships and team spaces alongside your personal keys.",
  },
];

type SelectedPin =
  | { kind: "harbor" }
  | { kind: "key"; id: string }
  | { kind: "agent"; id: string }
  | { kind: "org"; id: string }
  | null;

export type ProfileMapStatus = "loading" | "signed_out" | "error" | "ready";

export interface ProfileMapProps {
  status?: ProfileMapStatus;
  userName: string | null;
  keys: ApiKey[];
  errorMessage?: string;
  onRetry?: () => void;
  onOpenSignIn?: () => void;
  onOpenRegister?: () => void;
  signInDialog?: ReactNode;
  onKeyCreated: (created: CreatedApiKey) => void;
  onKeyUpdated: (updated: ApiKey) => void;
  onUnauthenticated: () => void;
  onLogout: () => void;
  logoutError?: string | null;
  initialPalette?: PaletteKey;
  createMap?: MapFactory;
}

export function ProfileMap({
  status = "ready",
  userName,
  keys,
  errorMessage,
  onRetry,
  onOpenSignIn,
  onOpenRegister,
  signInDialog,
  onKeyCreated,
  onKeyUpdated,
  onUnauthenticated,
  onLogout,
  logoutError = null,
  initialPalette,
  createMap = defaultCreateMap,
}: ProfileMapProps) {
  const [palette, setPalette] = useState<PaletteKey>(() => resolveInitialPalette(initialPalette));
  const [mapReady, setMapReady] = useState(false);
  const [showKeys, setShowKeys] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [showAgents, setShowAgents] = useState(false);
  const [showOrgs, setShowOrgs] = useState(false);
  const [selectedPin, setSelectedPin] = useState<SelectedPin>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<MapController | null>(null);
  const createTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current as HTMLCanvasElement;
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const map = createMap(canvas, {
      palette,
      reducedMotion: reducedMotionQuery.matches,
      onDrawComplete: () => setMapReady(true),
    });
    mapRef.current = map;

    const handleReducedMotionChange = (event: MediaQueryListEvent) => {
      map.setReducedMotion(event.matches);
    };
    reducedMotionQuery.addEventListener("change", handleReducedMotionChange);

    map.resize();

    let settleTimer: number | null = null;
    const handleResize = () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        map.resize();
      }, RESIZE_SETTLE_MS);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      reducedMotionQuery.removeEventListener("change", handleReducedMotionChange);
      map.dispose();
      mapRef.current = null;
    };
  }, [createMap, palette]);

  // Clicking the bare map background cycles to the next palette (matching LandingStage).
  const handleStageClick = useCallback((event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    if (!target.closest(".profile-toolbar-right")) {
      setIsAccountMenuOpen(false);
    }
    if (target.closest("button, a, input, select, dialog, aside, header")) {
      return;
    }
    setPalette((current) => {
      const next = PALETTE_KEYS[
        (PALETTE_KEYS.indexOf(current) + 1) % PALETTE_KEYS.length
      ] as PaletteKey;
      try {
        window.sessionStorage.setItem(PALETTE_STORAGE_KEY, next);
      } catch {
        // Ignore storage failures in restricted browsing contexts.
      }
      return next;
    });
  }, []);

  const isReady = status === "ready";

  // When the session ends (logout, 401, reload), drop the create dialog so a freshly issued
  // plaintext token never lingers in state/DOM behind the signed-out screen.
  useEffect(() => {
    if (!isReady) setIsCreateOpen(false);
  }, [isReady]);
  const hasInactiveKeys = keys.some((key) => key.status !== "active");
  const visibleKeys =
    isReady && showKeys
      ? showInactive
        ? keys
        : keys.filter((key) => key.status === "active")
      : [];

  // Reserve one extra map slot for the contextual "+ New API key" pin when keys are visible.
  const pinPositions = computeMapPinPositions(visibleKeys.length > 0 ? visibleKeys.length + 1 : 0);
  const positionedKeys = visibleKeys.map((key, index) => ({
    key,
    pos: pinPositions[index] as MapPoint,
  }));
  const addKeyPinPos =
    visibleKeys.length > 0 ? (pinPositions[visibleKeys.length] as MapPoint) : null;

  const selectedKey =
    isReady && selectedPin?.kind === "key"
      ? keys.find((key) => key.id === selectedPin.id)
      : undefined;
  const selectedPreview =
    isReady && selectedPin?.kind === "agent"
      ? PREVIEW_AGENTS.find((item) => item.id === selectedPin.id)
      : isReady && selectedPin?.kind === "org"
        ? PREVIEW_ORGS.find((item) => item.id === selectedPin.id)
        : undefined;

  const toggleKeysLayer = () => {
    setShowKeys((prev) => {
      const next = !prev;
      if (!next && selectedPin?.kind === "key") {
        setSelectedPin(null);
      }
      return next;
    });
  };

  const toggleAgentsLayer = () => {
    setShowAgents((prev) => {
      const next = !prev;
      if (!next && selectedPin?.kind === "agent") {
        setSelectedPin(null);
      }
      return next;
    });
  };

  const toggleOrgsLayer = () => {
    setShowOrgs((prev) => {
      const next = !prev;
      if (!next && selectedPin?.kind === "org") {
        setSelectedPin(null);
      }
      return next;
    });
  };

  const handleCreated = (created: CreatedApiKey) => {
    onKeyCreated(created);
    setShowKeys(true);
    setSelectedPin(null);
  };

  const displayName = userName ?? "Account";

  return (
    // Pointer-only shortcut on the decorative map canvas; controls remain keyboard accessible.
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: see above
    <div className="landing-stage profile-stage" data-palette={palette} onClick={handleStageClick}>
      <InkDefs />
      <canvas ref={canvasRef} className="profile-map-canvas" aria-hidden="true" tabIndex={-1} />
      <div className="landing-paper-overlay" aria-hidden="true" />

      {/* Palette-matched miniature soot sprites inhabiting the map */}
      <div className="profile-soots" aria-hidden="true">
        {MAP_SOOTS.map((soot) => (
          <img
            key={soot.id}
            className="profile-soot-sprite"
            src={sootSrc(palette, soot.variant)}
            srcSet={sootSrcSet(palette, soot.variant)}
            sizes={`${soot.size}px`}
            alt=""
            style={{
              left: `${soot.x * 100}%`,
              top: `${soot.y * 100}%`,
              width: `${soot.size}px`,
            }}
          />
        ))}
      </div>

      {isReady && (
        <svg
          className="profile-links-svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {positionedKeys.map(({ key, pos }) => (
            <line
              key={key.id}
              x1={HARBOR_ANCHOR.x * 100}
              y1={HARBOR_ANCHOR.y * 100}
              x2={pos.x * 100}
              y2={pos.y * 100}
              className="profile-link-line"
              data-selected={selectedKey?.id === key.id ? "true" : undefined}
            />
          ))}
          {showAgents &&
            PREVIEW_AGENTS.map((agent) => (
              <line
                key={agent.id}
                x1={HARBOR_ANCHOR.x * 100}
                y1={HARBOR_ANCHOR.y * 100}
                x2={agent.x * 100}
                y2={agent.y * 100}
                className="profile-link-line profile-link-line-preview"
              />
            ))}
          {showOrgs &&
            PREVIEW_ORGS.map((org) => (
              <line
                key={org.id}
                x1={HARBOR_ANCHOR.x * 100}
                y1={HARBOR_ANCHOR.y * 100}
                x2={org.x * 100}
                y2={org.y * 100}
                className="profile-link-line profile-link-line-preview"
              />
            ))}
        </svg>
      )}

      <main className="profile-map-content">
        <div className="profile-toolbar-wrap">
          <header className="profile-toolbar">
            <div className="profile-toolbar-left">
              <a href={APP_URL} className="profile-back-link" aria-label="Back to app.susu.dev">
                ← Back to app
              </a>
            </div>

            {isReady && (
              <fieldset
                className="profile-toolbar-layers profile-legend-inline"
                aria-label="Map layers"
              >
                <button
                  type="button"
                  className="profile-layer-btn"
                  aria-pressed={showKeys}
                  onClick={toggleKeysLayer}
                >
                  <span className="profile-layer-swatch profile-swatch-key" aria-hidden="true" />
                  <span>API Keys</span>
                  <span className="profile-layer-count">{keys.length}</span>
                </button>
                {showKeys && hasInactiveKeys && (
                  <button
                    type="button"
                    className="profile-layer-btn"
                    aria-pressed={showInactive}
                    onClick={() => setShowInactive((prev) => !prev)}
                  >
                    <span
                      className="profile-layer-swatch profile-swatch-inactive"
                      aria-hidden="true"
                    />
                    <span>Show inactive</span>
                  </button>
                )}
                <button
                  type="button"
                  className="profile-layer-btn"
                  aria-pressed={showAgents}
                  onClick={toggleAgentsLayer}
                >
                  <span className="profile-layer-swatch profile-swatch-agent" aria-hidden="true" />
                  <span>Agents</span>
                  <span className="profile-pin-badge">Soon</span>
                </button>
                <button
                  type="button"
                  className="profile-layer-btn"
                  aria-pressed={showOrgs}
                  onClick={toggleOrgsLayer}
                >
                  <span className="profile-layer-swatch profile-swatch-org" aria-hidden="true" />
                  <span>Organizations</span>
                  <span className="profile-pin-badge">Soon</span>
                </button>
              </fieldset>
            )}

            {isReady && (
              <div className="profile-toolbar-right">
                <button
                  type="button"
                  className="profile-account-btn"
                  aria-haspopup="menu"
                  aria-expanded={isAccountMenuOpen}
                  onClick={() => setIsAccountMenuOpen((prev) => !prev)}
                >
                  <span className="profile-identity-dot" aria-hidden="true" />
                  <span>{displayName}</span>
                  <span className="profile-account-caret" aria-hidden="true">
                    ▾
                  </span>
                </button>
                {isAccountMenuOpen && (
                  <div className="profile-account-menu" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="profile-account-menu-item"
                      onClick={() => {
                        setIsAccountMenuOpen(false);
                        onLogout();
                      }}
                    >
                      Log out
                    </button>
                  </div>
                )}
              </div>
            )}
          </header>
        </div>

        {/* Only show a quiet loading pill below the top bar if auth/data outlasts draw-in */}
        {status === "loading" && mapReady && (
          <p role="status" aria-live="polite" className="profile-pill profile-loading-pill">
            <span className="landing-dialog-pulse" aria-hidden="true" />
            <span>Loading your API keys…</span>
          </p>
        )}

        {status === "ready" && logoutError && (
          <p role="alert" className="profile-pill profile-loading-pill landing-dialog-alert">
            {logoutError}
          </p>
        )}

        {status === "signed_out" && (
          <div className="profile-overlay-wrap">
            <section
              className="landing-dialog-sheet profile-overlay-sheet"
              aria-labelledby="profile-signin-heading"
            >
              <div className="landing-dialog-topbar">
                <span className="landing-dialog-brand" aria-hidden="true">
                  <span className="landing-dialog-seal" />
                  susu.dev
                </span>
              </div>
              <div className="profile-inspector-header">
                <h1 id="profile-signin-heading" className="landing-dialog-title">
                  Sign in to susu.dev
                </h1>
                <p className="landing-dialog-desc">
                  Confirm on your device to view and manage your API keys.
                </p>
              </div>
              <div className="landing-dialog-body">
                <div className="ink-sheet-actions">
                  <button type="button" className="landing-dialog-submit" onClick={onOpenSignIn}>
                    Sign in
                  </button>
                  <div className="ink-sheet-links">
                    <button type="button" className="landing-dialog-link" onClick={onOpenRegister}>
                      Have an invitation? Create an account
                    </button>
                    <Link to="/" className="landing-dialog-link">
                      Back to susu.dev
                    </Link>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {status === "error" && (
          <div className="profile-overlay-wrap">
            <section
              className="landing-dialog-sheet profile-overlay-sheet"
              aria-labelledby="profile-error-heading"
            >
              <div className="landing-dialog-topbar">
                <span className="landing-dialog-brand" aria-hidden="true">
                  <span className="landing-dialog-seal" />
                  susu.dev
                </span>
              </div>
              <div className="profile-inspector-header">
                <h1 id="profile-error-heading" className="landing-dialog-title">
                  Couldn't load your profile
                </h1>
                <p className="landing-dialog-desc">
                  Something got in the way while loading your API keys.
                </p>
              </div>
              <div className="landing-dialog-body">
                <div className="landing-dialog-form">
                  <p role="alert" className="landing-dialog-alert">
                    {errorMessage}
                  </p>
                  <div className="ink-sheet-actions">
                    <button type="button" className="landing-dialog-submit" onClick={onRetry}>
                      Try again
                    </button>
                    <Link to="/" className="landing-dialog-link ink-sheet-home-link">
                      Back to susu.dev
                    </Link>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {isReady && (
          <>
            <section className="profile-pins profile-ui-reveal" aria-label="Profile map">
              <button
                type="button"
                className="profile-pin-harbor-hit"
                style={{
                  left: `${HARBOR_ANCHOR.x * 100}%`,
                  top: `${HARBOR_ANCHOR.y * 100}%`,
                }}
                data-selected={selectedPin?.kind === "harbor" ? "true" : undefined}
                aria-label={`${displayName} profile at Susu Harbor`}
                onClick={() => setSelectedPin({ kind: "harbor" })}
              />

              {positionedKeys.map(({ key, pos }) => {
                const isSelected = selectedKey?.id === key.id;
                return (
                  <button
                    key={key.id}
                    type="button"
                    className="profile-pin profile-pin-key"
                    style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}
                    data-status={key.status}
                    data-selected={isSelected ? "true" : undefined}
                    onClick={() => setSelectedPin({ kind: "key", id: key.id })}
                  >
                    <span className="profile-pin-head">
                      <span className="profile-pin-title-wrap">
                        <span
                          className="profile-pin-dot"
                          data-status={key.status}
                          aria-hidden="true"
                        />
                        <span className="profile-pin-name">{key.name}</span>
                      </span>
                    </span>
                    <span className="profile-pin-meta" style={{ display: "block" }}>
                      {key.status === "active"
                        ? `${key.scopes.length} ${key.scopes.length === 1 ? "scope" : "scopes"}`
                        : key.status === "revoked"
                          ? "Revoked"
                          : "Expired"}
                    </span>
                  </button>
                );
              })}

              {addKeyPinPos && (
                <button
                  ref={createTriggerRef}
                  type="button"
                  className="profile-pin profile-pin-create"
                  style={{ left: `${addKeyPinPos.x * 100}%`, top: `${addKeyPinPos.y * 100}%` }}
                  aria-haspopup="dialog"
                  onClick={() => setIsCreateOpen(true)}
                >
                  <span className="profile-pin-head">
                    <span className="landing-dialog-seal" aria-hidden="true" />
                    <span className="profile-pin-name">+ New API key</span>
                  </span>
                </button>
              )}

              {showAgents &&
                PREVIEW_AGENTS.map((agent) => (
                  <button
                    key={agent.id}
                    type="button"
                    className="profile-pin profile-pin-preview"
                    style={{ left: `${agent.x * 100}%`, top: `${agent.y * 100}%` }}
                    data-selected={
                      selectedPin?.kind === "agent" && selectedPin.id === agent.id
                        ? "true"
                        : undefined
                    }
                    onClick={() => setSelectedPin({ kind: "agent", id: agent.id })}
                  >
                    <span className="profile-pin-head">
                      <span className="profile-pin-name">{agent.name}</span>
                      <span className="profile-pin-badge">Soon</span>
                    </span>
                    <span className="profile-pin-meta" style={{ display: "block" }}>
                      Agent
                    </span>
                  </button>
                ))}

              {showOrgs &&
                PREVIEW_ORGS.map((org) => (
                  <button
                    key={org.id}
                    type="button"
                    className="profile-pin profile-pin-preview"
                    style={{ left: `${org.x * 100}%`, top: `${org.y * 100}%` }}
                    data-selected={
                      selectedPin?.kind === "org" && selectedPin.id === org.id ? "true" : undefined
                    }
                    onClick={() => setSelectedPin({ kind: "org", id: org.id })}
                  >
                    <span className="profile-pin-head">
                      <span className="profile-pin-name">{org.name}</span>
                      <span className="profile-pin-badge">Soon</span>
                    </span>
                    <span className="profile-pin-meta" style={{ display: "block" }}>
                      Organization
                    </span>
                  </button>
                ))}
            </section>

            {showKeys && visibleKeys.length === 0 && (
              <div className="profile-empty-cta-wrap profile-ui-reveal">
                {keys.length === 0 ? (
                  <button
                    ref={createTriggerRef}
                    type="button"
                    className="profile-empty-cta"
                    aria-haspopup="dialog"
                    onClick={() => setIsCreateOpen(true)}
                  >
                    <span className="landing-dialog-seal" aria-hidden="true" />
                    <span className="profile-empty-cta-copy">
                      <span className="profile-empty-cta-title">Create your first API key</span>
                      <span className="profile-empty-cta-sub">
                        No API keys on your map yet — click to issue one
                      </span>
                    </span>
                  </button>
                ) : (
                  <div className="profile-empty-cta-group">
                    <button
                      type="button"
                      className="profile-empty-cta"
                      onClick={() => setShowInactive(true)}
                    >
                      <span className="landing-dialog-seal" aria-hidden="true" />
                      <span className="profile-empty-cta-copy">
                        <span className="profile-empty-cta-title">Show inactive keys</span>
                        <span className="profile-empty-cta-sub">
                          All existing API keys are revoked or expired
                        </span>
                      </span>
                    </button>
                    <button
                      ref={createTriggerRef}
                      type="button"
                      className="profile-create-btn"
                      aria-haspopup="dialog"
                      onClick={() => setIsCreateOpen(true)}
                    >
                      <span className="landing-dialog-seal" aria-hidden="true" />
                      <span>+ New API key</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {(selectedPin?.kind === "harbor" || selectedPreview) && (
              <div className="profile-inspector-dock">
                <aside className="landing-dialog-sheet profile-inspector" aria-label="Map details">
                  <div className="landing-dialog-topbar">
                    <span className="landing-dialog-brand" aria-hidden="true">
                      <span className="landing-dialog-seal" />
                      susu.dev
                    </span>
                    <button
                      type="button"
                      className="landing-dialog-close"
                      aria-label="Close details"
                      onClick={() => setSelectedPin(null)}
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  </div>
                  <div className="profile-inspector-header">
                    <p className="profile-inspector-eyebrow">
                      {selectedPreview
                        ? `${selectedPreview.kind === "agent" ? "Agent" : "Organization"} · Coming soon`
                        : "Account · Susu Harbor"}
                    </p>
                    <h3 className="profile-inspector-title">
                      {selectedPreview ? selectedPreview.name : displayName}
                    </h3>
                  </div>
                  <div className="landing-dialog-body profile-inspector-body">
                    <p className="landing-dialog-desc" style={{ margin: 0 }}>
                      {selectedPreview
                        ? selectedPreview.description
                        : "Your account is signed in with a passkey. Toggle map layers in the top toolbar to view your API keys, and upcoming agent and organization views."}
                    </p>
                  </div>
                </aside>
              </div>
            )}
          </>
        )}
      </main>

      {signInDialog}

      {selectedKey && (
        <KeyDetailSheet
          apiKey={selectedKey}
          onClose={() => setSelectedPin(null)}
          onUpdated={onKeyUpdated}
          onUnauthenticated={onUnauthenticated}
        />
      )}

      <CreateKeyDialog
        open={isCreateOpen}
        palette={palette}
        triggerRef={createTriggerRef}
        onClose={() => setIsCreateOpen(false)}
        onCreated={handleCreated}
        onUnauthenticated={onUnauthenticated}
      />
    </div>
  );
}
