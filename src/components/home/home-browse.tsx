"use client";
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

export function HomeBrowse({ tabs, items, lines, lead }: {
  tabs: CategoryTab[];
  items: BrowseItem[];
  /** One block per line (key = the line's slug) with everything it sells: shown when that chip is chosen. */
  lines?: BrowseItem[];
  /** Banner and offers: shown under "All" only. */
  lead?: React.ReactNode;
}) {
  const [active, setActive] = React.useState<string>(ALL);
  const railRef = React.useRef<HTMLDivElement>(null);

  const options = React.useMemo(() => [{ slug: ALL, name: "All", image: null as string | null }, ...tabs.map((t) => ({ slug: t.slug, name: t.name, image: t.image }))], [tabs]);

  // A line the customer picked but that has no row of its own (nothing listed yet) still gets an answer.
  const shown = active === ALL ? items : lines ? [] : items.filter((i) => i.key === active);
  const fullLine = active === ALL ? undefined : lines?.find((l) => l.key === active);
  const activeTab = tabs.find((t) => t.slug === active);

  /** Choose a tab and keep its pill in view: on a phone the track scrolls, and the choice must not sit off-screen. */
  const select = (slug: string, focus = false) => {
    setActive(slug);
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

        {lines?.map((l) => (
          <div key={`line-${l.key}`} hidden={l !== fullLine} className={cn(l !== fullLine && "hidden")}>
            {l.node}
          </div>
        ))}

        {active !== ALL && shown.length === 0 && !fullLine ? (
          <section className="px-4 sm:px-0">
            <div className="rounded-lg border border-line bg-card p-6 text-center shadow-card">
              <p className="font-display text-base font-bold text-ink">{activeTab?.name ?? "This category"} is coming soon</p>
              <p className="mt-1 text-sm text-ink-2">We&rsquo;re still stocking this shelf. Everything else is ready to order now.</p>
              <button type="button" onClick={() => setActive(ALL)} className="tap mt-3 inline-flex min-h-11 items-center rounded-full bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                Show everything
              </button>
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}
