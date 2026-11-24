"use client";
import * as React from "react";
import { usePathname } from "next/navigation";
import { replacedPath } from "./app-view";

/**
 * The sizes of one product on its product page. Every size (same name + brand) is its own product row with
 * its own page at `/p/<slug>`; the page of any one of them also carries what the other sizes' pages show, so
 * picking a size swaps those parts here instead of opening the other page (which replaced the whole screen
 * with the loading skeleton and started every part of the page again).
 *
 * The address bar follows the choice with `history.replaceState` (the App Router keeps `usePathname` in step
 * with it), so a refresh, a shared link and the size's own page all agree, and Back still leaves the product
 * in one step.
 */
export type PageSize = {
  id: string; slug: string;
  /** This size's own page title as `generateMetadata` writes it, without the site name the root layout adds. */
  title: string;
};

type Sizes = { selected: string; has: (id: string) => boolean; select: (id: string) => void };
const SizeContext = React.createContext<Sizes | null>(null);

/** The size being shown and how to change it; null on a page that has one size only. */
export function useProductSize() { return React.useContext(SizeContext); }

const decoded = (path: string) => { try { return decodeURIComponent(path); } catch { return path; } };

/**
 * A size picked on another size's page, noted as that page goes away. `router.refresh()` (a new guest session
 * on the first Add to Cart, a sign-in) reads the address, which by then is the picked size's, so the router
 * swaps this page for that size's own page: the same content, but as a new page, which it scrolls to the top.
 * The page that takes over puts the scroll position back before the screen is drawn.
 */
let handover: { id: string; y: number; at: number } | null = null;

export function ProductSizes({ initial, title, sizes, children }: {
  /** The product this page was rendered for. */
  initial: string;
  /** Its page title (see `PageSize.title`). */
  title: string;
  /** Every size whose content is on this page, the page's own product included. */
  sizes: PageSize[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [picked, setPicked] = React.useState<string | null>(null);
  // Until a size is picked the address decides: it is this page's own product, except when Back / Forward
  // returns to this page after a size was picked on it, where the address is that size's.
  const here = decoded(pathname);
  const fromPath = sizes.find((s) => decoded(`/p/${s.slug}`) === here)?.id;
  const selected = picked ?? fromPath ?? initial;

  // The tab title is the chosen size's own page title. Only the part this page wrote is replaced.
  const shown = React.useRef(title);
  React.useEffect(() => {
    const want = sizes.find((s) => s.id === selected)?.title ?? title;
    if (want === shown.current || !document.title.includes(shown.current)) return;
    document.title = document.title.replace(shown.current, () => want);
    shown.current = want;
  }, [selected, sizes, title]);

  const showing = React.useRef(selected);
  React.useLayoutEffect(() => { showing.current = selected; }, [selected]);
  React.useLayoutEffect(() => {
    const from = handover;
    handover = null;
    // Same size, same moment (one render pass): this page replaces the one that was showing it. The router's own
    // scroll runs later in this pass, so the position is put back right after it, still before anything is drawn.
    if (from && from.id === initial && performance.now() - from.at < 250) queueMicrotask(() => window.scrollTo({ top: from.y, behavior: "instant" }));
    return () => { if (showing.current !== initial) handover = { id: showing.current, y: window.scrollY, at: performance.now() }; };
  }, [initial]);

  const value = React.useMemo<Sizes>(() => ({
    selected,
    has: (id) => sizes.some((s) => s.id === id),
    select: (id) => {
      const next = sizes.find((s) => s.id === id);
      if (!next || id === selected) return;
      setPicked(id);
      const path = new URL(`/p/${next.slug}`, window.location.href).pathname;
      replacedPath(path);
      // `null` state, as the Next docs show: the router copies its own state into the entry and takes the new path.
      window.history.replaceState(null, "", `${path}${window.location.search}${window.location.hash}`);
    },
  }), [selected, sizes]);

  return <SizeContext.Provider value={value}>{children}</SizeContext.Provider>;
}

/**
 * One part of the product page that differs by size: the server renders it once per size (`by`, keyed by
 * product id) and this shows the chosen one. The parts are not keyed, so a part keeps its own state across
 * a size change (an opened "View More" stays open) unless the page gives it a `key`.
 */
export function ForSize({ by }: { by: Record<string, React.ReactNode> }) {
  const sizes = useProductSize();
  // The page lists its own product first: that is the one shown when there is nothing to choose from.
  const id = sizes && sizes.selected in by ? sizes.selected : Object.keys(by)[0];
  return <>{by[id]}</>;
}
