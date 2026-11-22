import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { LandingStage } from "@/components/landing/LandingStage";
import { parseRegisterHash } from "@/lib/register";

export function Home() {
  const location = useLocation();
  const navigate = useNavigate();
  const codeFromHash = parseRegisterHash(location.hash);
  const [registerCode, setRegisterCode] = useState<string | null>(codeFromHash);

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

  return (
    <LandingStage initialRegisterCode={registerCode} onRegisterCodeCleared={clearRegisterCode} />
  );
}
