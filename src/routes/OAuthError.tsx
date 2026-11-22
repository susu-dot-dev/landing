import { Link, useSearchParams } from "react-router";
import { InkSheetPage } from "@/components/landing/InkStage";
import { GENERIC_OAUTH_ERROR, OAUTH_ERROR_MESSAGES } from "@/lib/passkeyMessages";

/**
 * Where authsu sends the browser, as /oauth/error?error=<code>, when a request fails before
 * its redirect URI is trusted (an unreachable or invalid client document, say). There is no
 * safe redirect to send the person back to the app, so this page is the end of the road.
 *
 * The code comes from the URL, so it is looked up in a fixed table and never rendered as is.
 */
export function OAuthError() {
  const [params] = useSearchParams();
  const code = params.get("error") ?? "";
  const message = Object.hasOwn(OAUTH_ERROR_MESSAGES, code)
    ? (OAUTH_ERROR_MESSAGES[code] as string)
    : GENERIC_OAUTH_ERROR;

  return (
    <InkSheetPage
      title="Sign-in couldn't be completed"
      description="Something got in the way before we could send you back."
      soot="blazer"
    >
      <div className="landing-dialog-form">
        <p role="alert" className="landing-dialog-alert">
          {message}
        </p>
        <Link to="/" className="landing-dialog-link ink-sheet-home-link">
          Back to susu.dev
        </Link>
      </div>
    </InkSheetPage>
  );
}
