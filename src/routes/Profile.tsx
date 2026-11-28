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
import { fetchSession, fetchUserName, logout } from "@/lib/session";

// Guard against a server that never stops returning a pagination cursor.
const MAX_KEY_PAGES = 50;

/** Follows the `next` cursor so keys beyond the first page are never hidden from the user. */
async function listAllKeys(): Promise<
  { ok: true; keys: ApiKey[] } | { ok: false; code: KeyErrorCode }
> {
  const keys: ApiKey[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_KEY_PAGES; page++) {
    const result = await listKeys(cursor === undefined ? undefined : { cursor });
    if (!result.ok) return { ok: false, code: result.code };
    keys.push(...result.data.keys);
    cursor = result.data.next;
    if (cursor === undefined) break;
  }
  return { ok: true, keys };
}

export function Profile() {
  const [status, setStatus] = useState<ProfileMapStatus>("loading");
  const [authMode, setAuthMode] = useState<View>("login");
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [errorCode, setErrorCode] = useState<KeyErrorCode>("unknown");
  const [userName, setUserName] = useState<string | null>(null);
  const [keys, setKeys] = useState<ApiKey[]>([]);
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

    const [resolvedName, keysResult] = await Promise.all([
      fetchUserName(session.userId),
      listAllKeys(),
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

    setUserName(resolvedName);
    setKeys(keysResult.keys);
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
    setUserName(null);
    setKeys([]);
    setStatus("signed_out");
    setAuthMode("login");
    setAuthDialogOpen(false);
  }, []);

  return (
    <ProfileMap
      status={status}
      userName={userName}
      keys={keys}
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
