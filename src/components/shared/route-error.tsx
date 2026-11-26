"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { ErrorState } from "@/components/ui/states";
import { isStaleBuildError, useStaleBuildReload } from "@/lib/stale-build";

/**
 * Error boundary body for a route segment. "Try again" refetches the server data (router.refresh)
 * and then re-renders the segment, so a transient failure recovers without a full reload.
 */
export function RouteError({ error, reset, title = "This page couldn't load" }: { error: Error & { digest?: string }; reset: () => void; title?: string }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  React.useEffect(() => { console.error(error); }, [error]);
  // A tab still on the previous build (after a deploy) reloads once by itself; otherwise "Try again" reloads fully for that case.
  useStaleBuildReload(error);
  const stale = isStaleBuildError(error);
  return (
    <div className="py-10">
      <ErrorState
        title={stale ? "A newer version is available" : title}
        description={process.env.NODE_ENV === "development" ? error.message : stale ? "The site was updated while this page was open. Reload to continue." : `Something went wrong while loading. Please try again.${error.digest ? ` (ref ${error.digest})` : ""}`}
        onRetry={() => (stale ? window.location.reload() : startTransition(() => { router.refresh(); reset(); }))}
      />
      {pending ? <p className="mt-2 text-center text-xs text-ink-3">Retrying…</p> : null}
    </div>
  );
}
