import { useCallback, useEffect, useRef, useState } from "react";
import { fetchSession, logout, type SessionInfo } from "@/lib/session";

export interface UseSessionOptions {
  /** Whether to fetch the active session automatically on mount. */
  loadOnMount?: boolean;
}

export interface UseSessionResult {
  session: SessionInfo | null;
  signingOut: boolean;
  signOutError: string | null;
  refresh: () => Promise<SessionInfo | null>;
  signOut: (errorMessage?: string) => Promise<boolean>;
  clearSession: () => void;
  clearSignOutError: () => void;
}

const DEFAULT_SIGN_OUT_ERROR = "Couldn't sign out. Please try again.";

/**
 * Route-level session state wrapping `fetchSession` and `logout` with unmount guards,
 * concurrent sign-out protection, and a consistent error surface.
 */
export function useSession({ loadOnMount = false }: UseSessionOptions = {}): UseSessionResult {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const signingOutRef = useRef(false);
  const refreshSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async (): Promise<SessionInfo | null> => {
    const seq = ++refreshSeqRef.current;
    const next = await fetchSession();
    if (!mountedRef.current || seq !== refreshSeqRef.current) return next;
    setSession(next);
    return next;
  }, []);

  useEffect(() => {
    if (!loadOnMount) return;
    void refresh();
  }, [loadOnMount, refresh]);

  const signOut = useCallback(async (errorMessage = DEFAULT_SIGN_OUT_ERROR): Promise<boolean> => {
    if (signingOutRef.current) return false;
    signingOutRef.current = true;
    setSigningOut(true);
    setSignOutError(null);

    const ok = await logout();
    signingOutRef.current = false;
    if (!mountedRef.current) return ok;

    setSigningOut(false);
    if (!ok) {
      setSignOutError(errorMessage);
      return false;
    }
    // Invalidate any in-flight refresh so a stale response cannot restore the ended session.
    refreshSeqRef.current += 1;
    setSession(null);
    return true;
  }, []);

  const clearSession = useCallback(() => {
    refreshSeqRef.current += 1;
    setSession(null);
    setSignOutError(null);
  }, []);

  const clearSignOutError = useCallback(() => {
    setSignOutError(null);
  }, []);

  return {
    session,
    signingOut,
    signOutError,
    refresh,
    signOut,
    clearSession,
    clearSignOutError,
  };
}
