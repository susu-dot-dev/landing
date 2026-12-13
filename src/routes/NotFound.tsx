import { Link } from "react-router";
import { InkSheetPage } from "@/components/landing/InkStage";

export function NotFound() {
  return (
    <InkSheetPage
      title="Page not found"
      description="There is nothing at this address."
      soot="blazer"
    >
      <div className="landing-dialog-form">
        <Link to="/" className="landing-dialog-link ink-sheet-home-link">
          Back to susu.dev
        </Link>
      </div>
    </InkSheetPage>
  );
}
