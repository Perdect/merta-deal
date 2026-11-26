import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin/kit/shell";
import { PortalTheme } from "@/components/shared/portal-theme";
import { ProductsListView } from "@/components/admin/catalogue/product-list";
import { orderSizesTogether, type CatalogueProductRow, type Listing, type ProductSummaryKey } from "@/lib/data/admin-catalogue";

/**
 * Development only (404 in production): the admin Products list with sample rows, so its layout can be
 * checked at phone, tablet and desktop widths without a staff sign-in. Nothing here reads or writes the
 * database; names, prices and stock are samples. The tabs, strip and filters work on the samples.
 *   ?status=archived | all     the other tabs (the Status column shows on All only)
 *   ?category=snacks           one category (the Category column and line go away)
 *   ?stock=… / ?photo=0         what the strip links set
 *   ?state=unknown             summary counts that could not be read ("—")
 *   ?state=error               the list read failed
 *   ?state=empty               an empty catalogue
 */
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CATEGORIES = [
  { id: "grocery", name: "Grocery & Kitchen", parent_id: null, sort_order: 1, is_active: true },
  { id: "snacks", name: "Snacks & Drinks", parent_id: null, sort_order: 2, is_active: true },
  { id: "sweets", name: "Sweets & Bakery", parent_id: null, sort_order: 3, is_active: true },
  { id: "personal-care", name: "Beauty & Personal Care", parent_id: null, sort_order: 4, is_active: true },
];
const BRANDS = [{ id: "b-amul", name: "Amul" }, { id: "b-pk", name: "Pizza King" }, { id: "b-bikaji", name: "Bikaji" }, { id: "b-aash", name: "Aashirvaad" }];

type S = { n: number; name: string; brand?: string; pack?: string; cat: string; img?: string; veg?: boolean; local?: boolean; active?: boolean; mrp: number;
  offer?: { sp: number; mrp?: number; qty: number; status?: Listing["status"]; on?: boolean }; updatedMin: number };
const SAMPLES: S[] = [
  { n: 1, name: "Farmhouse Pizza", brand: "Pizza King", pack: "King Size", cat: "snacks", mrp: 349, offer: { sp: 349, qty: 50 }, updatedMin: 60 * 26 },
  { n: 2, name: "Aashirvaad Shudh Chakki Atta", brand: "Aashirvaad", pack: "10 kg", cat: "grocery", img: "/products/aashirvaad-shudh-chakki-atta-10-kg.ab289af7.webp", mrp: 545, offer: { sp: 489, qty: 3, status: "low_stock" }, updatedMin: 50 },
  { n: 3, name: "Farmhouse Pizza", brand: "Pizza King", pack: "Medium", cat: "snacks", mrp: 199, offer: { sp: 199, qty: 50 }, updatedMin: 60 * 26 },
  { n: 4, name: "Amul Butter Pasteurised", brand: "Amul", pack: "100 g", cat: "grocery", img: "/products/amul-butter-pasteurised-100-g.bdd8a2f1.webp", mrp: 62, offer: { sp: 60, qty: 0, status: "out_of_stock" }, updatedMin: 8 },
  { n: 5, name: "Aashirvaad Shudh Chakki Atta", brand: "Aashirvaad", pack: "5 kg", cat: "grocery", img: "/products/aashirvaad-shudh-chakki-atta-5-kg.ab289af7.webp", mrp: 285, offer: { sp: 255, qty: 18 }, updatedMin: 50 },
  { n: 6, name: "Bikaneri Bhujia", brand: "Bikaji", pack: "400 g", cat: "snacks", img: "/products/bikaji-bikaneri-bhujia-400-g.eb24cd5b.webp", mrp: 120, offer: { sp: 110, qty: 24, on: false }, updatedMin: 60 * 72 },
  { n: 7, name: "Amul Butter Pasteurised", brand: "Amul", pack: "500 g", cat: "grocery", img: "/products/amul-butter-pasteurised-500-g.d09236da.webp", mrp: 285, offer: { sp: 285, qty: 9 }, updatedMin: 8 },
  { n: 8, name: "Hot Chilli Veg Burger", brand: "Pizza King", cat: "snacks", mrp: 89, offer: { sp: 89, qty: 50 }, updatedMin: 60 * 26 },
  { n: 9, name: "Motichoor Laddoo", pack: "500 g", cat: "sweets", local: true, mrp: 0, updatedMin: 60 * 5 },
  { n: 10, name: "Paneer Tikka Pizza With Extra Cheese And Jalapenos", brand: "Pizza King", pack: "Medium", cat: "snacks", mrp: 249, offer: { sp: 249, qty: 50 }, updatedMin: 60 * 26 },
  { n: 11, name: "Bru Instant Coffee", pack: "100 g", cat: "snacks", img: "/products/bru-instant-coffee-100-g.a24e912c.webp", active: false, mrp: 340, offer: { sp: 320, qty: 0, status: "out_of_stock" }, updatedMin: 60 * 24 * 9 },
];

const NOW = Date.now();
function toRow(s: S): CatalogueProductRow {
  const at = new Date(NOW - s.updatedMin * 60000).toISOString();
  return {
    id: uid(s.n), name: s.name, slug: `sample-${s.n}`, pack_label: s.pack ?? null, mrp: s.mrp, image_url: s.img ?? null, is_active: s.active ?? true,
    is_local: s.local ?? false, is_veg: s.veg ?? true, popularity_score: 0, created_at: at, updated_at: at,
    category: { name: CATEGORIES.find((c) => c.id === s.cat)!.name }, brand: s.brand ? { name: s.brand } : null,
    offer: s.offer ? {
      id: uid(100 + s.n), product_id: uid(s.n), selling_price: s.offer.sp, mrp: s.offer.mrp ?? s.mrp, stock_qty: s.offer.qty, low_stock_threshold: 5, max_order_qty: 5,
      status: s.offer.status ?? "in_stock", is_active: s.offer.on ?? true, sold_count: 0, updated_at: at,
    } : null,
  };
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const raw = await searchParams;
  const params = Object.fromEntries(Object.entries(raw).flatMap(([k, v]) => (typeof v === "string" && k !== "state" ? [[k, v]] : [])));
  const state = typeof raw.state === "string" ? raw.state : "";

  const all = state === "empty" ? [] : SAMPLES.map((s) => ({ s, row: toRow(s) }));
  const matches = (x: { s: S; row: CatalogueProductRow }, f: { status?: string; stock?: string; photo?: string }) => {
    const { s, row } = x;
    if (params.category && s.cat !== params.category) return false;
    if (params.q && !row.name.toLowerCase().includes(params.q.toLowerCase())) return false;
    const st = f.status ?? "";
    if (!st || st === "active") { if (!row.is_active) return false; } else if (st !== "all" && row.is_active) return false;
    if (f.photo === "0" && row.image_url) return false;
    if (f.photo === "1" && !row.image_url) return false;
    if (f.stock === "unlisted") return !row.offer;
    if (f.stock === "paused") return Boolean(row.offer && !row.offer.is_active);
    if (f.stock) return Boolean(row.offer?.is_active && row.offer.status === f.stock);
    return true;
  };
  const current = { status: params.status, stock: params.stock, photo: params.photo };
  const byName = all.filter((x) => matches(x, current)).map((x) => x.row).sort((a, b) => a.name.localeCompare(b.name));
  const items = params.sort ? byName : orderSizesTogether(byName);
  const count = (f: { status?: string; stock?: string; photo?: string }) => all.filter((x) => matches(x, f)).length;
  const unknown = state === "unknown";
  const summary: Record<ProductSummaryKey, number | null> = {
    live: count({}), out_of_stock: unknown ? null : count({ stock: "out_of_stock" }), low_stock: unknown ? null : count({ stock: "low_stock" }),
    paused: count({ stock: "paused" }), unlisted: unknown ? null : count({ stock: "unlisted" }), no_photo: count({ photo: "0" }),
  };
  const tabCounts = { "": count({ ...current, status: "" }), archived: count({ ...current, status: "archived" }), all: count({ ...current, status: "all" }) };

  return (
    <div className="theme-admin contents">
      <PortalTheme portal="admin" />
      <AdminShell user={{ name: "Sample Admin", email: "admin@example.test", role: "admin" }} userId={uid(1)} unread={0} counts={{ orders: 0, requests: 0, payments: 0, wholesale: 0 }} push={{ configured: false, vapidPublicKey: "" }}>
        <div className="motion-safe:animate-page-in">
          <ProductsListView basePath="/dev-preview/products" params={params}
            list={{ items, total: state === "error" ? 0 : items.length, page: 1, pageSize: 25, error: state === "error" ? "Sample read failure" : null }}
            tabCounts={tabCounts} summary={summary} categories={CATEGORIES} categorySlug={params.category ?? null} brands={BRANDS} />
        </div>
      </AdminShell>
    </div>
  );
}
