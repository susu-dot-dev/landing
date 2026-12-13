import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { PALETTE_STORAGE_KEY, resolveInitialPalette } from "@/components/landing/InkStage";
import { LoginDialog, type View } from "@/components/landing/LoginDialog";
import { PALETTE_KEYS, type PaletteKey } from "@/components/landing/types";
import { AgentHouse } from "@/components/profile/AgentHouse";
import { ProfileMap, type ProfileMapStatus } from "@/components/profile/ProfileMap";
import { type Agent, type CreatedAgent, listAllAgents } from "@/lib/agents";
import {
  type ApiKey,
  type CreatedApiKey,
  KEY_ERROR_MESSAGES,
  type KeyErrorCode,
  listKeys,
} from "@/lib/keys";
import { listMembers, listOrgs, type Org, type OrgMember } from "@/lib/orgs";
import type { UserProfile } from "@/lib/profile";
import { fetchSession, logout } from "@/lib/session";

// Guard against a server that never stops returning a pagination cursor.
const MAX_PAGES = 50;

/** Collects paginated items up to MAX_PAGES, returning the error code on failure. */
async function collectPages<T, E>(
  fetchPage: (
    cursor?: string,
  ) => Promise<{ ok: true; data: { items: T[]; next?: string } } | { ok: false; code: E }>,
): Promise<{ ok: true; items: T[] } | { ok: false; code: E }> {
  const items: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await fetchPage(cursor);
    if (!result.ok) return result;
    items.push(...result.data.items);
    cursor = result.data.next;
    if (cursor === undefined) break;
  }
  return { ok: true, items };
}

/** Follows the `next` cursor so keys beyond the first page are never hidden from the user. */
async function listAllKeys(): Promise<
  { ok: true; keys: ApiKey[] } | { ok: false; code: KeyErrorCode }
> {
  const result = await collectPages(async (cursor) => {
    const res = await listKeys(cursor === undefined ? undefined : { cursor });
    return res.ok ? { ok: true, data: { items: res.data.keys, next: res.data.next } } : res;
  });
  return result.ok ? { ok: true, keys: result.items } : result;
}

/** Loads visible organizations and sandboxes; returns empty on failure so keys still load. */
async function listAllOrgs(): Promise<Org[]> {
  const result = await collectPages(async (cursor) => {
    const res = await listOrgs(cursor === undefined ? undefined : { cursor });
    return res.ok ? { ok: true, data: { items: res.data.orgs, next: res.data.next } } : res;
  });
  return result.ok ? result.items : [];
}

/** Loads all agents owned by the user; returns empty on failure so keys still load. */
async function loadAgents(): Promise<Agent[]> {
  const result = await listAllAgents();
  return result.ok ? result.data : [];
}

/** Loads all members of the user's primary standard organization. */
async function listAllMembers(orgId: string): Promise<OrgMember[]> {
  const result = await collectPages(async (cursor) => {
    const res = await listMembers(orgId, cursor === undefined ? undefined : { cursor });
    return res.ok ? { ok: true, data: { items: res.data.members, next: res.data.next } } : res;
  });
  return result.ok ? result.items : [];
}

export function Profile() {
  const location = useLocation();
  const navigate = useNavigate();
  const view: "map" | "house" = location.pathname === "/agents" ? "house" : "map";
  const houseFocusAgentId =
    view === "house" ? new URLSearchParams(location.search).get("agent") : null;

  const [palette, setPalette] = useState<PaletteKey>(() => resolveInitialPalette());
  const [status, setStatus] = useState<ProfileMapStatus>("loading");
  const [authMode, setAuthMode] = useState<View>("login");
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [errorCode, setErrorCode] = useState<KeyErrorCode>("unknown");
  const [userId, setUserId] = useState<string | null>(null);
  const [userOrgId, setUserOrgId] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userPicture, setUserPicture] = useState<string | null>(null);
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const loggingOutRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadProfile = useCallback(async () => {
    setStatus("loading");
    setAuthDialogOpen(false);
    const session = await fetchSession();
    if (!mountedRef.current) return;

    if (!session) {
      setStatus("signed_out");
      setAuthMode("login");
      setAuthDialogOpen(true);
      return;
    }

    const [keysResult, loadedOrgs, loadedAgents] = await Promise.all([
      listAllKeys(),
      listAllOrgs(),
      loadAgents(),
    ]);
    if (!mountedRef.current) return;

    if (!keysResult.ok) {
      if (keysResult.code === "unauthenticated") {
        setStatus("signed_out");
        setAuthMode("login");
        setAuthDialogOpen(true);
        return;
      }
      setErrorCode(keysResult.code);
      setStatus("error");
      return;
    }

    const primaryOrg =
      loadedOrgs.find((org) => org.kind === "standard" && org.id === session.orgId) ??
      loadedOrgs.find((org) => org.kind === "standard");
    const loadedMembers = primaryOrg ? await listAllMembers(primaryOrg.id) : [];
    if (!mountedRef.current) return;

    setUserId(session.userId);
    setUserOrgId(session.orgId || null);
    setUserName(session.name);
    setUserEmail(session.email);
    setUserPicture(session.picture);
    setKeys(keysResult.keys);
    setAgents(loadedAgents);
    setOrgs(loadedOrgs);
    setMembers(loadedMembers);
    setStatus("ready");
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleKeyCreated = useCallback((created: CreatedApiKey) => {
    const { token: _token, ...apiKey } = created;
    setKeys((current) => [apiKey, ...current]);
  }, []);

  const handleKeyUpdated = useCallback((updated: ApiKey) => {
    setKeys((current) => current.map((key) => (key.id === updated.id ? updated : key)));
  }, []);

  const handleAgentCreated = useCallback((created: CreatedAgent) => {
    setAgents((current) => [created.agent, ...current]);
  }, []);

  const handleAgentUpdated = useCallback((updated: Agent) => {
    setAgents((current) => current.map((agent) => (agent.id === updated.id ? updated : agent)));
  }, []);

  const handleOrgUpdated = useCallback((updated: Org) => {
    setOrgs((current) => current.map((org) => (org.id === updated.id ? updated : org)));
  }, []);

  const handleSandboxCreated = useCallback((created: Org) => {
    setOrgs((current) => [created, ...current]);
  }, []);

  const handleSandboxDeleted = useCallback((deleted: Org) => {
    setOrgs((current) => current.filter((org) => org.id !== deleted.id));
  }, []);

  const handleMemberUpdated = useCallback((updated: OrgMember) => {
    setMembers((current) => current.map((member) => (member.id === updated.id ? updated : member)));
  }, []);

  const handleProfileUpdated = useCallback((updated: UserProfile) => {
    setUserName(updated.name ?? null);
    setUserEmail(updated.email ?? null);
    setUserPicture(updated.picture ?? null);
    setMembers((current) =>
      current.map((member) => {
        if (member.id !== updated.id) return member;
        const next: OrgMember = { ...member };
        if (updated.name !== undefined) next.name = updated.name;
        else delete next.name;
        if (updated.picture !== undefined) next.picture = updated.picture;
        else delete next.picture;
        return next;
      }),
    );
  }, []);

  const handleUnauthenticated = useCallback(() => {
    setStatus("signed_out");
    setAuthMode("login");
    setAuthDialogOpen(true);
  }, []);

  const handleLogout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    setLogoutError(null);
    const ok = await logout();
    loggingOutRef.current = false;
    if (!mountedRef.current) return;
    if (!ok) {
      setLogoutError("Couldn't sign out. Please try again.");
      return;
    }
    setUserId(null);
    setUserOrgId(null);
    setUserName(null);
    setUserEmail(null);
    setUserPicture(null);
    setKeys([]);
    setAgents([]);
    setOrgs([]);
    setMembers([]);
    setStatus("signed_out");
    setAuthMode("login");
    setAuthDialogOpen(false);
  }, []);

  const cyclePalette = useCallback(() => {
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

  const handleEnterHouse = useCallback(
    (agentId: string | null = null) => {
      void navigate(agentId ? `/agents?agent=${encodeURIComponent(agentId)}` : "/agents");
    },
    [navigate],
  );

  const sandboxes = useMemo(() => orgs.filter((org) => org.kind === "sandbox"), [orgs]);

  if (status === "ready" && view === "house") {
    return (
      <AgentHouse
        userName={userName}
        userPicture={userPicture}
        agents={agents}
        sandboxes={sandboxes}
        palette={palette}
        initialAgentId={houseFocusAgentId}
        onCyclePalette={cyclePalette}
        onBackToMap={() => {
          void navigate("/profile");
        }}
        onAgentCreated={handleAgentCreated}
        onAgentUpdated={handleAgentUpdated}
        onUnauthenticated={handleUnauthenticated}
      />
    );
  }

  return (
    <ProfileMap
      status={status}
      palette={palette}
      onCyclePalette={cyclePalette}
      onEnterHouse={handleEnterHouse}
      userId={userId}
      userOrgId={userOrgId}
      userName={userName}
      userEmail={userEmail}
      userPicture={userPicture}
      keys={keys}
      agents={agents}
      orgs={orgs}
      members={members}
      errorMessage={KEY_ERROR_MESSAGES[errorCode]}
      onRetry={() => void loadProfile()}
      onOpenSignIn={() => {
        setAuthMode("login");
        setAuthDialogOpen(true);
      }}
      onOpenRegister={() => {
        setAuthMode("register");
        setAuthDialogOpen(true);
      }}
      onKeyCreated={handleKeyCreated}
      onKeyUpdated={handleKeyUpdated}
      onAgentCreated={handleAgentCreated}
      onProfileUpdated={handleProfileUpdated}
      onOrgUpdated={handleOrgUpdated}
      onSandboxCreated={handleSandboxCreated}
      onSandboxDeleted={handleSandboxDeleted}
      onMemberUpdated={handleMemberUpdated}
      onUnauthenticated={handleUnauthenticated}
      onLogout={() => void handleLogout()}
      logoutError={logoutError}
      signInDialog={
        <LoginDialog
          open={status === "signed_out" && authDialogOpen}
          mode={authMode}
          onClose={() => setAuthDialogOpen(false)}
          onSignedIn={() => void loadProfile()}
        />
      }
    />
  );
}
