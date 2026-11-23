"use client";
import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { Package } from "lucide-react";
import type { CategoryTab } from "@/lib/data/catalog";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";

/**
 * The shop's lines as a row of chips: a small picture beside the name, the current line tinted brand green
 * with a green outline. It is the home's category tabs, the Categories screen's tabs and the strip on a
 * line's own page, so a customer inside one line is always one tap from the others.
 *
 * Everything comes from the catalogue (`getCategoryTabs()`): the running order is `sort_order`, the
 * picture is the one set in Admin → Categories. There is no slug list here, so a new line appears by
 * itself. The row scrolls sideways on a phone (the first chips show, the rest are a swipe away) and names
 * stay on one line, so a chip is as wide as its own name.
 *
 * `bandClass`, `bandRailClass`, `bandSlotClass`, `bandItemClass`, `BandPicture` and `BandName` are exported
 * for the home and the Categories screen, whose tabs look the same but switch in place instead of navigating.
 */
export type BandLine = Pick<CategoryTab, "slug" | "name" | "image">;

export const bandClass = "py-1.5";
/** `scroll-px-4` keeps a chip brought into view clear of the screen edge; `py-0.5` is room for the chips' 44 px tap area, which a scrolling row would otherwise clip. */
export const bandRailClass = "no-scrollbar flex items-center gap-2 overflow-x-auto scroll-px-4 px-4 py-0.5 sm:px-0";
export const bandSlotClass = "shrink-0";

export function bandItemClass(on: boolean) {
  return cn(
    "tap inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border py-1 pl-1 pr-3 text-[13px] font-semibold leading-none transition-[background-color,border-color,color,box-shadow] duration-200 motion-reduce:transition-none sm:text-sm",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700",
    // The second ring is drawn inside the border, so the chosen chip reads as outlined without changing size.
    on ? "border-brand-600 bg-brand-50 text-brand-800 shadow-[inset_0_0_0_1px_var(--color-brand-600)]" : "border-line bg-card text-ink hover:border-brand-200 hover:bg-brand-50/50 active:bg-brand-50",
  );
}

/** The line's own picture on a small tinted square; an icon when one is given ("All"), a plain box when Admin → Categories has no picture. */
export function BandPicture({ image, on, icon }: { image: string | null; on: boolean; icon?: React.ReactNode }) {
  return (
    <span className={cn("relative flex h-[30px] w-[30px] shrink-0 items-center justify-center overflow-hidden rounded-lg transition-colors duration-200 motion-reduce:transition-none", on ? "bg-white text-brand-700" : "bg-surface-2 text-ink-2")}>
      <span className={cn("relative flex h-full w-full items-center justify-center", on && "motion-safe:animate-nudge")}>
        {image ? <Image src={image} alt="" fill sizes="40px" className="object-contain p-0.5" /> : icon ?? <Package className="h-5 w-5" strokeWidth={1.8} aria-hidden />}
      </span>
    </span>
  );
}

export function BandName({ children }: { children: React.ReactNode }) {
  return <span>{children}</span>;
}

export function CategoryBand({ lines, active, label = "Shop by category", className }: {
  lines: BandLine[];
  /** Slug of the line being shown, if any. */
  active?: string;
  label?: string;
  className?: string;
}) {
  const rail = React.useRef<HTMLUListElement>(null);
  // A long catalogue scrolls: bring the current line into the middle of the band. Only the band moves,
  // never the page (scrollIntoView would also pull the page up to the band after a Back navigation).
  React.useEffect(() => {
    const el = rail.current; const cur = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !cur || el.scrollWidth <= el.clientWidth) return;
    const c = cur.getBoundingClientRect(); const r = el.getBoundingClientRect();
    el.scrollLeft += c.left - r.left - (r.width - c.width) / 2;
  }, [active]);

  // One line is not a choice.
  if (lines.length < 2) return null;
  return (
    <nav aria-label={label} className={cn(bandClass, className)}>
      <ul ref={rail} className={bandRailClass}>
        {lines.map((l) => {
          const on = l.slug === active;
          return (
            <li key={l.slug} className={bandSlotClass}>
              <Link href={`/c/${l.slug}`} aria-current={on ? "page" : undefined} onClick={() => { if (!on) haptic("tick"); }} className={bandItemClass(on)}>
                <BandPicture image={l.image} on={on} />
                <BandName>{l.name}</BandName>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
