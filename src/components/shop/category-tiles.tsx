import Link from "next/link";
import Image from "next/image";
import { ChevronRight, Package } from "lucide-react";
import type { CategoryTab } from "@/lib/data/catalog";

/**
 * The Categories screen as it opens. With shelves in the catalogue: each line's name as a heading and its
 * shelves as small picture tiles under it, four to a row on a phone (`ShelfSections`). Without any shelf:
 * every line of the shop as one large tile. Nothing here is a list in code: the lines, their order, picture
 * and tint are the catalogue's own (`categories.sort_order` / `image_url` / `color`), the shelves and their
 * photos come with them, and the count is the products listed for sale now.
 * A line tile opens that line's products on the same screen (`?tab=`), so Back returns to the tiles.
 */
export function CategoryTiles({ tabs }: { tabs: CategoryTab[] }) {
  if (!tabs.length) return <p className="py-10 text-center text-sm text-ink-3">No categories to show right now.</p>;
  // A catalogue with shelves reads as headings with their shelves under them; one without is the line tiles.
  if (tabs.some((t) => t.tiles.length > 0)) return <ShelfSections tabs={tabs} />;
  return (
    <div className="pt-3 lg:pt-1">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {tabs.map((t, i) => (
          <li key={t.slug} className="min-w-0">
            <Link href={`/categories?tab=${encodeURIComponent(t.slug)}`} aria-label={t.count > 0 ? `${t.name}, ${t.count} product${t.count === 1 ? "" : "s"}` : `${t.name}, coming soon`}
              className="tap group flex h-full flex-col overflow-hidden rounded-2xl border border-line px-3 pt-3 transition-[border-color,box-shadow] duration-200 hover:border-brand-300 hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 motion-reduce:transition-none"
              style={{ backgroundColor: t.color ?? "#EEF6F0" }}>
              <span className="flex items-start justify-between gap-1">
                <span className="min-w-0 font-display text-[15px] font-bold leading-tight text-ink sm:text-base">{t.name}</span>
                <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" strokeWidth={2.25} aria-hidden />
              </span>
              <span className="mt-1 text-xs font-semibold text-ink-2">{t.count > 0 ? `${t.count} product${t.count === 1 ? "" : "s"}` : "Coming soon"}</span>
              {/* The line's own picture (a cut-out) standing on the tile's bottom edge; a plain mark when it has none. */}
              <span className="relative mt-auto block aspect-[4/3] w-full">
                {t.image
                  ? <Image src={t.image} alt="" fill priority={i < 4} sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 260px" className="object-contain object-bottom pt-2 transition-transform duration-200 group-hover:scale-[1.04] motion-reduce:transition-none" />
                  : <span className="absolute inset-0 flex items-center justify-center text-ink-3"><Package className="h-10 w-10" strokeWidth={1.5} aria-hidden /></span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Heading per line, its shelves under it. A shelf's picture is one or two of its own products' photos on the
 * line's tint. A shelf with nothing on sale has no tile (owner, 24 Dec 2026: no "Coming soon" tiles): the
 * catalogue read leaves it out, and one that slips through is skipped here too.
 */
function ShelfSections({ tabs }: { tabs: CategoryTab[] }) {
  return (
    <div className="pt-2 lg:pt-0">
      {tabs.map((t, n) => (
        <section key={t.slug} aria-labelledby={`line-${t.slug}`} className={n ? "mt-6" : "mt-1"}>
          <h2 id={`line-${t.slug}`} className="mb-2.5 font-display text-[19px] font-extrabold leading-tight text-ink">{t.name}</h2>
          {t.tiles.some((tile) => tile.count > 0) ? (
            <ul className="grid grid-cols-4 gap-x-2.5 gap-y-3.5 sm:grid-cols-6 sm:gap-x-3 lg:grid-cols-8">
              {t.tiles.filter((tile) => tile.count > 0).map((tile, i) => {
                const pictures = tile.images?.length ? tile.images : tile.image ? [tile.image] : [];
                const body = (
                  <>
                    <span className="relative block aspect-square overflow-hidden rounded-2xl transition-transform duration-200 group-hover:scale-[1.03] group-active:scale-[0.97] motion-reduce:transition-none" style={{ backgroundColor: t.color ?? "#EEF6F0" }}>
                      {pictures.length > 1 ? (
                          <>
                            <span className="absolute bottom-[12%] left-[4%] h-[66%] w-[50%]"><Image src={pictures[1]} alt="" fill priority={n === 0 && i < 8} sizes="(max-width: 640px) 14vw, 90px" className="object-contain object-bottom mix-blend-darken" /></span>
                            <span className="absolute bottom-[12%] right-[4%] h-[76%] w-[52%]"><Image src={pictures[0]} alt="" fill priority={n === 0 && i < 8} sizes="(max-width: 640px) 14vw, 90px" className="object-contain object-bottom mix-blend-darken" /></span>
                          </>
                        ) : pictures.length === 1 ? <span className="absolute inset-[10%]"><Image src={pictures[0]} alt="" fill priority={n === 0 && i < 8} sizes="(max-width: 640px) 20vw, 110px" className="object-contain mix-blend-darken" /></span>
                        : <span className="absolute inset-0 flex items-center justify-center text-ink-3"><Package className="h-7 w-7" strokeWidth={1.5} aria-hidden /></span>}
                    </span>
                    <span className="mt-1.5 line-clamp-2 block text-center text-[12px] font-semibold leading-[1.2] text-ink min-[400px]:text-[12.5px]">{tile.label}</span>
                  </>
                );
                return (
                  <li key={tile.key} className="min-w-0">
                    <Link href={tile.href} aria-label={`${tile.label}, ${tile.count} product${tile.count === 1 ? "" : "s"}`} className="tap group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">{body}</Link>
                  </li>
                );
              })}
            </ul>
          ) : t.count > 0 ? (
            <Link href={`/categories?tab=${encodeURIComponent(t.slug)}`} className="tap inline-flex min-h-11 items-center gap-1 rounded-full border border-line-2 px-4 text-sm font-semibold text-brand-700">See all {t.count} products<ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden /></Link>
          ) : <p className="text-sm text-ink-3">Coming soon</p>}
        </section>
      ))}
    </div>
  );
}
