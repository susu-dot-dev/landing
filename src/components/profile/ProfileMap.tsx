import {
  type FormEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import {
  type Agent,
  type CreatedAgent,
  DEFAULT_AGENT_SPRITE,
  matchesAgentQuery,
} from "@/lib/agents";
import { APP_URL } from "@/lib/app";
import type { ApiKey, CreatedApiKey } from "@/lib/keys";
import { type Org, type OrgMember, searchDirectory } from "@/lib/orgs";
import { CreateAgentDialog } from "./CreateAgentDialog";
import { CreateKeyDialog } from "./CreateKeyDialog";
import { KeyDetailSheet } from "./KeyDetailSheet";
import { OrgInspector, type OrgInspectorMode } from "./OrgInspector";
import {
  computeMillingMemberPositions,
  computeSandboxPositions,
  formatSandboxTimeLeft,
  memberDisplayName,
  memberShortLabel,
} from "./orgHelpers";
import { SandboxDialog, type SandboxDialogMode } from "./SandboxDialog";

export type MapFactory = (canvas: HTMLCanvasElement, options: MapOptions) => MapController;

const defaultCreateMap: MapFactory = (canvas, options) => new InkMap(canvas, options);

const RESIZE_SETTLE_MS = 350;
const DIRECTORY_SEARCH_DEBOUNCE_MS = 180;
const EMPTY_ID_SET: ReadonlySet<string> = new Set();
const HOUSE_LANDMARK_POS: MapPoint = { x: 0.495, y: 0.465 };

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

type SelectedPin =
  | { kind: "harbor" }
  | { kind: "key"; id: string }
  | { kind: "org" }
  | { kind: "member"; id: string }
  | { kind: "sandbox"; id: string }
  | { kind: "create-sandbox" }
  | null;

export type ProfileMapStatus = "loading" | "signed_out" | "error" | "ready";

export interface ProfileMapProps {
  status?: ProfileMapStatus;
  userId?: string | null;
  userOrgId?: string | null;
  userName: string | null;
  keys: ApiKey[];
  agents?: Agent[];
  orgs?: Org[];
  members?: OrgMember[];
  errorMessage?: string;
  onRetry?: () => void;
  onOpenSignIn?: () => void;
  onOpenRegister?: () => void;
  signInDialog?: ReactNode;
  onKeyCreated: (created: CreatedApiKey) => void;
  onKeyUpdated: (updated: ApiKey) => void;
  onAgentCreated?: (created: CreatedAgent) => void;
  onOrgUpdated?: (updated: Org) => void;
  onSandboxCreated?: (created: Org) => void;
  onSandboxDeleted?: (deleted: Org) => void;
  onMemberUpdated?: (updated: OrgMember) => void;
  onEnterHouse?: (agentId?: string | null) => void;
  onUnauthenticated: () => void;
  onLogout: () => void;
  logoutError?: string | null;
  palette?: PaletteKey;
  onCyclePalette?: () => void;
  initialPalette?: PaletteKey;
  createMap?: MapFactory;
}

export function ProfileMap({
  status = "ready",
  userId = null,
  userOrgId = null,
  userName,
  keys,
  agents = [],
  orgs = [],
  members = [],
  errorMessage,
  onRetry,
  onOpenSignIn,
  onOpenRegister,
  signInDialog,
  onKeyCreated,
  onKeyUpdated,
  onAgentCreated,
  onOrgUpdated,
  onSandboxCreated,
  onSandboxDeleted,
  onMemberUpdated,
  onEnterHouse,
  onUnauthenticated,
  onLogout,
  logoutError = null,
  palette: paletteProp,
  onCyclePalette,
  initialPalette,
  createMap = defaultCreateMap,
}: ProfileMapProps) {
  const [localPalette, setLocalPalette] = useState<PaletteKey>(() =>
    resolveInitialPalette(initialPalette),
  );
  const palette = paletteProp ?? localPalette;
  const [mapReady, setMapReady] = useState(false);
  const [showKeys, setShowKeys] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [showAgents, setShowAgents] = useState(false);
  const [showOrgs, setShowOrgs] = useState(false);
  const [showRevoked, setShowRevoked] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [directoryMatchIds, setDirectoryMatchIds] = useState<ReadonlySet<string> | null>(null);
  const [searchingDirectory, setSearchingDirectory] = useState(false);
  const [selectedPin, setSelectedPin] = useState<SelectedPin>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isCreateAgentOpen, setIsCreateAgentOpen] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isCreateMenuOpen, setIsCreateMenuOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<MapController | null>(null);
  const initialPaletteRef = useRef(palette);
  const createTriggerRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const preSearchLayersRef = useRef<{
    showKeys: boolean;
    showAgents: boolean;
    showOrgs: boolean;
    showInactive: boolean;
    showRevoked: boolean;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current as HTMLCanvasElement;
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const map = createMap(canvas, {
      palette: initialPaletteRef.current,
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
  }, [createMap]);

  useEffect(() => {
    mapRef.current?.setPalette(palette);
  }, [palette]);

  const cyclePalette = useCallback(() => {
    if (onCyclePalette) {
      onCyclePalette();
      return;
    }
    setLocalPalette((current) => {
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
  }, [onCyclePalette]);

  // Clicking the bare map background cycles to the next palette (matching LandingStage).
  const handleStageClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      const target = event.target as Element;
      if (!target.closest(".profile-toolbar-right")) {
        setIsAccountMenuOpen(false);
        setIsCreateMenuOpen(false);
      }
      if (target.closest("button, a, input, select, dialog, aside, header, form")) {
        return;
      }
      cyclePalette();
    },
    [cyclePalette],
  );

  const isReady = status === "ready";

  // When the session ends (logout, 401, reload), drop the create dialogs so a freshly issued
  // plaintext token never lingers in state/DOM behind the signed-out screen.
  useEffect(() => {
    if (!isReady) {
      setIsCreateOpen(false);
      setIsCreateAgentOpen(false);
    }
  }, [isReady]);

  const primaryOrg = useMemo(
    () =>
      orgs.find((org) => org.kind === "standard" && org.id === userOrgId) ??
      orgs.find((org) => org.kind === "standard") ??
      null,
    [orgs, userOrgId],
  );
  const sandboxes = useMemo(() => orgs.filter((org) => org.kind === "sandbox"), [orgs]);
  const activeMembers = useMemo(
    () => members.filter((member) => member.status === "active"),
    [members],
  );
  const activeAdmins = useMemo(
    () => activeMembers.filter((member) => member.admin),
    [activeMembers],
  );
  const hasRevokedMembers = useMemo(
    () => members.some((member) => member.status === "revoked"),
    [members],
  );
  const viewerCanAdminister = useMemo(
    () => userId !== null && activeAdmins.some((member) => member.id === userId),
    [activeAdmins, userId],
  );

  const activeAgents = useMemo(() => agents.filter((agent) => agent.status === "active"), [agents]);
  const sandboxNameById = useMemo(
    () => new Map(sandboxes.map((org) => [org.id, org.name])),
    [sandboxes],
  );

  // Global search: query authsu's directory endpoint whenever 2+ characters are entered.
  const trimmedSearch = searchQuery.trim();
  const isSearching = isReady && trimmedSearch !== "";
  useEffect(() => {
    if (!isReady || !primaryOrg || [...trimmedSearch].length < 2) {
      setDirectoryMatchIds(null);
      setSearchingDirectory(false);
      return;
    }

    let cancelled = false;
    setSearchingDirectory(true);
    const timer = window.setTimeout(() => {
      void searchDirectory(primaryOrg.id, trimmedSearch).then((result) => {
        if (cancelled) return;
        setSearchingDirectory(false);
        if (result.ok) {
          setDirectoryMatchIds(new Set(result.data.map((item) => item.id)));
        } else {
          setDirectoryMatchIds(null);
        }
      });
    }, DIRECTORY_SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isReady, primaryOrg, trimmedSearch]);

  // Match across all layers simultaneously: API keys, organization members, and sandboxes.
  const matchedKeyIds = useMemo<ReadonlySet<string>>(() => {
    if (!isSearching) return EMPTY_ID_SET;
    const needle = trimmedSearch.toLowerCase();
    const ids = new Set<string>();
    for (const key of keys) {
      if (
        key.name.toLowerCase().includes(needle) ||
        key.scopes.some((scope) => scope.toLowerCase().includes(needle))
      ) {
        ids.add(key.id);
      }
    }
    return ids;
  }, [isSearching, trimmedSearch, keys]);

  const matchedMemberIds = useMemo<ReadonlySet<string>>(() => {
    if (!isSearching) return EMPTY_ID_SET;
    const needle = trimmedSearch.toLowerCase();
    const ids = new Set<string>();
    if (directoryMatchIds) {
      for (const id of directoryMatchIds) {
        ids.add(id);
      }
    }
    for (const member of members) {
      if (memberDisplayName(member).toLowerCase().includes(needle)) {
        ids.add(member.id);
      }
    }
    return ids;
  }, [isSearching, trimmedSearch, directoryMatchIds, members]);

  const matchedAgentIds = useMemo<ReadonlySet<string>>(() => {
    if (!isSearching) return EMPTY_ID_SET;
    const ids = new Set<string>();
    for (const agent of agents) {
      if (matchesAgentQuery(agent, trimmedSearch)) {
        ids.add(agent.id);
      }
    }
    return ids;
  }, [isSearching, trimmedSearch, agents]);

  const matchedAgents = useMemo(
    () => agents.filter((agent) => matchedAgentIds.has(agent.id)),
    [agents, matchedAgentIds],
  );

  const matchedSandboxIds = useMemo<ReadonlySet<string>>(() => {
    if (!isSearching) return EMPTY_ID_SET;
    const needle = trimmedSearch.toLowerCase();
    const ids = new Set<string>();
    for (const sandbox of sandboxes) {
      if (sandbox.name.toLowerCase().includes(needle)) {
        ids.add(sandbox.id);
      }
    }
    return ids;
  }, [isSearching, trimmedSearch, sandboxes]);

  // Auto-activate the matching layer when global search finds results on another layer.
  useEffect(() => {
    if (!isSearching) return;
    const keyMatches = matchedKeyIds.size;
    const agentMatches = matchedAgentIds.size;
    const orgMatches = matchedMemberIds.size + matchedSandboxIds.size;

    if (keyMatches > 0 && orgMatches === 0 && agentMatches === 0) {
      setShowKeys(true);
      setShowOrgs(false);
      setShowAgents(false);
      const hasActiveKeyMatch = keys.some(
        (key) => key.status === "active" && matchedKeyIds.has(key.id),
      );
      if (!hasActiveKeyMatch) setShowInactive(true);
    } else if (agentMatches > 0 && keyMatches === 0 && orgMatches === 0) {
      setShowAgents(true);
      setShowKeys(false);
      setShowOrgs(false);
    } else if (orgMatches > 0 && keyMatches === 0 && agentMatches === 0) {
      setShowOrgs(true);
      setShowKeys(false);
      setShowAgents(false);
      const hasActiveOrgMatch =
        matchedSandboxIds.size > 0 ||
        activeMembers.some((member) => matchedMemberIds.has(member.id));
      if (!hasActiveOrgMatch) setShowRevoked(true);
    }
  }, [
    isSearching,
    matchedKeyIds,
    matchedAgentIds,
    matchedMemberIds,
    matchedSandboxIds,
    keys,
    activeMembers,
  ]);

  const totalMatchCount = isSearching
    ? matchedKeyIds.size + matchedAgentIds.size + matchedMemberIds.size + matchedSandboxIds.size
    : 0;

  const hasInactiveKeys = keys.some((key) => key.status !== "active");
  const visibleKeys = useMemo(
    () =>
      isReady && showKeys
        ? showInactive
          ? keys
          : keys.filter((key) => key.status === "active")
        : [],
    [isReady, showKeys, showInactive, keys],
  );

  const positionedKeys = useMemo(() => {
    const pinPositions = computeMapPinPositions(visibleKeys.length);
    return visibleKeys.map((key, index) => ({
      key,
      pos: pinPositions[index] as MapPoint,
    }));
  }, [visibleKeys]);

  const visibleMembers = useMemo(
    () => (isReady && showOrgs ? (showRevoked ? members : activeMembers) : []),
    [isReady, showOrgs, showRevoked, members, activeMembers],
  );
  const millingLayout = useMemo(
    () => computeMillingMemberPositions(visibleMembers, userId, matchedMemberIds),
    [visibleMembers, userId, matchedMemberIds],
  );
  const sandboxLayout = useMemo(
    () => computeSandboxPositions(isReady && showOrgs ? sandboxes : []),
    [isReady, showOrgs, sandboxes],
  );

  const selectedKey =
    isReady && selectedPin?.kind === "key"
      ? keys.find((key) => key.id === selectedPin.id)
      : undefined;

  const orgInspectorMode: OrgInspectorMode | null = useMemo(() => {
    if (!isReady || !selectedPin) return null;
    if (selectedPin.kind === "member") {
      const found = members.find((item) => item.id === selectedPin.id);
      return found ? { kind: "member", member: found } : null;
    }
    if (selectedPin.kind === "org" && primaryOrg) {
      return {
        kind: "org",
        org: primaryOrg,
        activeMembers: activeMembers.length,
        adminCount: activeAdmins.length,
        sandboxCount: sandboxes.length,
      };
    }
    return null;
  }, [
    isReady,
    selectedPin,
    members,
    primaryOrg,
    activeMembers.length,
    activeAdmins.length,
    sandboxes.length,
  ]);

  const sandboxDialogMode: SandboxDialogMode | null = useMemo(() => {
    if (!isReady || !selectedPin) return null;
    if (selectedPin.kind === "create-sandbox") return { kind: "create" };
    if (selectedPin.kind === "sandbox") {
      const found = sandboxes.find((item) => item.id === selectedPin.id);
      return found ? { kind: "detail", org: found } : null;
    }
    return null;
  }, [isReady, selectedPin, sandboxes]);

  const openHouse = useCallback(
    (agentId: string | null = null) => {
      setSelectedPin(null);
      onEnterHouse?.(agentId);
    },
    [onEnterHouse],
  );

  const handleSearchChange = (nextValue: string) => {
    const wasSearching = searchQuery.trim() !== "";
    const willSearch = nextValue.trim() !== "";
    if (!wasSearching && willSearch) {
      preSearchLayersRef.current = {
        showKeys,
        showAgents,
        showOrgs,
        showInactive,
        showRevoked,
      };
    } else if (wasSearching && !willSearch && preSearchLayersRef.current !== null) {
      const saved = preSearchLayersRef.current;
      preSearchLayersRef.current = null;
      setShowKeys(saved.showKeys);
      setShowAgents(saved.showAgents);
      setShowOrgs(saved.showOrgs);
      setShowInactive(saved.showInactive);
      setShowRevoked(saved.showRevoked);
    }
    setSearchQuery(nextValue);
  };

  const toggleKeysLayer = () => {
    preSearchLayersRef.current = null;
    setShowKeys((prev) => {
      const next = !prev;
      if (!next && selectedPin?.kind === "key") {
        setSelectedPin(null);
      }
      return next;
    });
  };

  const toggleAgentsLayer = () => {
    preSearchLayersRef.current = null;
    setShowAgents((prev) => !prev);
  };

  const toggleOrgsLayer = () => {
    preSearchLayersRef.current = null;
    setShowOrgs((prev) => {
      const next = !prev;
      if (
        !next &&
        (selectedPin?.kind === "member" ||
          selectedPin?.kind === "org" ||
          selectedPin?.kind === "sandbox" ||
          selectedPin?.kind === "create-sandbox")
      ) {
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

  const handleAgentCreated = (created: CreatedAgent) => {
    onAgentCreated?.(created);
    setShowAgents(true);
    setSelectedPin(null);
  };

  const selectPin = (pin: Exclude<SelectedPin, null>) => {
    preSearchLayersRef.current = null;
    setSelectedPin(pin);
  };

  const handleGlobalSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isSearching) return;
    if (showKeys) {
      const keyMatch = positionedKeys.find(({ key }) => matchedKeyIds.has(key.id));
      if (keyMatch) {
        selectPin({ kind: "key", id: keyMatch.key.id });
        return;
      }
    }
    if (showAgents && matchedAgents[0]) {
      openHouse(matchedAgents[0].id);
      return;
    }
    if (showOrgs) {
      const memberMatch = millingLayout.visible.find((item) =>
        matchedMemberIds.has(item.member.id),
      );
      if (memberMatch) {
        selectPin({ kind: "member", id: memberMatch.member.id });
        return;
      }
      const sandboxMatch = sandboxLayout.sandboxes.find(({ org }) => matchedSandboxIds.has(org.id));
      if (sandboxMatch) {
        selectPin({ kind: "sandbox", id: sandboxMatch.org.id });
        return;
      }
    }
    if (matchedAgents[0]) {
      openHouse(matchedAgents[0].id);
    }
  };

  const displayName = userName ?? "Account";
  const houseName = userName ? `${userName}'s House` : "Your House";
  const showDecorativeSoots = !isReady || !showOrgs || millingLayout.visible.length === 0;

  return (
    // Pointer-only shortcut on the decorative map canvas; controls remain keyboard accessible.
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: see above
    <div className="landing-stage profile-stage" data-palette={palette} onClick={handleStageClick}>
      <InkDefs />
      <canvas ref={canvasRef} className="profile-map-canvas" aria-hidden="true" tabIndex={-1} />
      <div className="landing-paper-overlay" aria-hidden="true" />

      {/* Palette-matched miniature soot sprites when not showing live organization members */}
      {showDecorativeSoots && (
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
      )}

      {isReady && (
        <svg
          className="profile-links-svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {positionedKeys.map(({ key, pos }) => {
            const isHighlight =
              selectedKey?.id === key.id || (isSearching && matchedKeyIds.has(key.id));
            return (
              <line
                key={key.id}
                x1={HARBOR_ANCHOR.x * 100}
                y1={HARBOR_ANCHOR.y * 100}
                x2={pos.x * 100}
                y2={pos.y * 100}
                className="profile-link-line"
                data-selected={isHighlight ? "true" : undefined}
              />
            );
          })}
          {showAgents && agents.length > 0 && (
            <line
              x1={HARBOR_ANCHOR.x * 100}
              y1={HARBOR_ANCHOR.y * 100}
              x2={HOUSE_LANDMARK_POS.x * 100}
              y2={HOUSE_LANDMARK_POS.y * 100}
              className="profile-link-line profile-link-line-agent"
              data-selected={isSearching && matchedAgents.length > 0 ? "true" : undefined}
            />
          )}
          {showOrgs &&
            millingLayout.visible.map((item) => {
              const isSelected =
                selectedPin?.kind === "member" && selectedPin.id === item.member.id;
              const isMatch = isSearching && matchedMemberIds.has(item.member.id);
              if (!isSelected && !isMatch) return null;
              return (
                <line
                  key={`member-sightline-${item.member.id}`}
                  x1={HARBOR_ANCHOR.x * 100}
                  y1={HARBOR_ANCHOR.y * 100}
                  x2={item.pos.x * 100}
                  y2={item.pos.y * 100}
                  className="profile-link-line"
                  data-selected="true"
                />
              );
            })}
          {showOrgs &&
            sandboxLayout.sandboxes.map(({ org, pos }) => {
              const isHighlight =
                (selectedPin?.kind === "sandbox" && selectedPin.id === org.id) ||
                (isSearching && matchedSandboxIds.has(org.id));
              return (
                <line
                  key={`sandbox-link-${org.id}`}
                  x1={HARBOR_ANCHOR.x * 100}
                  y1={HARBOR_ANCHOR.y * 100}
                  x2={pos.x * 100}
                  y2={pos.y * 100}
                  className="profile-link-line"
                  data-selected={isHighlight ? "true" : undefined}
                />
              );
            })}
        </svg>
      )}

      <main className="profile-map-content">
        <div className="profile-toolbar-wrap">
          <header className="profile-toolbar">
            <div className="profile-toolbar-row">
              <div className="profile-toolbar-left">
                <a href={APP_URL} className="profile-back-link" aria-label="Back to app.susu.dev">
                  ← Back to app
                </a>
              </div>

              {isReady && (
                <form className="profile-global-search" onSubmit={handleGlobalSearchSubmit}>
                  <span
                    className="profile-lantern-icon"
                    data-active={isSearching ? "true" : undefined}
                    aria-hidden="true"
                  />
                  <input
                    ref={searchInputRef}
                    type="search"
                    className="profile-lantern-input"
                    aria-label="Search API keys, members, agents, or sandboxes"
                    placeholder="Search keys, members, agents, or sandboxes…"
                    value={searchQuery}
                    onChange={(event) => handleSearchChange(event.target.value)}
                  />
                  {isSearching && (
                    <span className="profile-lantern-status" aria-live="polite">
                      {searchingDirectory
                        ? "Searching…"
                        : totalMatchCount === 0
                          ? "No matches"
                          : `${totalMatchCount} matching`}
                    </span>
                  )}
                  {isSearching && (
                    <button
                      type="button"
                      className="profile-lantern-clear"
                      aria-label="Clear search"
                      onClick={() => {
                        handleSearchChange("");
                        searchInputRef.current?.focus();
                      }}
                    >
                      ×
                    </button>
                  )}
                </form>
              )}

              {isReady && (
                <div className="profile-toolbar-right">
                  <div className="profile-action-menu-wrap">
                    <button
                      ref={createTriggerRef}
                      type="button"
                      className="profile-new-btn"
                      aria-haspopup="menu"
                      aria-expanded={isCreateMenuOpen}
                      onClick={() => {
                        setIsAccountMenuOpen(false);
                        setIsCreateMenuOpen((prev) => !prev);
                      }}
                    >
                      <span className="landing-dialog-seal" aria-hidden="true" />
                      <span>New</span>
                      <span className="profile-account-caret" aria-hidden="true">
                        ▾
                      </span>
                    </button>
                    {isCreateMenuOpen && (
                      <div className="profile-account-menu profile-new-menu" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          className="profile-account-menu-item"
                          onClick={() => {
                            setIsCreateMenuOpen(false);
                            setIsCreateOpen(true);
                          }}
                        >
                          + New API key
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="profile-account-menu-item"
                          onClick={() => {
                            setIsCreateMenuOpen(false);
                            setIsCreateAgentOpen(true);
                          }}
                        >
                          + New agent
                        </button>
                        {primaryOrg && (
                          <button
                            type="button"
                            role="menuitem"
                            className="profile-account-menu-item"
                            onClick={() => {
                              setIsCreateMenuOpen(false);
                              setShowOrgs(true);
                              selectPin({ kind: "create-sandbox" });
                            }}
                          >
                            + New sandbox
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <span className="profile-divider" aria-hidden="true" />

                  <button
                    type="button"
                    className="profile-account-btn"
                    aria-haspopup="menu"
                    aria-expanded={isAccountMenuOpen}
                    onClick={() => {
                      setIsCreateMenuOpen(false);
                      setIsAccountMenuOpen((prev) => !prev);
                    }}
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
                          openHouse();
                        }}
                      >
                        Your house (Agents)
                      </button>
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
            </div>

            {isSearching && matchedAgents.length > 0 && (
              <section className="profile-search-agents" aria-label="Matching agents">
                <span className="profile-search-agents-label">In your house</span>
                <div className="profile-search-agents-list">
                  {matchedAgents.slice(0, 5).map((agent) => {
                    const sandboxName = agent.sandboxId
                      ? sandboxNameById.get(agent.sandboxId)
                      : undefined;
                    return (
                      <button
                        key={agent.id}
                        type="button"
                        className="profile-search-agent-pill"
                        data-status={agent.status}
                        onClick={() => openHouse(agent.id)}
                      >
                        <span
                          className="profile-agent-soot-diamond"
                          data-status={agent.status}
                          aria-hidden="true"
                        />
                        <span>{agent.name}</span>
                        {agent.status === "revoked" ? (
                          <span className="profile-search-agent-meta">Revoked</span>
                        ) : sandboxName ? (
                          <span className="profile-search-agent-meta">{sandboxName}</span>
                        ) : null}
                        <span aria-hidden="true">→</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </header>
        </div>

        {/* Cartographic Map Legend for toggling layers */}
        {isReady && (
          <aside className="profile-legend-card profile-ui-reveal" aria-label="Map legend">
            <p className="profile-legend-heading">Map Legend</p>
            <fieldset className="profile-legend-list" aria-label="Map layers">
              <div className="profile-legend-item">
                <button
                  type="button"
                  className="profile-legend-toggle"
                  aria-pressed={showKeys}
                  onClick={toggleKeysLayer}
                >
                  <span className="profile-layer-swatch profile-swatch-key" aria-hidden="true" />
                  <span className="profile-legend-label">API Keys</span>
                  <span className="profile-layer-count">{keys.length}</span>
                </button>
                {showKeys && hasInactiveKeys && (
                  <button
                    type="button"
                    className="profile-legend-subtoggle"
                    aria-pressed={showInactive}
                    onClick={() => {
                      preSearchLayersRef.current = null;
                      setShowInactive((prev) => !prev);
                    }}
                  >
                    <span
                      className="profile-layer-swatch profile-swatch-inactive"
                      aria-hidden="true"
                    />
                    <span>Show inactive</span>
                  </button>
                )}
              </div>

              <div className="profile-legend-item">
                <button
                  type="button"
                  className="profile-legend-toggle"
                  aria-pressed={showOrgs}
                  onClick={toggleOrgsLayer}
                >
                  <span className="profile-layer-swatch profile-swatch-org" aria-hidden="true" />
                  <span className="profile-legend-label">Organization</span>
                  {primaryOrg && (
                    <span className="profile-layer-count">{activeMembers.length}</span>
                  )}
                </button>
                {showOrgs && primaryOrg && (
                  <button
                    type="button"
                    className="profile-legend-subtoggle"
                    aria-pressed={selectedPin?.kind === "org"}
                    aria-label={`${primaryOrg.name} organization settings`}
                    onClick={() =>
                      setSelectedPin((prev) => (prev?.kind === "org" ? null : { kind: "org" }))
                    }
                  >
                    <span className="landing-dialog-seal" aria-hidden="true" />
                    <span className="profile-legend-org-name">{primaryOrg.name}</span>
                    {millingLayout.hiddenCount > 0 && (
                      <span className="profile-layer-count">+{millingLayout.hiddenCount}</span>
                    )}
                  </button>
                )}
                {showOrgs && hasRevokedMembers && (
                  <button
                    type="button"
                    className="profile-legend-subtoggle"
                    aria-pressed={showRevoked}
                    onClick={() => {
                      preSearchLayersRef.current = null;
                      setShowRevoked((prev) => !prev);
                    }}
                  >
                    <span
                      className="profile-layer-swatch profile-swatch-inactive"
                      aria-hidden="true"
                    />
                    <span>Show revoked</span>
                  </button>
                )}
              </div>

              <div className="profile-legend-item">
                <button
                  type="button"
                  className="profile-legend-toggle"
                  aria-pressed={showAgents}
                  onClick={toggleAgentsLayer}
                >
                  <span className="profile-layer-swatch profile-swatch-agent" aria-hidden="true" />
                  <span className="profile-legend-label">Agents</span>
                  <span className="profile-layer-count">{activeAgents.length}</span>
                </button>
                {showAgents && (
                  <button
                    type="button"
                    className="profile-legend-subtoggle"
                    onClick={() => openHouse()}
                  >
                    <span className="profile-agent-brand-diamond" aria-hidden="true" />
                    <span>Enter house →</span>
                  </button>
                )}
              </div>
            </fieldset>
          </aside>
        )}

        {/* Only show a quiet loading pill below the top bar if auth/data outlasts draw-in */}
        {status === "loading" && mapReady && (
          <p role="status" aria-live="polite" className="profile-pill profile-loading-pill">
            <span className="landing-dialog-pulse" aria-hidden="true" />
            <span>Loading your profile…</span>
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
                  Confirm on your device to view and manage your API keys and organization.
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
                  Something got in the way while loading your account.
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
                const searchState = isSearching
                  ? matchedKeyIds.has(key.id)
                    ? "match"
                    : "dimmed"
                  : undefined;
                return (
                  <button
                    key={key.id}
                    type="button"
                    className="profile-pin profile-pin-key"
                    style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}
                    data-status={key.status}
                    data-selected={isSelected ? "true" : undefined}
                    data-search={searchState}
                    onClick={() => selectPin({ kind: "key", id: key.id })}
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

              {showAgents && agents.length > 0 && (
                <button
                  type="button"
                  className="profile-pin profile-pin-agent profile-pin-house"
                  style={{
                    left: `${HOUSE_LANDMARK_POS.x * 100}%`,
                    top: `${HOUSE_LANDMARK_POS.y * 100}%`,
                  }}
                  data-search={
                    isSearching ? (matchedAgents.length > 0 ? "match" : "dimmed") : undefined
                  }
                  aria-label={`${houseName}, ${activeAgents.length} active agents. Enter house`}
                  onClick={() => openHouse(matchedAgents[0]?.id ?? null)}
                >
                  <span className="profile-pin-agent-avatar" aria-hidden="true">
                    <img
                      className="profile-pin-agent-sprite"
                      src={sootSrc(
                        palette,
                        (matchedAgents[0] ?? activeAgents[0] ?? agents[0])?.profile.sprite ??
                          DEFAULT_AGENT_SPRITE,
                      )}
                      srcSet={sootSrcSet(
                        palette,
                        (matchedAgents[0] ?? activeAgents[0] ?? agents[0])?.profile.sprite ??
                          DEFAULT_AGENT_SPRITE,
                      )}
                      sizes="28px"
                      alt=""
                    />
                  </span>
                  <span className="profile-pin-agent-copy">
                    <span className="profile-pin-agent-head">
                      <span
                        className="profile-agent-soot-diamond"
                        data-status={activeAgents.length > 0 ? "active" : "revoked"}
                        aria-hidden="true"
                      />
                      <span className="profile-pin-agent-name">{houseName}</span>
                    </span>
                    <span className="profile-pin-agent-meta">
                      {isSearching && matchedAgents.length > 0
                        ? `${matchedAgents.length} matching · Enter →`
                        : `${activeAgents.length} active ${activeAgents.length === 1 ? "agent" : "agents"} · Enter →`}
                    </span>
                  </span>
                </button>
              )}

              {showOrgs &&
                millingLayout.visible.map((item) => {
                  const fullName = memberDisplayName(item.member);
                  const shortName = memberShortLabel(item.member);
                  const isSelected =
                    selectedPin?.kind === "member" && selectedPin.id === item.member.id;
                  const searchState = isSearching
                    ? matchedMemberIds.has(item.member.id)
                      ? "match"
                      : "dimmed"
                    : undefined;
                  const spriteSize = item.isCurrentUser || item.member.admin ? 50 : 44;

                  return (
                    <button
                      key={item.member.id}
                      type="button"
                      className="profile-org-soot"
                      style={{ left: `${item.pos.x * 100}%`, top: `${item.pos.y * 100}%` }}
                      data-admin={item.member.admin ? "true" : undefined}
                      data-current={item.isCurrentUser ? "true" : undefined}
                      data-status={item.member.status}
                      data-selected={isSelected ? "true" : undefined}
                      data-search={searchState}
                      aria-label={`${fullName}, ${item.member.status === "revoked" ? "Revoked" : item.member.admin ? "Admin" : "Member"}`}
                      onClick={() => selectPin({ kind: "member", id: item.member.id })}
                    >
                      <span className="profile-org-soot-beacon" aria-hidden="true" />
                      {item.member.admin && item.member.status === "active" && (
                        <span className="profile-org-soot-admin-ring" aria-hidden="true" />
                      )}
                      <span className="profile-org-soot-shadow" aria-hidden="true" />
                      <img
                        className="profile-org-soot-img"
                        src={sootSrc(palette, item.variant)}
                        srcSet={sootSrcSet(palette, item.variant)}
                        sizes={`${spriteSize}px`}
                        alt=""
                        style={{
                          width: `${spriteSize}px`,
                          animationDelay: `${item.bobDelaySec}s`,
                        }}
                      />
                      <span className="profile-org-soot-ribbon">
                        {item.member.admin && item.member.status === "active" && (
                          <span className="profile-org-soot-seal" aria-hidden="true" />
                        )}
                        <span className="profile-org-soot-label">{shortName}</span>
                        {item.isCurrentUser && <span className="profile-org-soot-you">You</span>}
                      </span>
                    </button>
                  );
                })}

              {showOrgs &&
                sandboxLayout.sandboxes.map(({ org, pos }) => {
                  const isSelected = selectedPin?.kind === "sandbox" && selectedPin.id === org.id;
                  const searchState = isSearching
                    ? matchedSandboxIds.has(org.id)
                      ? "match"
                      : "dimmed"
                    : undefined;
                  return (
                    <button
                      key={org.id}
                      type="button"
                      className="profile-pin profile-pin-sandbox"
                      style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}
                      data-status={org.status}
                      data-selected={isSelected ? "true" : undefined}
                      data-search={searchState}
                      onClick={() => selectPin({ kind: "sandbox", id: org.id })}
                    >
                      <span className="profile-pin-head">
                        <span className="profile-pin-title-wrap">
                          <span
                            className="profile-pin-dot"
                            data-status={org.status}
                            aria-hidden="true"
                          />
                          <span className="profile-pin-name">{org.name}</span>
                        </span>
                      </span>
                      <span className="profile-pin-meta" style={{ display: "block" }}>
                        Sandbox · {formatSandboxTimeLeft(org)}
                      </span>
                    </button>
                  );
                })}
            </section>

            {showOrgs && !primaryOrg && (
              <div className="profile-empty-cta-wrap profile-ui-reveal">
                <div className="profile-empty-cta">
                  <span className="landing-dialog-seal" aria-hidden="true" />
                  <span className="profile-empty-cta-copy">
                    <span className="profile-empty-cta-title">No organization yet</span>
                    <span className="profile-empty-cta-sub">
                      Organizations you belong to will appear on your map
                    </span>
                  </span>
                </div>
              </div>
            )}

            {showKeys && !showOrgs && !showAgents && visibleKeys.length === 0 && (
              <div className="profile-empty-cta-wrap profile-ui-reveal">
                {keys.length === 0 ? (
                  <button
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
                  </div>
                )}
              </div>
            )}

            {showAgents && !showKeys && !showOrgs && agents.length === 0 && (
              <div className="profile-empty-cta-wrap profile-ui-reveal">
                <button
                  type="button"
                  className="profile-empty-cta"
                  aria-haspopup="dialog"
                  onClick={() => setIsCreateAgentOpen(true)}
                >
                  <span className="profile-agent-brand-diamond" aria-hidden="true" />
                  <span className="profile-empty-cta-copy">
                    <span className="profile-empty-cta-title">Create your first agent</span>
                    <span className="profile-empty-cta-sub">
                      No agents in your house yet — click to create one
                    </span>
                  </span>
                </button>
              </div>
            )}

            {selectedPin?.kind === "harbor" && (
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
                    <p className="profile-inspector-eyebrow">Account · Susu Harbor</p>
                    <h2 className="profile-inspector-title">{displayName}</h2>
                  </div>
                  <div className="landing-dialog-body profile-inspector-body">
                    <p className="landing-dialog-desc" style={{ margin: 0 }}>
                      Your account is signed in with a passkey. Use the Map Legend to toggle layers,
                      or search from the top bar across API keys, organization members, agents, and
                      sandboxes.
                    </p>
                    <div className="profile-inspector-actions">
                      <button
                        type="button"
                        className="profile-action-btn profile-action-btn-primary"
                        onClick={() => openHouse()}
                      >
                        Enter your house →
                      </button>
                    </div>
                  </div>
                </aside>
              </div>
            )}

            {orgInspectorMode && primaryOrg && (
              <OrgInspector
                mode={orgInspectorMode}
                orgName={primaryOrg.name}
                currentUserId={userId}
                viewerCanAdminister={viewerCanAdminister}
                palette={palette}
                onClose={() => setSelectedPin(null)}
                onOrgUpdated={(updated) => onOrgUpdated?.(updated)}
                onMemberUpdated={(updated) => onMemberUpdated?.(updated)}
                onEnterHouse={() => openHouse()}
                onUnauthenticated={onUnauthenticated}
              />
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

      {sandboxDialogMode && (
        <SandboxDialog
          mode={sandboxDialogMode}
          palette={palette}
          onClose={() => setSelectedPin(null)}
          onCreated={(created) => onSandboxCreated?.(created)}
          onUpdated={(updated) => onOrgUpdated?.(updated)}
          onDeleted={(deleted) => onSandboxDeleted?.(deleted)}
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

      <CreateAgentDialog
        open={isCreateAgentOpen}
        palette={palette}
        sandboxes={sandboxes}
        triggerRef={createTriggerRef}
        onClose={() => setIsCreateAgentOpen(false)}
        onCreated={handleAgentCreated}
        onUnauthenticated={onUnauthenticated}
      />
    </div>
  );
}
