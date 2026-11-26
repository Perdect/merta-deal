import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { StatusPill, card } from "@/components/admin/kit";
import type { InventoryOverview, InventoryRow } from "@/lib/inventory";
import { cn, formatNumber } from "@/lib/utils";

/* Server-safe pieces of the Inventory screen, shared by /admin/inventory and its dev preview. The
   thresholds are the ones admin_inventory_overview (0048) uses for its Low / Out tabs, so a row's pill
   and the tab it is listed under always agree. */

type StockFacts = Pick<InventoryRow, "available" | "low_stock_threshold" | "is_active">;
export type StockState = "out" | "low" | "ok";

export const stockState = (r: StockFacts): StockState => (r.available <= 0 ? "out" : r.available <= r.low_stock_threshold ? "low" : "ok");
/** Out of stock or at / under its alert level (the Low + Out tabs). */
export const needsRestock = (r: StockFacts) => stockState(r) !== "ok";

/** The one status pill per listing: words first, the colour only repeats them. */
export function StockStatusPill({ row }: { row: StockFacts }) {
  const s = stockState(row);
  if (!row.is_active) return <StatusPill tone="neutral">{s === "out" ? "Paused · out of stock" : "Paused"}</StatusPill>;
  if (s === "out") return <StatusPill tone="red">Out of stock</StatusPill>;
  if (s === "low") return <StatusPill tone="amber">Low · alert at {formatNumber(row.low_stock_threshold)}</StatusPill>;
  return <StatusPill tone="green">In stock</StatusPill>;
}

/** "12 available + 3 reserved = 15 on the shelf", for titles and the adjust dialog. */
export const shelfWords = (r: Pick<InventoryRow, "available" | "reserved" | "physical">) =>
  `${formatNumber(r.available)} available + ${formatNumber(r.reserved)} reserved for open orders = ${formatNumber(r.physical)} on the shelf`;

/**
 * One line of figures for the whole catalogue, replacing the four metric cards. Low and Out link to
 * their tabs; the explanation of the words sits in a closed disclosure underneath.
 */
export function StockFigures({ totals, base = "/admin/inventory", className }: { totals: InventoryOverview["totals"]; base?: string; className?: string }) {
  const link = "rounded-sm font-semibold tabular text-brand-700 underline decoration-brand-200 underline-offset-2 hover:decoration-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center";
  const item = "flex items-baseline gap-1.5";
  return (
    <section aria-label="Stock at a glance" className={cn(card, "mb-5 px-4 py-3", className)}>
      <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 text-sm">
        <div className={item}><dt className="text-ink-3">Available</dt><dd className="font-semibold tabular text-ink">{formatNumber(totals.available)} <span className="font-normal text-ink-3">packs</span></dd></div>
        <div className={item}><dt className="text-ink-3">Reserved for open orders</dt><dd className="font-semibold tabular text-ink">{formatNumber(totals.reserved)}</dd></div>
        <div className={item}><dt className="text-ink-3">Low</dt><dd>{totals.low > 0 ? <Link href={`${base}?filter=low`} className={link} aria-label={`${totals.low} low on stock: show them`}>{formatNumber(totals.low)}</Link> : <span className="font-semibold tabular text-ink">0</span>}</dd></div>
        <div className={item}><dt className="text-ink-3">Out</dt><dd>{totals.out > 0 ? <Link href={`${base}?filter=out`} className={link} aria-label={`${totals.out} out of stock: show them`}>{formatNumber(totals.out)}</Link> : <span className="font-semibold tabular text-ink">0</span>}</dd></div>
      </dl>
      <details className="group mt-2 border-t border-line pt-2 text-sm">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-sm text-xs font-semibold text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
          How stock is counted
          <ChevronDown className="h-3.5 w-3.5 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
        </summary>
        <ul className="mt-2 max-w-3xl space-y-1.5 text-xs leading-relaxed text-ink-2">
          <li><span className="font-semibold text-ink">Available</span> is what customers can buy right now.</li>
          <li><span className="font-semibold text-ink">Reserved</span> is held for orders that are placed but not delivered yet. It moves only with orders: a cancelled order gives it back, a delivered order uses it up.</li>
          <li><span className="font-semibold text-ink">On the shelf</span> is both together, the packs you should be able to count in the shop.</li>
          <li><span className="font-semibold text-ink">Low</span> means at or under the listing&rsquo;s own alert level. Every change is written to the passbook with who made it, and is never edited.</li>
        </ul>
      </details>
    </section>
  );
}
