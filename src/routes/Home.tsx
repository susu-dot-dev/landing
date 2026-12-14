import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { LandingStage } from "@/components/landing/LandingStage";
import { useSession } from "@/hooks/useSession";
import { APP_LOGIN_URL } from "@/lib/app";
import { parseRegisterHash } from "@/lib/register";

export function Home() {
  const location = useLocation();
  const navigate = useNavigate();
  const codeFromHash = parseRegisterHash(location.hash);
  const [registerCode, setRegisterCode] = useState<string | null>(codeFromHash);
  const { session, signingOut, signOutError, signOut } = useSession({ loadOnMount: true });

  // Capture the invitation code from `#register=...` and immediately scrub the fragment from
  // the address bar so the secret does not linger in browser history or on screen.
  useEffect(() => {
    if (codeFromHash === null) return;
    setRegisterCode(codeFromHash);
    void navigate(
      { pathname: location.pathname, search: location.search, hash: "" },
      { replace: true },
    );
  }, [codeFromHash, location.pathname, location.search, navigate]);

  const clearRegisterCode = useCallback(() => {
    setRegisterCode(null);
  }, []);

  const handleOpenProfile = useCallback(() => {
    void navigate("/profile");
  }, [navigate]);

  return (
    <LandingStage
      initialRegisterCode={registerCode}
      onRegisterCodeCleared={clearRegisterCode}
      signedIn={
        session
          ? {
              account: { name: session.name, email: session.email },
              studioHref: APP_LOGIN_URL,
              loggingOut: signingOut,
              logoutError: signOutError,
              onLogout: () => void signOut(),
              onOpenProfile: handleOpenProfile,
            }
          : null
      }
    />
  );
}
