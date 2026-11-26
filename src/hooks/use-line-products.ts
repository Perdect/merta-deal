"use client";
import * as React from "react";
import type { ProductCard } from "@/types/app";

export type LineProducts = { items: ProductCard[]; total: number };
type State = { status: "idle" | "loading" | "ready" | "error"; data: LineProducts | null };

/** Answers kept for the page's life, so switching back to a line is instant. */
const kept = new Map<string, LineProducts>();

/**
 * A line's products from `/api/search/all` (CDN-cached), fetched the first time the line is shown.
 * `url` null = nothing to load (e.g. "All" on the home, or the list came with the page).
 */
export function useLineProducts(url: string | null): State & { retry: () => void } {
  const [state, setState] = React.useState<Record<string, State>>({});
  const [tries, setTries] = React.useState(0);
  React.useEffect(() => {
    if (!url || kept.has(url)) return;
    let gone = false;
    const ctrl = new AbortController();
    const t = setTimeout(() => setState((s) => ({ ...s, [url]: { status: "loading", data: null } })), 0);
    fetch(url, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { items?: ProductCard[]; total?: number }) => {
        const data = { items: d.items ?? [], total: d.total ?? (d.items ?? []).length };
        kept.set(url, data);
        if (!gone) setState((s) => ({ ...s, [url]: { status: "ready", data } }));
      })
      .catch(() => { if (!gone) setState((s) => ({ ...s, [url]: { status: "error", data: null } })); });
    return () => { gone = true; clearTimeout(t); ctrl.abort(); };
  }, [url, tries]);
  const retry = React.useCallback(() => setTries((n) => n + 1), []);
  if (!url) return { status: "idle", data: null, retry };
  const hit = kept.get(url);
  if (hit) return { status: "ready", data: hit, retry };
  return { ...(state[url] ?? { status: "loading", data: null }), retry };
}
