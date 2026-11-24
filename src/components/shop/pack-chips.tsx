"use client";
import * as React from "react";
import Link from "next/link";
import type { ProductVariant } from "@/types/app";
import { cn, formatINR } from "@/lib/utils";
import { weightLabel } from "@/lib/cake";
import { haptic } from "@/lib/haptics";
import { useProductSize } from "./product-sizes";

/**
 * "Select unit" on the product page: every size of the product as a chip; the chosen one is highlighted.
 *
 * Picking a size changes the page in place (`ProductSizes`): price, MRP, saving, net quantity, stock, photos
 * and Add to Cart all become that size's, and the address becomes that size's own page. Each chip is still a
 * real link to that page, so it works before the script has loaded, opens in a new tab with Ctrl/Cmd-click
 * and is followed by search engines; a size whose content is not on this page simply opens its page.
 *
 * For a keyboard and a screen reader the chips are one radio group: Tab reaches the chosen size, the arrow
 * keys (Home / End) move and choose, Space or Enter chooses, and the choice is read out with its price.
 */
export function PackChips({ current, options, className }: { current: string; options: ProductVariant[]; className?: string }) {
  const picker = useProductSize();
  const heading = React.useId();
  const chips = React.useRef<(HTMLAnchorElement | null)[]>([]);
  const [said, setSaid] = React.useState("");
  const sizes = options.filter((v) => v.inventory_id);
  if (sizes.length < 2) return null;
  const selected = picker?.selected ?? current;
  // Cakes and loose packs are sized by weight (lb / kg / g): say so; mixed units keep the generic label.
  const byWeight = sizes.every((v) => ["lb", "kg", "g"].includes(v.weight_unit));
  const label = (v: ProductVariant) => v.pack_label ?? weightLabel(v.weight_value, v.weight_unit);
  const figures = (v: ProductVariant) => {
    const price = Number(v.selling_price ?? 0); const mrp = Number(v.mrp ?? price);
    return { price, mrp, out: v.stock_status === "out_of_stock" || (v.stock_qty ?? 0) <= 0 };
  };
  // One tab stop for the group: the chosen size, or the first when the page's own product is not listed.
  const tabStop = Math.max(0, sizes.findIndex((v) => v.id === selected));

  const pick = (v: ProductVariant) => {
    if (!picker || v.id === selected) return;
    haptic("tick");
    picker.select(v.id);
    const f = figures(v);
    setSaid(`${label(v)} selected. Price ${formatINR(f.price)}${f.mrp > f.price ? `, MRP ${formatINR(f.mrp)}` : ""}.${f.out ? " Out of stock." : ""}`);
  };
  const onClick = (e: React.MouseEvent, v: ProductVariant) => {
    // A new tab or window is the visitor's choice, and a size that is not on this page has to open its own.
    if (!picker?.has(v.id) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    pick(v);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLAnchorElement>, i: number) => {
    // A link answers Enter by itself; a radio is also chosen with Space.
    if (e.key === " ") { e.preventDefault(); e.currentTarget.click(); return; }
    const n = sizes.length;
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % n : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    chips.current[to]?.focus();
    if (picker?.has(sizes[to].id)) pick(sizes[to]);
  };

  return (
    <div className={className}>
      <p id={heading} className="text-sm font-bold text-ink">{byWeight ? "Weight" : "Select unit"}</p>
      <div role="radiogroup" aria-labelledby={heading} className="mt-2 flex flex-wrap gap-2">
        {sizes.map((v, i) => {
          const on = v.id === selected; const { price, mrp, out } = figures(v);
          return (
            <Link key={v.id} href={`/p/${v.slug}`} scroll={false} prefetch={picker?.has(v.id) ? false : undefined}
              ref={(el) => { chips.current[i] = el; }} role="radio" aria-checked={on} tabIndex={i === tabStop ? 0 : -1}
              onClick={(e) => onClick(e, v)} onKeyDown={(e) => onKeyDown(e, i)}
              className={cn("tap flex min-h-11 min-w-[88px] flex-col justify-center rounded-xl border px-3 py-2 text-left leading-tight transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 motion-reduce:transition-none", on ? "border-brand-600 bg-brand-50" : "border-line bg-card hover:border-line-2", out && "opacity-60")}>
              <span className="text-sm font-bold text-ink">{label(v)}</span>
              <span className="mt-0.5 tabular text-xs text-ink-2"><span className="font-bold text-ink">{formatINR(price)}</span>{mrp > price ? <span className="ml-1 text-ink-3 line-through"><span className="sr-only">MRP </span>{formatINR(mrp)}</span> : null}</span>
              {out ? <span className="text-[10px] font-semibold text-ink-3">Out of stock</span> : null}
            </Link>
          );
        })}
      </div>
      {/* Read out after a choice; empty until then, so nothing is announced when the page opens. */}
      <p role="status" className="sr-only">{said}</p>
    </div>
  );
}
