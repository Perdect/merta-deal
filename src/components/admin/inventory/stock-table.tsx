"use client";
import * as React from "react";
import { Boxes, History, PackagePlus, SearchX } from "lucide-react";
import { DataTable, CellStack, EmptyBlock, IconAction } from "@/components/admin/kit";
import { ProductThumb, btn } from "@/components/admin/catalogue/bits";
import type { InventoryRow } from "@/lib/inventory";
import { formatNumber, timeAgo } from "@/lib/utils";
import { AdjustModal } from "./adjust-modal";
import { StockStatusPill, shelfWords, stockState } from "./stock-status";

const AVAIL_TONE = { out: "text-danger", low: "text-warning", ok: "text-ink" } as const;

/**
 * Stock per listing: the available figure (reserved under it only when something is held), one status
 * pill, and a manual adjustment that goes through the passbook. Below 512 px of table width the kit
 * table turns each row into a card.
 */
export function StockTable({ rows, filtered, base = "/admin/inventory", demo }: {
  rows: InventoryRow[]; filtered: boolean; /** Where the passbook links point (the dev preview passes its own path). */ base?: string; /** Dev preview: the dialog never saves. */ demo?: boolean;
}) {
  const [adjusting, setAdjusting] = React.useState<InventoryRow | null>(null);
  return (
    <>
      <DataTable caption="Stock per listing" rows={rows} rowKey={(r) => r.id}
        empty={filtered
          ? <EmptyBlock icon={SearchX} title="No listings match" description="Try another tab, remove a filter, or search by a shorter name." />
          : <EmptyBlock icon={Boxes} title="No stock yet" description="Give products a selling price and stock under Products, or receive a purchase order." />}
        columns={[
          { key: "product", header: "Product", render: (r) => (
            <span className="flex min-w-0 items-center gap-3">
              <ProductThumb image={r.image_url} name={r.name} brand={r.brand_name} pack={r.pack_label} />
              <CellStack className="max-w-[150px] @4xl:max-w-[260px] @max-lg:max-w-full" href={`/admin/products/${r.product_id}`} primary={r.name} secondary={[r.pack_label, r.category_name].filter(Boolean).join(" · ") || undefined} />
            </span>
          ) },
          { key: "stock", header: "Stock", align: "right", render: (r) => (
            <span className="inline-flex flex-col items-end leading-tight" title={`${shelfWords(r)}${r.open_orders > 0 ? ` (${r.open_orders} open order${r.open_orders === 1 ? "" : "s"})` : ""}`}>
              <span className="whitespace-nowrap"><span className={`text-base font-semibold tabular ${AVAIL_TONE[stockState(r)]}`}>{formatNumber(r.available)}</span> <span className="text-xs text-ink-3">available</span></span>
              {r.reserved > 0 ? <span className="whitespace-nowrap text-xs tabular text-ink-3">{formatNumber(r.reserved)} reserved</span> : null}
            </span>
          ) },
          { key: "status", header: "Status", render: (r) => <StockStatusPill row={r} /> },
          { key: "moved", header: "Last movement", hideBelow: "lg", render: (r) => <span className="whitespace-nowrap text-ink-3">{r.last_move_at ? timeAgo(r.last_move_at) : "—"}</span> },
          { key: "act", header: <span className="sr-only">Actions</span>, align: "right", render: (r) => (
            <span className="inline-flex items-center gap-1">
              <button type="button" className={btn.small} onClick={() => setAdjusting(r)} aria-label={`Adjust stock for ${r.name}`}><PackagePlus className="h-3.5 w-3.5" aria-hidden />Adjust</button>
              <IconAction label={`Passbook for ${r.name}`} href={`${base}?tab=passbook&inventory=${r.id}`}><History className="h-4 w-4" strokeWidth={1.9} aria-hidden /></IconAction>
            </span>
          ) },
        ]} />
      {adjusting ? <AdjustModal row={adjusting} demo={demo} onClose={() => setAdjusting(null)} /> : null}
    </>
  );
}
