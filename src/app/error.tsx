"use client";
import { ErrorState } from "@/components/ui/states";
import { Logo } from "@/components/ui/misc";
import { isStaleBuildError, useStaleBuildReload } from "@/lib/stale-build";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // A tab still running the previous build (after a deploy) reloads once by itself instead of showing this.
  useStaleBuildReload(error);
  const stale = isStaleBuildError(error);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-6">
      <Logo size="lg" />
      <ErrorState title={stale ? "A newer version is available" : "Something went wrong"} description={process.env.NODE_ENV === "development" ? error.message : stale ? "The site was updated while this page was open. Reload to continue." : "Please try again in a moment."} onRetry={stale ? () => window.location.reload() : reset} />
    </div>
  );
}
