import { useCallback, useEffect, useRef, useState } from "react";
import { LoginDialog, type View } from "@/components/landing/LoginDialog";
import { ProfileMap, type ProfileMapStatus } from "@/components/profile/ProfileMap";
import {
  type ApiKey,
  type CreatedApiKey,
  KEY_ERROR_MESSAGES,
  type KeyErrorCode,
  listKeys,
} from "@/lib/keys";
import { listMembers, listOrgs, type Org, type OrgMember } from "@/lib/orgs";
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

/** Loads all members of the user's primary standard organization. */
async function listAllMembers(orgId: string): Promise<OrgMember[]> {
  const result = await collectPages(async (cursor) => {
    const res = await listMembers(orgId, cursor === undefined ? undefined : { cursor });
    return res.ok ? { ok: true, data: { items: res.data.members, next: res.data.next } } : res;
  });
  return result.ok ? result.items : [];
}

export function Profile() {
  const [status, setStatus] = useState<ProfileMapStatus>("loading");
  const [authMode, setAuthMode] = useState<View>("login");
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [errorCode, setErrorCode] = useState<KeyErrorCode>("unknown");
  const [userId, setUserId] = useState<string | null>(null);
  const [userOrgId, setUserOrgId] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [keys, setKeys] = useState<ApiKey[]>([]);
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

    const [keysResult, loadedOrgs] = await Promise.all([listAllKeys(), listAllOrgs()]);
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
    setKeys(keysResult.keys);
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
    setKeys([]);
    setOrgs([]);
    setMembers([]);
    setStatus("signed_out");
    setAuthMode("login");
    setAuthDialogOpen(false);
  }, []);

  return (
    <ProfileMap
      status={status}
      userId={userId}
      userOrgId={userOrgId}
      userName={userName}
      keys={keys}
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
