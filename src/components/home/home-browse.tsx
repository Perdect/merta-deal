"use client";
import { useLineProducts } from "@/hooks/use-line-products";
import { ProductGrid } from "@/components/shop/product-card";
import { ProductGridSkeleton } from "@/components/ui/states";
import * as React from "react";
import { LayoutGrid } from "lucide-react";
import type { CategoryTab } from "@/lib/data/catalog";
import { bandClass, bandItemClass, bandRailClass, bandSlotClass, BandName, BandPicture } from "@/components/shop/category-band";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";

/**
 * The home's category tabs and everything they switch.
 *
 * The tabs are a row of chips across the top of the home (the same chips as the Categories screen and a
 * line's own page, from `category-band.tsx`): a small picture beside the name for each of the shop's lines,
 * the chosen one tinted brand green with a green outline. "All" comes first and is the default, then the
 * lines in the catalogue's `sort_order` with the picture set in Admin → Categories — there is no slug list
 * in here, so adding or reordering a line is still an admin change.
 *
 * Under "All" the home leads with the banner and the Deal Zone (`lead`), then every row (a few products
 * each, with "See all"). Picking a line hides all of that and shows the line's whole range instead
 * (`lines`: every product, no "See all"); "All" brings the rows back. On a phone the chips scroll sideways.
 *
 * The lead and the sections are rendered on the server and handed in as nodes, so switching costs no
 * fetch and no re-render of the product grids: what is not chosen is `hidden`, still in the document, still
 * indexable, and instantly back when the customer taps All. A line with nothing listed yet says so
 * rather than showing an empty screen.
 */
export type BrowseItem = { key: string; node: React.ReactNode };

const ALL = "__all__";
/** Where the shopper was in a chosen line when they left the home (sessionStorage: this tab only). */
const SCROLL_KEY = "md-home-line-scroll";
const SCROLL_TTL_MS = 30 * 60_000;
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export function HomeBrowse({ tabs, items, lines, lead }: {
  tabs: CategoryTab[];
  items: BrowseItem[];
  /** The lines that sell something (key = slug): their products are fetched when that chip is chosen. */
  lines?: { key: string; title: string; count: number }[];
  /** Banner and offers: shown under "All" only. */
  lead?: React.ReactNode;
}) {
  const [active, setActive] = React.useState<string>(ALL);
  const railRef = React.useRef<HTMLDivElement>(null);
  // The chosen line lives in the address (`/?line=snacks`, owner 30 Nov 2026): Back from a product opened from
  // that line returns to the same line instead of "All". The page is static, so the address is read after
  // hydration (the server always draws "All").
  React.useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("line");
    if (!wanted || !tabs.some((t) => t.slug === wanted)) return;
    const tm = setTimeout(() => setActive(wanted), 0);
    return () => clearTimeout(tm);
  }, [tabs]);

  const options = React.useMemo(() => [{ slug: ALL, name: "All", image: null as string | null }, ...tabs.map((t) => ({ slug: t.slug, name: t.name, image: t.image }))], [tabs]);

  // A line the customer picked but that has no row of its own (nothing listed yet) still gets an answer.
  const shown = active === ALL ? items : lines ? [] : items.filter((i) => i.key === active);
  const fullLine = active === ALL ? undefined : lines?.find((l) => l.key === active);
  // The chosen line's products come from the CDN-cached feed the first time it is picked (not with the page).
  const line = useLineProducts(fullLine ? `/api/search/all?line=${encodeURIComponent(fullLine.key)}` : null);
  const activeTab = tabs.find((t) => t.slug === active);

  // Scroll position inside a chosen line. "All" is drawn by the server, so the browser restores that on
  // Back by itself; a line's grid arrives after hydration (from the cache when coming Back in the same tab),
  // so its position is saved when the home is left and put back once that line's grid is on screen.
  const activeRef = React.useRef(active);
  React.useEffect(() => { activeRef.current = active; }, [active]);
  // A layout-effect cleanup runs while the home is being removed, before the router scrolls the product
  // page to the top, so window.scrollY is still where the shopper was.
  useIsomorphicLayoutEffect(() => () => {
    try {
      if (activeRef.current === ALL) sessionStorage.removeItem(SCROLL_KEY);
      else sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ line: activeRef.current, y: window.scrollY, at: Date.now() }));
    } catch { /* storage blocked: Back still returns to the line, at the top */ }
  }, []);
  const restored = React.useRef(false);
  React.useEffect(() => {
    if (restored.current || active === ALL || line.status !== "ready") return;
    restored.current = true;
    let saved: { line?: string; y?: number; at?: number } | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY) ?? "null"); sessionStorage.removeItem(SCROLL_KEY); } catch { saved = null; }
    if (!saved || saved.line !== active || typeof saved.y !== "number" || !saved.at || Date.now() - saved.at > SCROLL_TTL_MS || saved.y < 40) return;
    const y = saved.y;
    requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior })));
  }, [active, line.status]);

  /** Choose a tab and keep its pill in view: on a phone the track scrolls, and the choice must not sit off-screen. */
  const select = (slug: string, focus = false) => {
    setActive(slug);
    restored.current = true; // a tap is a fresh choice: never jump to an old position
    try {
      const url = new URL(window.location.href);
      if (slug === ALL) url.searchParams.delete("line"); else url.searchParams.set("line", slug);
      // Replace, not push: a chip is a view of the same page, so Back still leaves the home (Next 16 merges its
      // own router state into a native replaceState and keeps useSearchParams in step).
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    } catch { /* the choice still shows; only Back loses it */ }
    const el = railRef.current?.querySelector<HTMLButtonElement>(`[data-slug="${CSS.escape(slug)}"]`);
    if (focus) el?.focus();
    el?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  };

  /** Left/Right/Home/End move between tabs the way a tablist is expected to, and the new tab takes focus. */
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const i = options.findIndex((o) => o.slug === active);
    const next = e.key === "ArrowRight" ? (i + 1) % options.length
      : e.key === "ArrowLeft" ? (i - 1 + options.length) % options.length
      : e.key === "Home" ? 0 : options.length - 1;
    select(options[next].slug, true);
  };

  return (
    <>
      {/* The row runs edge to edge on a phone (its own side padding lines the first chip up with the page). */}
      <section aria-labelledby="cats-title" className={cn(bandClass, "max-sm:-mt-1! max-sm:mb-2.5!")}>
        <h2 id="cats-title" className="sr-only">Shop by category</h2>
        <div ref={railRef} role="tablist" aria-label="Shop by category" onKeyDown={onKeyDown} className={bandRailClass}>
          {options.map((o) => {
            const selected = o.slug === active;
            return (
              <button key={o.slug} type="button" role="tab" data-slug={o.slug} aria-selected={selected} aria-controls="home-browse-panel" tabIndex={selected ? 0 : -1}
                onClick={() => { if (!selected) haptic("tick"); select(o.slug); }} className={cn(bandItemClass(selected), bandSlotClass)}>
                <BandPicture image={o.image} on={selected} icon={o.slug === ALL ? <LayoutGrid className="h-5 w-5" strokeWidth={1.8} aria-hidden /> : undefined} />
                <BandName>{o.name}</BandName>
              </button>
            );
          })}
        </div>
      </section>

      {lead ? <div hidden={active !== ALL} className={cn("space-y-5 sm:space-y-8", active !== ALL && "hidden")}>{lead}</div> : null}

      {/* Every section stays mounted; the ones outside the chosen line are hidden rather than dropped,
          so switching back is instant and a crawler still sees the whole home.
          The panel is a real block with its own gap between rows: as `display: contents` it took the page's
          `space-y` margin itself and passed none on, so each row's heading sat flush under the cards of the
          row above (0 px) and the last row touched the block after it. A heading now has more room above it
          than the 10 px below it, so it reads as the title of its own cards. */}
      <div id="home-browse-panel" role="tabpanel" aria-label={activeTab ? activeTab.name : "All categories"} className="space-y-6 sm:space-y-8">
        {items.map((i) => (
          <div key={i.key} hidden={!shown.includes(i)} className={cn(!shown.includes(i) && "hidden")}>
            {i.node}
          </div>
        ))}

        {fullLine ? (
          <section aria-labelledby="home-line-title">
            <h2 id="home-line-title" className="mb-2.5 px-4 font-display text-lg font-bold text-ink sm:px-0">{fullLine.title}</h2>
            {line.status === "ready" && line.data ? <ProductGrid products={line.data.items} priorityCount={4} className="px-4 sm:px-0" />
              : line.status === "error" ? (
                <div className="mx-4 rounded-lg border border-line bg-card p-5 text-center sm:mx-0">
                  <p className="text-sm text-ink-2">Couldn&rsquo;t load {fullLine.title} just now.</p>
                  <button type="button" onClick={line.retry} className="tap mt-2 inline-flex min-h-11 items-center rounded-full border border-line-2 px-5 text-sm font-semibold text-brand-700">Try again</button>
                </div>
              ) : <div className="px-4 sm:px-0"><ProductGridSkeleton count={Math.min(12, fullLine.count)} /></div>}
          </section>
        ) : null}

        {active !== ALL && shown.length === 0 && !fullLine ? (
          <section className="px-4 sm:px-0">
            <div className="rounded-lg border border-line bg-card p-6 text-center shadow-card">
              <p className="font-display text-base font-bold text-ink">{activeTab?.name ?? "This category"} is coming soon</p>
              <p className="mt-1 text-sm text-ink-2">We&rsquo;re still stocking this shelf. Everything else is ready to order now.</p>
              <button type="button" onClick={() => select(ALL)} className="tap mt-3 inline-flex min-h-11 items-center rounded-full bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                Show everything
              </button>
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}
