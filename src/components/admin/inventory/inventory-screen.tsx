import Link from "next/link";
import { PackageCheck } from "lucide-react";
import { AdminPageHeader, ErrorBlock, ListToolbar, StatusTabs, ListPagination } from "@/components/admin/kit";
import { btn } from "@/components/admin/catalogue/bits";
import { INVENTORY_TABS, PASSBOOK_KIND_LABEL, type InventoryOverview, type PassbookPage } from "@/lib/inventory";
import type { GroupedOptions } from "@/lib/utils";
import { formatNumber } from "@/lib/utils";
import { StockTable } from "./stock-table";
import { RestockPanel } from "./restock-panel";
import { PassbookList } from "./passbook-list";
import { StockFigures, needsRestock } from "./stock-status";

const RESTOCK_SHOWN = 6;

export const INVENTORY_DESCRIPTION = "Restock what is low, adjust counts, and see every stock change.";

export function InventoryHeader({ purchaseHref = "/admin/purchasing" }: { purchaseHref?: string }) {
  return <AdminPageHeader title="Inventory" description={INVENTORY_DESCRIPTION}
    actions={<Link href={purchaseHref} className={btn.outline}><PackageCheck className="h-4 w-4" aria-hidden />Receive a purchase</Link>} />;
}

/**
 * The Inventory screen once 0048 is installed and the overview loaded: one line of figures, the Stock /
 * Passbook tabs, the Restock list on the plain first page of Stock, then the filtered table. Shared by
 * /admin/inventory and /dev-preview/inventory (`base` is where its links point, `demo` keeps the
 * adjust dialog from saving).
 */
export function InventoryScreen({ overview, passbook, tab, page, q, category, filter, kind, inventoryId, categoryFilter, retryHref, base = "/admin/inventory", demo }: {
  overview: InventoryOverview; passbook: (PassbookPage & { error: string | null }) | null;
  tab: "stock" | "passbook"; page: number; q: string; category: string; filter: string; kind: string; inventoryId: string;
  categoryFilter: GroupedOptions; retryHref: string; base?: string; demo?: boolean;
}) {
  /* The overview comes back out of stock first, then low, so the plain first page already holds the
     listings to restock; with a search, filter or later page the table itself is the list. */
  const plainFirstPage = tab === "stock" && !q && !category && !filter && page === 1;
  const restock = plainFirstPage ? overview.rows.filter(needsRestock).slice(0, RESTOCK_SHOWN) : [];
  const focus = inventoryId ? overview.rows.find((r) => r.id === inventoryId) : null;

  return (
    <>
      <StockFigures totals={overview.totals} base={base} />
      <StatusTabs param="tab" items={[{ value: "", label: "Stock" }, { value: "passbook", label: "Passbook" }]} />

      {tab === "stock" ? (
        <>
          {plainFirstPage ? <RestockPanel rows={restock} total={overview.counts.low + overview.counts.out} base={base} demo={demo} /> : null}
          <h2 className="sr-only">All listings</h2>
          <StatusTabs param="filter" items={INVENTORY_TABS.map((t) => ({ ...t, count: t.value === "" ? overview.counts.all : overview.counts[t.value as keyof typeof overview.counts] ?? null }))} />
          <ListToolbar searchPlaceholder="Product, brand or SKU" filters={[{ key: "category", label: "Category", anyLabel: "All categories", options: categoryFilter }]} />
          <StockTable rows={overview.rows} filtered={Boolean(q || category || filter)} demo={demo} base={base} />
          <ListPagination page={page} pageSize={25} total={overview.total} className="mt-3" />
        </>
      ) : (
        <>
          <h2 className="sr-only">Passbook</h2>
          {focus || inventoryId ? (
            <p className="mb-3 flex flex-wrap items-center gap-2 text-sm text-ink-2">
              Showing movements for <span className="font-semibold text-ink">{focus?.name ?? "one listing"}</span>
              {focus ? <span className="text-ink-3">· {formatNumber(focus.available)} available · {formatNumber(focus.reserved)} reserved · {formatNumber(focus.physical)} on the shelf</span> : null}
              <Link href={`${base}?tab=passbook${kind ? `&kind=${kind}` : ""}`} className="font-semibold text-brand-700 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">Show all products</Link>
            </p>
          ) : null}
          <ListToolbar searchPlaceholder="Product, order number or note" filters={[
            { key: "kind", label: "Movement", anyLabel: "All movements", options: Object.entries(PASSBOOK_KIND_LABEL).map(([value, label]) => ({ value, label })) },
          ]} />
          {passbook?.error ? <ErrorBlock title="Couldn't load the passbook" description={passbook.error} retryHref={retryHref} />
            : <PassbookList rows={passbook?.rows ?? []} filtered={Boolean(q || kind || inventoryId)} base={base} />}
          <ListPagination page={page} pageSize={50} total={passbook?.total ?? 0} className="mt-3" />
        </>
      )}
    </>
  );
}
