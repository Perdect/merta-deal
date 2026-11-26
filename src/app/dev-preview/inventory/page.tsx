import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminShell } from "@/components/admin/kit/shell";
import { PortalTheme } from "@/components/shared/portal-theme";
import { InventoryHeader, InventoryScreen } from "@/components/admin/inventory/inventory-screen";
import { needsRestock } from "@/components/admin/inventory/stock-status";
import type { InventoryOverview, InventoryRow, PassbookEntry, PassbookKind } from "@/lib/inventory";

/**
 * Development only (404 in production): Admin → Inventory with made-up listings, so the layout can be
 * checked at phone and desktop widths without a staff sign-in. Nothing here reads or writes the
 * database, and the Adjust dialog never saves. Names and counts are samples.
 *   ?state=calm         nothing to restock
 *   ?tab=passbook       the passbook (&inventory=<id> for one listing)
 *   ?filter=low|out|reserved|paused, ?q=, ?category=, ?page=2   as on the real page
 */
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60000).toISOString();
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CATS = [
  { id: uid(901), name: "Grocery & Kitchen" }, { id: uid(902), name: "Snacks & Drinks" },
  { id: uid(903), name: "Sweets & Bakery" }, { id: uid(904), name: "Beauty & Personal Care" },
];

type S = [name: string, pack: string | null, cat: number, available: number, reserved: number, alertAt: number, active?: boolean];
const SAMPLES: S[] = [
  ["Sample kaju katli", "500 g", 2, 0, 0, 5],
  ["Sample masala chips with a much longer product name", "Medium", 1, 0, 2, 5, false],
  ["Sample besan laddoo", "500 g", 2, 2, 1, 5],
  ["Sample basmati rice", "5 kg", 0, 3, 0, 5],
  ["Sample toor dal", "1 kg", 0, 4, 2, 6],
  ["Sample cold drink", "750 ml", 1, 5, 0, 5],
  ["Sample sunflower oil", "1 L", 0, 6, 0, 8],
  ["Sample atta", "10 kg", 0, 12, 3, 5],
  ["Sample sugar", "1 kg", 0, 40, 0, 10],
  ["Sample tea", "250 g", 0, 18, 1, 5],
  ["Sample biscuits", null, 1, 64, 0, 10],
  ["Sample namkeen", "400 g", 1, 22, 0, 5],
  ["Sample rusk", "300 g", 2, 15, 0, 5],
  ["Sample soap", "100 g", 3, 30, 0, 5, false],
  ["Sample shampoo", "180 ml", 3, 11, 0, 5],
  ["Sample salt", "1 kg", 0, 50, 0, 10],
  ["Sample poha", "500 g", 0, 9, 0, 5],
  ["Sample ghee", "1 L", 0, 7, 1, 5],
  ["Sample milk cake", "250 g", 2, 8, 0, 5],
  ["Sample juice", "1 L", 1, 14, 0, 5],
  ["Sample jaggery", "1 kg", 0, 16, 0, 5],
  ["Sample coffee", "50 g", 0, 20, 0, 5],
  ["Sample toothpaste", "150 g", 3, 25, 0, 5],
  ["Sample peanuts", "500 g", 1, 19, 0, 5],
  ["Sample moong dal", "1 kg", 0, 13, 0, 5],
  ["Sample soan papdi", "500 g", 2, 10, 0, 5],
  ["Sample face wash", "100 ml", 3, 6, 0, 3],
  ["Sample cookies", "200 g", 2, 21, 0, 5],
];

function rows(calm: boolean): InventoryRow[] {
  return SAMPLES.map(([name, pack, cat, available, reserved, alertAt, active = true], i) => {
    const a = calm ? Math.max(available, alertAt + 4) : available;
    return {
      id: uid(i + 1), product_id: uid(i + 101), name, slug: `sample-${i + 1}`, pack_label: pack, image_url: null, brand_name: null,
      category_name: CATS[cat].name, category_id: CATS[cat].id, available: a, reserved, physical: a + reserved, low_stock_threshold: alertAt,
      status: a <= 0 ? "out_of_stock" : a <= alertAt ? "low_stock" : "in_stock", is_active: active, selling_price: 0, avg_cost: null,
      updated_at: ago(60), last_move_at: i % 5 === 4 ? null : ago(30 + i * 97), open_orders: reserved > 0 ? Math.min(reserved, 2) : 0,
    };
  });
}

const rank = (r: InventoryRow) => (r.available <= 0 ? 0 : r.available <= r.low_stock_threshold ? 1 : 2);
const PASSBOOK: [n: number, kind: PassbookKind, dAvail: number, dRes: number, min: number, note?: string][] = [
  [3, "reserve", -1, 1, 12], [9, "receive", 24, 0, 45, "Sample delivery from supplier"], [2, "deliver", 0, -1, 80],
  [5, "release", 2, -2, 130], [8, "adjust", -2, 0, 200, "2 packs damaged in transit"], [11, "opening", 64, 0, 2000],
];

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const sp = await searchParams;
  const tab = sp.tab === "passbook" ? "passbook" : "stock";
  const q = sp.q ?? ""; const category = sp.category ?? ""; const filter = sp.filter ?? ""; const kind = sp.kind ?? "";
  const inventoryId = sp.inventory ?? ""; const page = Math.max(1, Number(sp.page) || 1);
  const all = rows(sp.state === "calm").sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const base = all.filter((r) => (!q || r.name.toLowerCase().includes(q.toLowerCase())) && (!category || r.category_id === category));
  const filtered = base.filter((r) => !filter || (filter === "low" && r.available > 0 && r.available <= r.low_stock_threshold) || (filter === "out" && r.available <= 0)
    || (filter === "reserved" && r.reserved > 0) || (filter === "paused" && !r.is_active));
  const overview: InventoryOverview = {
    rows: filtered.slice((tab === "stock" ? page - 1 : 0) * 25, (tab === "stock" ? page : 1) * 25), total: filtered.length,
    counts: { all: base.length, low: base.filter((r) => needsRestock(r) && r.available > 0).length, out: base.filter((r) => r.available <= 0).length, reserved: base.filter((r) => r.reserved > 0).length, paused: base.filter((r) => !r.is_active).length },
    totals: { available: base.reduce((s, r) => s + r.available, 0), reserved: base.reduce((s, r) => s + r.reserved, 0), physical: base.reduce((s, r) => s + r.physical, 0),
      low: base.filter((r) => needsRestock(r) && r.available > 0).length, out: base.filter((r) => r.available <= 0).length },
  };
  const entries: PassbookEntry[] = PASSBOOK.map(([n, k, dA, dR, min, note], i) => {
    const r = all.find((x) => x.id === uid(n))!;
    return {
      id: i + 1, inventory_id: r.id, product_id: r.product_id, kind: k, delta_available: dA, delta_reserved: dR,
      available_before: r.available - dA, available_after: r.available, reserved_before: r.reserved - dR, reserved_after: r.reserved,
      physical_before: r.physical - dA - dR, physical_after: r.physical, order_id: null, reference_id: null, reference_type: k === "receive" ? "goods_receipt" : null,
      actor_id: null, actor_name: k === "adjust" || k === "receive" ? "Sample Admin" : null, note: note ?? null, created_at: ago(min),
      product_name: r.name, pack_label: r.pack_label, image_url: null, order_number: null,
    };
  }).filter((e) => (!inventoryId || e.inventory_id === inventoryId) && (!kind || e.kind === kind));

  return (
    <div className="theme-admin contents">
      <PortalTheme portal="admin" />
      <AdminShell user={{ name: "Sample Admin", email: "admin@example.test", role: "admin" }} userId={uid(1)} unread={0} counts={{ orders: 0, requests: 0, payments: 0, wholesale: 0 }} push={{ configured: false, vapidPublicKey: "" }}>
        <div className="motion-safe:animate-page-in">
          <InventoryHeader purchaseHref="#" />
          <Suspense fallback={null}>
            <InventoryScreen overview={overview} passbook={tab === "passbook" ? { rows: entries, total: entries.length, error: null } : null} tab={tab} page={page}
              q={q} category={category} filter={filter} kind={kind} inventoryId={inventoryId} base="/dev-preview/inventory" demo
              categoryFilter={CATS.map((c) => ({ value: c.id, label: c.name }))} retryHref="/dev-preview/inventory" />
          </Suspense>
        </div>
      </AdminShell>
    </div>
  );
}
