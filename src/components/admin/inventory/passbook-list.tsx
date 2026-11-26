import Link from "next/link";
import { ScrollText } from "lucide-react";
import { DataTable, EmptyBlock, StatusPill } from "@/components/admin/kit";
import { ProductThumb } from "@/components/admin/catalogue/bits";
import { PASSBOOK_KIND_LABEL, PASSBOOK_KIND_TONE, type PassbookEntry } from "@/lib/inventory";
import { formatDateTime, formatNumber } from "@/lib/utils";

const signed = (n: number) => (n > 0 ? `+${formatNumber(n)}` : n < 0 ? `−${formatNumber(Math.abs(n))}` : "0");

/** Append-only inventory passbook: every movement with the balances before and after (0048). */
export function PassbookList({ rows, filtered, base = "/admin/inventory" }: { rows: PassbookEntry[]; filtered: boolean; base?: string }) {
  return (
    <DataTable caption="Inventory passbook" rows={rows} rowKey={(r) => String(r.id)}
      empty={filtered
        ? <EmptyBlock icon={ScrollText} title="No entries match" description="Clear the filters or search by product, order number or note." />
        : <EmptyBlock icon={ScrollText} title="No movements yet" description="Every order reservation, delivery, cancellation and manual change appears here as it happens." />}
      columns={[
        { key: "when", header: "When", render: (r) => <span className="whitespace-nowrap text-ink-2">{formatDateTime(r.created_at)}</span> },
        { key: "product", header: "Product", render: (r) => (
          <span className="flex min-w-0 items-center gap-2">
            <ProductThumb image={r.image_url} name={r.product_name ?? "Product"} pack={r.pack_label} className="h-8 w-8" />
            <span className="min-w-0 max-w-[200px]"><Link href={`${base}?tab=passbook&inventory=${r.inventory_id}`} className="block truncate font-medium text-ink hover:text-brand-700 pointer-coarse:-my-3 pointer-coarse:py-3" title={r.product_name ?? undefined}>{r.product_name ?? "Removed product"}</Link>{r.pack_label ? <span className="block text-xs text-ink-3">{r.pack_label}</span> : null}</span>
          </span>
        ) },
        { key: "kind", header: "Movement", render: (r) => (
          <span className="inline-flex flex-col items-start gap-0.5 @max-lg:items-end">
            <StatusPill tone={PASSBOOK_KIND_TONE[r.kind] ?? "neutral"}>{PASSBOOK_KIND_LABEL[r.kind] ?? r.kind}</StatusPill>
            {r.order_id
              ? <Link href={`/admin/orders/${r.order_id}`} className="text-xs font-medium text-brand-700 hover:underline pointer-coarse:py-2">{r.order_number ?? "Order"}</Link>
              : r.reference_type ? <span className="text-xs text-ink-3">{r.reference_type.replace(/_/g, " ")}</span> : null}
          </span>
        ) },
        { key: "delta", header: "Change", align: "right", render: (r) => (
          <span className="block whitespace-nowrap text-right tabular leading-tight">
            {r.delta_available !== 0 ? <span className={`block font-semibold ${r.delta_available > 0 ? "text-success" : "text-danger"}`}>{signed(r.delta_available)} available</span> : null}
            {r.delta_reserved !== 0 ? <span className="block text-xs text-ink-2">{signed(r.delta_reserved)} reserved</span> : null}
          </span>
        ) },
        { key: "balances", header: "Balance after", align: "right", hideBelow: "sm", render: (r) => (
          <span className="block whitespace-nowrap text-right tabular leading-tight" title={`Before: ${formatNumber(r.available_before)} available, ${formatNumber(r.reserved_before)} reserved`}>
            <span className="block text-ink">{formatNumber(r.available_after)} available{r.reserved_after > 0 ? <span className="text-ink-3"> · {formatNumber(r.reserved_after)} reserved</span> : null}</span>
            <span className="block text-xs text-ink-3">{formatNumber(r.physical_after)} on the shelf</span>
          </span>
        ) },
        { key: "who", header: "By · note", hideBelow: "xl", render: (r) => <span className="block max-w-[220px] text-ink-2"><span className="font-medium text-ink">{r.actor_name ?? "System"}</span>{r.note ? <span className="block truncate text-xs text-ink-3" title={r.note}>{r.note}</span> : null}</span> },
      ]} />
  );
}
