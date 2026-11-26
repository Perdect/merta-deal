"use client";
import * as React from "react";

/**
 * A tab left open across a deploy still runs the previous build: the next page it opens asks for program
 * files (chunks) or server actions that the new build no longer has, and the page fails with "Something
 * went wrong". Retrying in place cannot fix that; a full reload fetches the new build. This recognises
 * those errors only, and reloads at most once a minute (sessionStorage), so it can never loop.
 */
const STALE = /ChunkLoadError|Loading chunk [\w-]+ failed|Loading CSS chunk|Failed to fetch dynamically imported module|Importing a module script failed|Failed to find Server Action|was not found on the server|error loading dynamically imported module/i;
const KEY = "md-stale-reload";

export function isStaleBuildError(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null;
  return Boolean(e && (e.name === "ChunkLoadError" || STALE.test(String(e.message ?? ""))));
}

/** Reloads once when `error` says this tab runs an old build (at most once a minute, so it never loops). */
export function useStaleBuildReload(error: unknown): void {
  const stale = isStaleBuildError(error);
  React.useEffect(() => {
    if (!stale) return;
    let last = 0;
    try { last = Number(sessionStorage.getItem(KEY) ?? 0); } catch { /* private mode */ }
    if (Date.now() - last < 60_000) return;
    try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ }
    window.location.reload();
  }, [stale]);
}
