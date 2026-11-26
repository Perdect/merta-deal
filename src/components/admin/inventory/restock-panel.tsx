"use client";
import * as React from "react";
import Link from "next/link";
import { CheckCircle2, PackagePlus } from "lucide-react";
import { Panel, StatusPill, card } from "@/components/admin/kit";
import { ProductThumb, btn } from "@/components/admin/catalogue/bits";
import type { InventoryRow } from "@/lib/inventory";
import { cn, formatNumber } from "@/lib/utils";
import { AdjustModal } from "./adjust-modal";
import { stockState } from "./stock-status";

/** "Out of stock" or "2 left · alert at 5", plus what is held and whether the offer is paused. */
function RestockLine({ row }: { row: InventoryRow }) {
  const out = stockState(row) === "out";
  const extra = [row.reserved > 0 ? `${formatNumber(row.reserved)} reserved` : null, row.is_active ? null : "offer paused"].filter(Boolean).join(" · ");
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <StatusPill tone={out ? "red" : "amber"}>{out ? "Out of stock" : `${formatNumber(row.available)} left · alert at ${formatNumber(row.low_stock_threshold)}`}</StatusPill>
      {extra ? <span className="text-xs text-ink-3">{extra}</span> : null}
    </span>
  );
}

/**
 * The top of the Stock tab: what to restock, out of stock first and then low (the order
 * admin_inventory_overview already returns), each with one Adjust stock button. `total` is how many
 * listings need it in all, so the footer can say how many are not shown.
 */
export function RestockPanel({ rows, total, base = "/admin/inventory", demo }: { rows: InventoryRow[]; total: number; base?: string; demo?: boolean }) {
  const [adjusting, setAdjusting] = React.useState<InventoryRow | null>(null);
  if (rows.length === 0) {
    return (
      <p className={cn(card, "mb-4 flex items-center gap-2 px-4 py-3 text-sm text-ink-2")}>
        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" strokeWidth={1.9} aria-hidden />
        Nothing to restock. Every listing is above its alert level.
      </p>
    );
  }
  const more = total - rows.length;
  return (
    <>
      <Panel className="mb-5" title="Restock" description="Out of stock first, then low. Record new packs once they are on the shelf."
        footer={more > 0 ? <p className="text-xs text-ink-3">{formatNumber(more)} more to restock. See <Link href={`${base}?filter=out`} className="font-semibold text-brand-700 hover:underline pointer-coarse:py-3">Out of stock</Link> and <Link href={`${base}?filter=low`} className="font-semibold text-brand-700 hover:underline pointer-coarse:py-3">Low stock</Link>.</p> : undefined}>
        <ul className="grid gap-2 lg:grid-cols-2">
          {rows.map((r) => (
            <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface/50 p-3">
              <ProductThumb image={r.image_url} name={r.name} brand={r.brand_name} pack={r.pack_label} />
              <div className="min-w-0 flex-1 basis-36">
                <Link href={`/admin/products/${r.product_id}`} className="block truncate text-sm font-medium text-ink hover:text-brand-700 hover:underline pointer-coarse:-my-3 pointer-coarse:py-3">{r.name}</Link>
                {r.pack_label || r.category_name ? <p className="truncate text-xs text-ink-3">{[r.pack_label, r.category_name].filter(Boolean).join(" · ")}</p> : null}
                <div className="mt-1.5"><RestockLine row={r} /></div>
              </div>
              <button type="button" className={cn(btn.primary, "max-[399px]:w-full")} onClick={() => setAdjusting(r)} aria-label={`Adjust stock for ${r.name}`}>
                <PackagePlus className="h-4 w-4" aria-hidden />Adjust stock
              </button>
            </li>
          ))}
        </ul>
      </Panel>
      {adjusting ? <AdjustModal row={adjusting} demo={demo} onClose={() => setAdjusting(null)} /> : null}
    </>
  );
}
