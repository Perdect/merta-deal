import type { Metadata } from "next";
import { Boxes } from "lucide-react";
import { getAllCategories, spGet, spPage, type SP } from "@/lib/data/admin";
import { categoryOptions } from "@/lib/categories";
import { getInventoryOverview, getInventoryPassbook } from "@/lib/data/inventory";
import { EmptyBlock, ErrorBlock } from "@/components/admin/kit";
import { InventoryHeader, InventoryScreen } from "@/components/admin/inventory/inventory-screen";

export const metadata: Metadata = { title: "Inventory" };
export const dynamic = "force-dynamic";

/**
 * Inventory (0048): what to restock first, available stock per listing (reserved under it when
 * something is held), manual adjustments through adjust_stock, and the append-only passbook.
 * The layout lives in InventoryScreen so /dev-preview/inventory renders the same thing.
 */
export default async function AdminInventoryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const tab = spGet(sp, "tab") === "passbook" ? "passbook" : "stock";
  const page = spPage(sp);
  const categoriesP = getAllCategories();
  const q = spGet(sp, "q"); const category = spGet(sp, "category"); const filter = spGet(sp, "filter");
  const inventoryId = /^[0-9a-f-]{36}$/.test(spGet(sp, "inventory")) ? spGet(sp, "inventory") : ""; const kind = spGet(sp, "kind");
  const [overview, passbook, categories] = await Promise.all([
    getInventoryOverview({ q: tab === "stock" ? q : "", category, filter, page: tab === "stock" ? page : 1 }),
    tab === "passbook" ? getInventoryPassbook({ inventoryId, kind, q, page }) : Promise.resolve(null),
    categoriesP,
  ]);
  const qs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []))).toString();
  const retryHref = `/admin/inventory${qs ? `?${qs}` : ""}`;

  return (
    <>
      <InventoryHeader />
      {!overview.installed ? <EmptyBlock icon={Boxes} title="Inventory tracking isn't switched on yet" description="Apply migration 0048 to this database first." /> : overview.error ? (
        <ErrorBlock title="Couldn't load inventory" description={overview.error} retryHref={retryHref} />
      ) : (
        <InventoryScreen overview={overview} passbook={passbook} tab={tab} page={page} q={q} category={category} filter={filter} kind={kind} inventoryId={inventoryId}
          categoryFilter={categoryOptions(categories, { topLabel: (name) => `${name} (incl. subcategories)` })} retryHref={retryHref} />
      )}
    </>
  );
}
