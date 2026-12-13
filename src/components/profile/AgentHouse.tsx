import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  computeHouseLayout,
  type HouseController,
  type HouseLayout,
  type HouseOptions,
  type HouseRoomRect,
  InkHouse,
  SANDBOX_ROOMS_PER_FLOOR,
} from "@/canvas";
import { InkDefs } from "@/components/landing/InkStage";
import type { PaletteKey } from "@/components/landing/types";
import {
  type Agent,
  type CreatedAgent,
  combineAgentPermissions,
  matchesAgentQuery,
} from "@/lib/agents";
import type { Org } from "@/lib/orgs";
import { AgentInspector } from "./AgentInspector";
import { CreateAgentDialog } from "./CreateAgentDialog";
import { formatSandboxTimeLeft } from "./orgHelpers";
import { PictureAvatar } from "./PictureAvatar";
import "./house.css";

export type HouseFactory = (canvas: HTMLCanvasElement, options: HouseOptions) => HouseController;

const defaultCreateHouse: HouseFactory = (canvas, options) => new InkHouse(canvas, options);

export interface AgentHouseProps {
  userName: string | null;
  userPicture?: string | null;
  agents: readonly Agent[];
  sandboxes: readonly Org[];
  palette: PaletteKey;
  initialAgentId?: string | null;
  onCyclePalette: () => void;
  onBackToMap: () => void;
  onAgentCreated?: (created: CreatedAgent) => void;
  onAgentUpdated?: (updated: Agent) => void;
  onUnauthenticated: () => void;
  createHouse?: HouseFactory;
}

/**
 * Hand-inked architectural cutaway House view for managing a user's agents.
 *
 * Spatial structure mirrors real domain relationships:
 *   - Main studio (upper floor): active personal (unconfined) agents
 *   - Sandbox chambers (ground floor): one enclosed room per active sandbox
 *   - Attic (optional toggle): revoked agents
 */
export function AgentHouse({
  userName,
  userPicture = null,
  agents,
  sandboxes,
  palette,
  initialAgentId = null,
  onCyclePalette,
  onBackToMap,
  onAgentCreated,
  onAgentUpdated,
  onUnauthenticated,
  createHouse = defaultCreateHouse,
}: AgentHouseProps) {
  const initialAgent =
    initialAgentId !== null ? agents.find((agent) => agent.id === initialAgentId) : undefined;
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(initialAgentId);
  const [showRevoked, setShowRevoked] = useState(() => initialAgent?.status === "revoked");
  const [showSandboxes, setShowSandboxes] = useState(
    () => initialAgent?.status === "active" && initialAgent.sandboxId !== undefined,
  );
  const [pickedSandboxIds, setPickedSandboxIds] = useState<string[]>(() =>
    initialAgent?.status === "active" && initialAgent.sandboxId !== undefined
      ? [initialAgent.sandboxId]
      : [],
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createSandboxId, setCreateSandboxId] = useState<string>("");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const houseRef = useRef<HouseController | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const activeSandboxes = useMemo(
    () => sandboxes.filter((org) => org.status === "active"),
    [sandboxes],
  );
  const sandboxNameById = useMemo(
    () => new Map(sandboxes.map((org) => [org.id, org.name])),
    [sandboxes],
  );

  const personalAgents = useMemo(
    () => agents.filter((agent) => agent.status === "active" && agent.sandboxId === undefined),
    [agents],
  );
  const revokedAgents = useMemo(
    () => agents.filter((agent) => agent.status === "revoked"),
    [agents],
  );
  const agentsBySandbox = useMemo(() => {
    const map = new Map<string, Agent[]>();
    for (const agent of agents) {
      if (agent.status !== "active" || agent.sandboxId === undefined) continue;
      const list = map.get(agent.sandboxId) ?? [];
      list.push(agent);
      map.set(agent.sandboxId, list);
    }
    return map;
  }, [agents]);

  const visibleSandboxes = useMemo(() => {
    if (!showSandboxes || activeSandboxes.length === 0) return [];
    const byId = new Map(activeSandboxes.map((org) => [org.id, org]));
    const picked = pickedSandboxIds
      .map((id) => byId.get(id))
      .filter((org): org is Org => org !== undefined);
    if (picked.length > 0) return picked;
    // Default pick when opening Sandboxes: one floor (up to 2 rooms), preferring sandboxes with agents.
    const sorted = [...activeSandboxes].sort(
      (a, b) => (agentsBySandbox.get(b.id)?.length ?? 0) - (agentsBySandbox.get(a.id)?.length ?? 0),
    );
    return sorted.slice(0, SANDBOX_ROOMS_PER_FLOOR);
  }, [showSandboxes, activeSandboxes, pickedSandboxIds, agentsBySandbox]);

  const visibleSandboxIds = useMemo(
    () => new Set(visibleSandboxes.map((org) => org.id)),
    [visibleSandboxes],
  );

  const toggleSandboxChoice = (sandboxId: string) => {
    setPickedSandboxIds((current) => {
      const activeIds = current.length > 0 ? current : visibleSandboxes.map((org) => org.id);
      if (activeIds.includes(sandboxId)) {
        const remaining = activeIds.filter((id) => id !== sandboxId);
        return remaining.length > 0 ? remaining : activeIds;
      }
      return [...activeIds, sandboxId];
    });
  };
  const visibleSandboxMaxAgents = useMemo(
    () =>
      visibleSandboxes.reduce(
        (max, sandbox) => Math.max(max, (agentsBySandbox.get(sandbox.id) ?? []).length),
        0,
      ),
    [visibleSandboxes, agentsBySandbox],
  );

  const hasAttic = showRevoked && revokedAgents.length > 0;

  const [layout, setLayout] = useState<HouseLayout>(() =>
    computeHouseLayout(window.innerWidth, window.innerHeight, visibleSandboxes.length, hasAttic, {
      studioAgentCount: personalAgents.length,
      atticAgentCount: revokedAgents.length,
      sandboxMaxAgentCount: visibleSandboxMaxAgents,
    }),
  );

  // Mount & manage the hand-inked architectural canvas engine.
  const initialPaletteRef = useRef(palette);
  const initialStructureRef = useRef({
    sandboxCount: visibleSandboxes.length,
    showAttic: hasAttic,
    studioAgentCount: personalAgents.length,
    atticAgentCount: revokedAgents.length,
    sandboxMaxAgentCount: visibleSandboxMaxAgents,
  });

  useEffect(() => {
    const canvas = canvasRef.current as HTMLCanvasElement;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    const controller = createHouse(canvas, {
      palette: initialPaletteRef.current,
      reducedMotion: motionQuery.matches,
      ...initialStructureRef.current,
      viewportHeight: window.innerHeight,
    });
    houseRef.current = controller;
    setLayout(controller.getLayout());

    const handleResize = () => {
      setLayout(controller.resize(window.innerHeight));
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      controller.setReducedMotion(event.matches);
    };

    window.addEventListener("resize", handleResize);
    motionQuery.addEventListener("change", handleMotionChange);

    return () => {
      window.removeEventListener("resize", handleResize);
      motionQuery.removeEventListener("change", handleMotionChange);
      controller.dispose();
      houseRef.current = null;
    };
  }, [createHouse]);

  // Sync palette changes to the canvas engine.
  useEffect(() => {
    houseRef.current?.setPalette(palette);
  }, [palette]);

  // Sync structural changes (attic toggle, visible sandbox count, or room agent counts).
  useEffect(() => {
    const controller = houseRef.current as HouseController;
    setLayout(
      controller.setStructure(
        {
          sandboxCount: visibleSandboxes.length,
          showAttic: hasAttic,
          studioAgentCount: personalAgents.length,
          atticAgentCount: revokedAgents.length,
          sandboxMaxAgentCount: visibleSandboxMaxAgents,
        },
        window.innerHeight,
      ),
    );
  }, [
    visibleSandboxes.length,
    hasAttic,
    personalAgents.length,
    revokedAgents.length,
    visibleSandboxMaxAgents,
  ]);

  const trimmedSearch = searchQuery.trim();
  const isSearching = trimmedSearch !== "";
  const matchedIds = useMemo<ReadonlySet<string>>(() => {
    if (!isSearching) return new Set();
    const ids = new Set<string>();
    for (const agent of agents) {
      if (matchesAgentQuery(agent, trimmedSearch)) {
        ids.add(agent.id);
      }
    }
    return ids;
  }, [isSearching, trimmedSearch, agents]);

  // Auto-open the attic or reveal the matching sandbox chamber during search.
  useEffect(() => {
    if (!isSearching) return;
    const hasRevokedMatch = revokedAgents.some((agent) => matchedIds.has(agent.id));
    if (hasRevokedMatch) setShowRevoked(true);

    const matchedSandboxes = activeSandboxes
      .filter((sandbox) =>
        (agentsBySandbox.get(sandbox.id) ?? []).some((agent) => matchedIds.has(agent.id)),
      )
      .map((sandbox) => sandbox.id);
    if (matchedSandboxes.length > 0) {
      setShowSandboxes(true);
      setPickedSandboxIds(matchedSandboxes);
    }
  }, [isSearching, matchedIds, revokedAgents, activeSandboxes, agentsBySandbox]);

  // Escape zooms back out to the map when no inspector or dialog is open.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        selectedAgentId === null &&
        !createOpen &&
        document.querySelector("dialog[open]") === null
      ) {
        event.preventDefault();
        onBackToMap();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedAgentId, createOpen, onBackToMap]);

  const selectedAgent =
    selectedAgentId !== null ? agents.find((agent) => agent.id === selectedAgentId) : undefined;

  const openCreateFor = (sandboxId = "") => {
    setCreateSandboxId(sandboxId);
    setCreateOpen(true);
  };

  const handleStageClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    if (
      target.closest(
        "button, a, input, select, dialog, aside, header, form, .house-room-overlay, .house-footer-bar",
      )
    ) {
      return;
    }
    onCyclePalette();
  };

  const houseHeading = userName ? `${userName}'s House` : "Your House";

  const roomStyle = (rect: HouseRoomRect) => ({
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.w}px`,
    height: `${rect.h}px`,
  });

  const renderAgentSprite = (agent: Agent, index: number, compact = false) => {
    const isSelected = selectedAgentId === agent.id;
    const searchState = isSearching ? (matchedIds.has(agent.id) ? "match" : "dimmed") : undefined;
    const permCount = combineAgentPermissions(agent).length;
    const bobDelay = ((index * 0.53) % 2.6) * -1;

    return (
      <button
        key={agent.id}
        type="button"
        className="house-agent"
        data-compact={compact ? "true" : undefined}
        data-status={agent.status}
        data-selected={isSelected ? "true" : undefined}
        data-search={searchState}
        aria-label={`${agent.name}, ${agent.status === "revoked" ? "Revoked agent" : `${permCount} permissions`}`}
        onClick={() => setSelectedAgentId(agent.id)}
      >
        <span className="house-agent-glow" aria-hidden="true" />
        <span className="house-agent-shadow" aria-hidden="true" />
        <PictureAvatar
          picture={agent.picture}
          palette={palette}
          fallbackName={agent.name}
          size={compact ? "sm" : "md"}
          className="house-agent-sprite"
          imgClassName="house-agent-sprite"
          bobDelaySec={bobDelay}
        />
        <span className="house-agent-plate">
          <span className="house-agent-name-row">
            <span className="profile-pin-dot" data-status={agent.status} aria-hidden="true" />
            <span className="house-agent-name">{agent.name}</span>
          </span>
          <span className="house-agent-sub">
            {agent.status === "revoked"
              ? "Revoked"
              : `${permCount} ${permCount === 1 ? "permission" : "permissions"}`}
          </span>
        </span>
      </button>
    );
  };

  return (
    // Pointer-only shortcut on the bare sky background cycles palette, matching ProfileMap.
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: see above
    <div className="landing-stage house-stage" data-palette={palette} onClick={handleStageClick}>
      <InkDefs />
      <div className="landing-paper-overlay" aria-hidden="true" />

      {/* Top command bar anchored in the same position as ProfileMap */}
      <div className="profile-toolbar-wrap">
        <header className="profile-toolbar">
          <div className="profile-toolbar-row">
            <div className="profile-toolbar-left">
              <button type="button" className="profile-back-link" onClick={onBackToMap}>
                ← Back to map
              </button>
              <span className="profile-divider" aria-hidden="true" />
              <span className="profile-identity">
                {userPicture ? (
                  <PictureAvatar picture={userPicture} palette={palette} size="xs" />
                ) : (
                  <span className="profile-identity-dot" aria-hidden="true" />
                )}
                <span>{houseHeading}</span>
              </span>
            </div>

            <form
              className="profile-global-search"
              onSubmit={(event) => {
                event.preventDefault();
                const firstMatch = agents.find((agent) => matchedIds.has(agent.id));
                if (firstMatch) setSelectedAgentId(firstMatch.id);
              }}
            >
              <span
                className="profile-lantern-icon"
                data-active={isSearching ? "true" : undefined}
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                className="profile-lantern-input"
                aria-label="Search agents in house"
                placeholder="Search agents…"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
              {isSearching && (
                <span className="profile-lantern-status" aria-live="polite">
                  {matchedIds.size === 0 ? "No matches" : `${matchedIds.size} matching`}
                </span>
              )}
              {isSearching && (
                <button
                  type="button"
                  className="profile-lantern-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchQuery("");
                    searchInputRef.current?.focus();
                  }}
                >
                  ×
                </button>
              )}
            </form>

            <div className="profile-toolbar-right">
              <button
                type="button"
                className="profile-new-btn"
                aria-haspopup="dialog"
                onClick={() => openCreateFor("")}
              >
                <span className="profile-agent-brand-diamond" aria-hidden="true" />
                <span>+ New agent</span>
              </button>
            </div>
          </div>
        </header>
      </div>

      {/* Full-bleed hand-inked architectural scene & pixel-aligned room overlays */}
      <main
        className="house-scene"
        aria-label={houseHeading}
        style={{ height: `${layout.height}px` }}
      >
        <canvas ref={canvasRef} className="house-canvas" />

        <div className="house-rooms-layer">
          {/* Optional Attic loft for revoked agents */}
          {layout.attic && hasAttic && (
            <section
              className="house-room-overlay house-room-attic"
              style={roomStyle(layout.attic)}
              aria-label="Revoked agents"
            >
              <div className="house-room-header">
                <div className="house-room-heading">
                  <span className="house-room-eyebrow">Attic</span>
                  <h2 className="house-room-title">Revoked agents</h2>
                  <span className="house-room-meta">{revokedAgents.length}</span>
                </div>
              </div>
              <div className="house-room-floor">
                {revokedAgents.map((agent, index) => renderAgentSprite(agent, index, true))}
              </div>
            </section>
          )}

          {/* Main Studio: Personal (unconfined) agents */}
          <section
            className="house-room-overlay house-room-studio"
            style={roomStyle(layout.studio)}
            aria-label="Personal agents"
          >
            <div className="house-room-header">
              <div className="house-room-heading">
                <span className="house-room-eyebrow">Main studio</span>
                <h2 className="house-room-title">Personal agents</h2>
                <span className="house-room-meta">{personalAgents.length} active</span>
              </div>
              <button
                type="button"
                className="house-room-add-btn"
                onClick={() => openCreateFor("")}
              >
                + New agent
              </button>
            </div>

            <div className="house-room-floor">
              {personalAgents.length > 0 ? (
                personalAgents.map((agent, index) => renderAgentSprite(agent, index))
              ) : (
                <div className="house-room-empty">
                  <span>No personal agents yet.</span>
                  <button
                    type="button"
                    className="house-room-add-btn"
                    onClick={() => openCreateFor("")}
                  >
                    Create your first agent
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Enclosed Sandbox Chambers (stacking onto new floors, 2 per floor on desktop) */}
          {visibleSandboxes.map((sandbox, idx) => {
            const rect = layout.sandboxes[idx];
            if (!rect) return null;
            const roomAgents = agentsBySandbox.get(sandbox.id) ?? [];
            return (
              <section
                key={sandbox.id}
                className="house-room-overlay house-room-sandbox"
                style={roomStyle(rect)}
                aria-label={`${sandbox.name} sandbox room`}
              >
                <div className="house-room-header">
                  <div className="house-room-heading">
                    <span className="house-room-eyebrow">Sandbox</span>
                    <h3 className="house-room-title">{sandbox.name}</h3>
                    <span className="house-room-meta">{formatSandboxTimeLeft(sandbox)}</span>
                  </div>
                  <button
                    type="button"
                    className="house-room-add-btn"
                    aria-label={`New agent in ${sandbox.name}`}
                    onClick={() => openCreateFor(sandbox.id)}
                  >
                    + Add
                  </button>
                </div>

                <div className="house-room-floor">
                  {roomAgents.length > 0 ? (
                    roomAgents.map((agent, index) => renderAgentSprite(agent, index))
                  ) : (
                    <div className="house-room-empty">
                      <span>No agents in this sandbox.</span>
                    </div>
                  )}
                </div>
              </section>
            );
          })}

          {/* Quiet anchored footer bar below the stone foundation */}
          {(activeSandboxes.length > 0 || revokedAgents.length > 0) && (
            <div
              className="house-footer-bar"
              data-has-pager={activeSandboxes.length > 0 ? "true" : undefined}
              style={{
                left: `${layout.houseX}px`,
                top: `${layout.foundationY + layout.foundationH + 12}px`,
                width: `${layout.houseW}px`,
              }}
            >
              {activeSandboxes.length > 0 && (
                <div className="house-sandbox-controls">
                  <button
                    type="button"
                    className="house-revoked-toggle"
                    aria-pressed={showSandboxes}
                    onClick={() => setShowSandboxes((prev) => !prev)}
                  >
                    <span className="profile-layer-swatch profile-swatch-org" aria-hidden="true" />
                    <span>
                      {showSandboxes
                        ? `Hide sandboxes (${activeSandboxes.length})`
                        : `Show sandboxes (${activeSandboxes.length})`}
                    </span>
                  </button>

                  {showSandboxes && activeSandboxes.length > 1 && (
                    <nav className="house-sandbox-picker" aria-label="Choose sandboxes to view">
                      {activeSandboxes.map((sandbox) => {
                        const isPicked = visibleSandboxIds.has(sandbox.id);
                        const count = (agentsBySandbox.get(sandbox.id) ?? []).length;
                        return (
                          <button
                            key={sandbox.id}
                            type="button"
                            className="house-sandbox-chip"
                            aria-pressed={isPicked}
                            onClick={() => toggleSandboxChoice(sandbox.id)}
                          >
                            <span>{sandbox.name}</span>
                            {count > 0 && <span className="house-sandbox-chip-count">{count}</span>}
                          </button>
                        );
                      })}
                    </nav>
                  )}
                </div>
              )}

              {revokedAgents.length > 0 && (
                <button
                  type="button"
                  className="house-revoked-toggle"
                  aria-pressed={showRevoked}
                  onClick={() => setShowRevoked((prev) => !prev)}
                >
                  <span
                    className="profile-layer-swatch profile-swatch-inactive"
                    aria-hidden="true"
                  />
                  <span>
                    {showRevoked
                      ? `Hide revoked (${revokedAgents.length})`
                      : `Show revoked (${revokedAgents.length})`}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </main>

      {selectedAgent && (
        <AgentInspector
          agent={selectedAgent}
          sandboxName={
            selectedAgent.sandboxId ? sandboxNameById.get(selectedAgent.sandboxId) : undefined
          }
          palette={palette}
          onClose={() => setSelectedAgentId(null)}
          onAgentUpdated={(updated) => onAgentUpdated?.(updated)}
          onUnauthenticated={onUnauthenticated}
        />
      )}

      <CreateAgentDialog
        open={createOpen}
        palette={palette}
        sandboxes={sandboxes}
        initialSandboxId={createSandboxId}
        onClose={() => setCreateOpen(false)}
        onCreated={(created) => onAgentCreated?.(created)}
        onUnauthenticated={onUnauthenticated}
      />
    </div>
  );
}
