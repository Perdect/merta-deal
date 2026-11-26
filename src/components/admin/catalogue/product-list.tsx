import type { ReactNode } from "react";
import Link from "next/link";
import { Box, Camera, ImageOff, Plus, Printer, SearchX } from "lucide-react";
import { AdminPageHeader, DataTable, CellStack, RowLink, EmptyBlock, ErrorBlock, ListToolbar, StatusTabs, ListPagination, StatusPill, rupees, card, type Column } from "@/components/admin/kit";
import { categoryOptions, type CategoryLike } from "@/lib/categories";
import { PRODUCT_TABS, PRODUCT_SORTS, PRODUCT_DEFAULT_SORT_LABEL, sizeGroupKey, type CatalogueProductRow, type Listing, type ProductSummaryKey } from "@/lib/data/admin-catalogue";
import { VegMark } from "@/components/ui/badge";
import { cn, discountPct, formatDateTime, timeAgo } from "@/lib/utils";
import { ProductThumb, ProductStatusPill, btn } from "./bits";
import { OfferQuickEdit } from "./offer-quick-edit";

/* ================================================================================================
 * The admin Products list (/admin/products): summary strip, tabs, toolbar, table and pagination.
 * The page does the reads and hands them here; /dev-preview/products renders the same view with
 * fixture rows, so what is checked there is what the admin sees.
 * ============================================================================================== */

export type ProductListParams = Record<string, string>;

export type ProductsListViewProps = {
  /** Where the list lives (`/admin/products`, or the dev preview); strip links and Retry point here. */
  basePath: string;
  /** The page's query string, flattened to strings. */
  params: ProductListParams;
  list: { items: CatalogueProductRow[]; total: number; page: number; pageSize: number; error: string | null };
  /** Tab counts (Live / Archived / All); null = could not be read. */
  tabCounts: Record<string, number | null>;
  summary: Record<ProductSummaryKey, number | null>;
  categories: CategoryLike[];
  /** Slug of the filtered category, for Print labels. */
  categorySlug?: string | null;
  brands: { id: string; name: string }[];
};

export function ProductsListView({ basePath, params, list, tabCounts, summary, categories, categorySlug, brands }: ProductsListViewProps) {
  const { items, total, page, pageSize, error } = list;
  const tab = params.status ?? "";
  const category = params.category ?? "";
  const filtered = Boolean(params.q || category || params.brand || params.photo || params.stock || params.status);
  const qs = new URLSearchParams(params).toString();

  return (
    <>
      <AdminPageHeader title="Products"
        description="The catalogue: names, packs, photos and flags, with each product's selling price and stock."
        actions={<>
          <a href={`/admin/print/labels${category ? `?category=${encodeURIComponent(categorySlug ?? "")}` : ""}`} target="_blank" rel="noopener" className={btn.outline}><Printer className="h-4 w-4" aria-hidden />Print labels</a>
          <Link href="/admin/products/images" className={btn.outline}><Camera className="h-4 w-4" aria-hidden />Photo studio</Link>
          <Link href="/admin/products/new" className={btn.primary}><Plus className="h-4 w-4" aria-hidden />New product</Link>
        </>} />

      <ProductSummaryStrip basePath={basePath} params={params} summary={summary} />

      <StatusTabs items={PRODUCT_TABS.map((t) => ({ ...t, count: tabCounts[t.value] ?? null }))} />

      <ListToolbar searchPlaceholder="Product name, slug or pack size" filters={[
        { key: "category", label: "Category", anyLabel: "All categories", options: categoryOptions(categories, { topLabel: (name) => `${name} (incl. subcategories)` }) },
        { key: "brand", label: "Brand", anyLabel: "All brands", options: [{ value: "none", label: "Unbranded" }, ...brands.map((b) => ({ value: b.id, label: b.name }))] },
        { key: "stock", label: "Stock", anyLabel: "Any stock", options: [{ value: "in_stock", label: "In stock" }, { value: "low_stock", label: "Low stock" }, { value: "out_of_stock", label: "Out of stock" }, { value: "paused", label: "Paused" }, { value: "unlisted", label: "No price yet" }] },
        { key: "photo", label: "Photo", anyLabel: "With or without", options: [{ value: "0", label: "Needs a photo" }, { value: "1", label: "Has a photo" }] },
        { key: "sort", label: "Sort by", anyLabel: PRODUCT_DEFAULT_SORT_LABEL, options: PRODUCT_SORTS.map((s) => ({ value: s.value, label: s.label })) },
      ]} />

      {error ? (
        <ErrorBlock title="Couldn't load products" description={`${error}. Your filters are kept; try again.`} retryHref={`${basePath}${qs ? `?${qs}` : ""}`} />
      ) : (
        <ProductTable rows={items} tab={tab} categoryFiltered={Boolean(category)}
          empty={filtered
            ? <EmptyBlock icon={SearchX} title="No products match" description="Try another tab, remove a filter chip, or search by a shorter name." />
            : <EmptyBlock icon={Box} title="The catalogue is empty" description="Add the first product, then give it a selling price and stock." action={<Link href="/admin/products/new" className={btn.primary}><Plus className="h-4 w-4" aria-hidden />New product</Link>} />} />
      )}
      <ListPagination page={page} pageSize={pageSize} total={total} />
    </>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Summary strip: real head counts of the live catalogue, each one a filter link.
 * ---------------------------------------------------------------------------------------------- */

type StripItem = { key: ProductSummaryKey; label: string; patch: Record<string, string | null>; tone?: "red" | "amber" };
const STRIP: StripItem[] = [
  { key: "live", label: "Live", patch: { stock: null, photo: null } },
  { key: "out_of_stock", label: "Out of stock", patch: { stock: "out_of_stock", photo: null }, tone: "red" },
  { key: "low_stock", label: "Low stock", patch: { stock: "low_stock", photo: null }, tone: "amber" },
  { key: "no_photo", label: "No photo", patch: { stock: null, photo: "0" }, tone: "amber" },
  { key: "paused", label: "Paused", patch: { stock: "paused", photo: null } },
  { key: "unlisted", label: "No price yet", patch: { stock: "unlisted", photo: null }, tone: "amber" },
];

function stripHref(basePath: string, params: ProductListParams, patch: Record<string, string | null>) {
  const next = new URLSearchParams(params);
  // Every strip link opens the Live tab from page 1; search, category, brand and sort are kept.
  for (const k of ["status", "page", "view"]) next.delete(k);
  for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
  const s = next.toString();
  return s ? `${basePath}?${s}` : basePath;
}

export function ProductSummaryStrip({ basePath, params, summary }: { basePath: string; params: ProductListParams; summary: Record<ProductSummaryKey, number | null> }) {
  const onLive = !params.status || params.status === "active";
  const isOn = (it: StripItem) => onLive && (params.stock ?? "") === (it.patch.stock ?? "") && (params.photo ?? "") === (it.patch.photo ?? "");
  // "No price yet" only earns a tile when there is something to fix (or the count is unknown).
  const items = STRIP.filter((it) => it.key !== "unlisted" || summary.unlisted !== 0);
  const scoped = Boolean(params.q || params.category || params.brand);
  return (
    <nav aria-label={scoped ? "Live products matching your search and filters" : "Live products at a glance"} className="@container mb-4">
      <ul className="grid grid-cols-3 gap-2 @xl:grid-flow-col @xl:auto-cols-fr @xl:grid-cols-none">
        {items.map((it) => {
          const n = summary[it.key];
          const on = isOn(it);
          const alert = it.tone && typeof n === "number" && n > 0;
          // The active tile links back to Live, so a second tap clears the filter.
          const href = stripHref(basePath, params, on && it.key !== "live" ? STRIP[0].patch : it.patch);
          return (
            <li key={it.key} className="min-w-0">
              <Link href={href} scroll={false} aria-current={on ? "true" : undefined}
                aria-label={`${it.label}: ${n === null ? "count unavailable" : `${n} ${n === 1 ? "product" : "products"}`}${on ? " (showing)" : ""}`}
                className={cn(card, "flex min-h-11 flex-col justify-center px-3 py-2 transition-colors duration-150 hover:border-brand-200 hover:bg-surface/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600",
                  on && "border-brand-300 bg-brand-50/70 shadow-[inset_0_-2px_0_var(--color-brand-600)] hover:bg-brand-50/70")}>
                <span className={cn("font-display text-lg font-bold leading-tight tabular",
                  n === null ? "text-ink-4" : alert ? (it.tone === "red" ? "text-danger" : "text-warning") : n === 0 && it.key !== "live" ? "text-ink-3" : "text-ink")}
                  title={n === null ? "Couldn't count these right now" : undefined}>
                  {n === null ? "—" : n.toLocaleString("en-IN")}
                </span>
                <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-ink-3">
                  {alert ? <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", it.tone === "red" ? "bg-danger" : "bg-warning")} aria-hidden /> : null}
                  <span className="truncate">{it.label}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Table (cards below 512 px of table width)
 * ---------------------------------------------------------------------------------------------- */

/** Stock of a listing as one pill: In stock · N / Low · N / Out of stock / Paused / Not on sale. */
export function ListStockPill({ offer }: { offer: Listing | null }) {
  if (!offer) return <StatusPill tone="neutral">Not on sale</StatusPill>;
  if (!offer.is_active) return <StatusPill tone="neutral">Paused</StatusPill>;
  if (offer.status === "out_of_stock") return <StatusPill tone="red">Out of stock</StatusPill>;
  if (offer.status === "low_stock") return <StatusPill tone="amber">Low · {offer.stock_qty}</StatusPill>;
  return <StatusPill tone="green">In stock · {offer.stock_qty}</StatusPill>;
}

/** Selling price, with the MRP struck through and the saving only when the MRP is really higher. */
export function PriceCell({ offer, catalogueMrp, inline }: { offer: Listing | null; catalogueMrp: number; inline?: boolean }) {
  if (!offer) {
    return (
      <span className={cn("text-xs text-ink-4", inline ? "inline" : "block")}>
        No price yet{catalogueMrp > 0 ? <span className={inline ? "" : "block"}>{inline ? " · " : ""}MRP {rupees(catalogueMrp)}</span> : null}
      </span>
    );
  }
  const sp = Number(offer.selling_price); const mrp = Number(offer.mrp);
  const pct = discountPct(mrp, sp);
  return (
    <span className={cn("whitespace-nowrap tabular", inline ? "inline-flex flex-wrap items-baseline gap-x-1.5" : "block")}>
      <span className="font-semibold text-ink">{rupees(sp)}</span>
      {mrp > sp ? (
        <span className={cn("text-xs", inline ? "contents" : "block")}>
          <del className="text-ink-4"><span className="sr-only">MRP </span>{rupees(mrp)}</del>
          {pct > 0 ? <span className="font-semibold text-success">{inline ? "" : " "}{pct}% off</span> : null}
        </span>
      ) : null}
    </span>
  );
}

function ProductTable({ rows, tab, categoryFiltered, empty }: { rows: CatalogueProductRow[]; tab: string; categoryFiltered: boolean; empty: ReactNode }) {
  // Sizes of one product (same name + brand) that sit together on this page get their pack as a chip.
  const groupSize = new Map<string, number>();
  for (const r of rows) groupSize.set(sizeGroupKey(r), (groupSize.get(sizeGroupKey(r)) ?? 0) + 1);
  const showStatus = tab === "all";

  const columns: Column<CatalogueProductRow>[] = [
    { key: "product", header: "Product", render: (p) => {
      const sized = (groupSize.get(sizeGroupKey(p)) ?? 0) > 1 && Boolean(p.pack_label);
      const secondary = [p.brand?.name, sized ? null : p.pack_label, p.is_local ? "Local" : null].filter(Boolean).join(" · ");
      return (
        <span className="flex min-w-0 items-start gap-3 @lg:items-center @2xl:min-w-[240px] @4xl:min-w-[260px]">
          <ProductThumb image={p.image_url} name={p.name} brand={p.brand?.name} pack={p.pack_label} className="@max-lg:h-14 @max-lg:w-14" />
          <span className="min-w-0 flex-1">
            <CellStack className={categoryFiltered ? "max-w-[260px] @4xl:max-w-[400px] @6xl:max-w-[480px]" : "max-w-[240px] @4xl:max-w-[250px] @5xl:max-w-[320px] @6xl:max-w-[420px]"} href={`/admin/products/${p.id}`}
              primary={<span className="inline-flex max-w-full items-center gap-1.5"><VegMark veg={p.is_veg} className="shrink-0" /><span className="truncate">{p.name}</span>
                {sized ? <span className="shrink-0 rounded-md bg-surface-2 px-1.5 text-[11px] font-semibold leading-[18px] text-ink-2 ring-1 ring-inset ring-line-2"><span className="sr-only">Size </span>{p.pack_label}</span> : null}</span>}
              secondary={secondary || undefined} />
            {!categoryFiltered && p.category?.name ? <span className="block truncate text-xs text-ink-4 @4xl:hidden">{p.category.name}</span> : null}
            {!p.image_url ? <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-warning"><ImageOff className="h-3.5 w-3.5" aria-hidden />No photo</span> : null}
            {/* Phone card: the price under the name (its column is hidden at this width); stock sits beside the actions. */}
            <span className="mt-1 block @lg:hidden"><PriceCell offer={p.offer} catalogueMrp={Number(p.mrp)} inline /></span>
          </span>
        </span>
      );
    } },
    ...(categoryFiltered ? [] : [{ key: "category", header: "Category", hideBelow: "lg" as const, render: (p: CatalogueProductRow) => <span className="whitespace-nowrap text-ink-2">{p.category?.name ?? "—"}</span> }]),
    { key: "price", header: "Price", align: "right", hideBelow: "sm", width: "120px", render: (p) => <PriceCell offer={p.offer} catalogueMrp={Number(p.mrp)} /> },
    { key: "stock", header: "Stock", hideBelow: "sm", width: "130px", render: (p) => <ListStockPill offer={p.offer} /> },
    ...(showStatus ? [{ key: "status", header: "Status", hideBelow: "md" as const, width: "100px", render: (p: CatalogueProductRow) => <ProductStatusPill isActive={p.is_active} /> }] : []),
    { key: "updated", header: "Updated", hideBelow: "xl", width: "120px", render: (p) => <span className="whitespace-nowrap text-xs text-ink-3" title={formatDateTime(p.updated_at)}>{timeAgo(p.updated_at)}</span> },
    { key: "act", header: <span className="sr-only">Actions</span>, align: "right", width: "116px", className: "@max-lg:[&>div]:w-full", render: (p) => (
      <span className="inline-flex items-center justify-end gap-1 @max-lg:w-full">
        <span className="mr-auto flex flex-wrap items-center gap-1.5 @lg:hidden">
          {p.offer ? <ListStockPill offer={p.offer} /> : null}
          {showStatus ? <ProductStatusPill isActive={p.is_active} /> : null}
        </span>
        <OfferQuickEdit offer={p.offer}
          product={{ id: p.id, name: p.name, slug: p.slug, pack_label: p.pack_label, image_url: p.image_url, brand: p.brand?.name ?? null, mrp: Number(p.mrp), is_active: p.is_active }} />
        <RowLink href={`/admin/products/${p.id}`} label={`Open ${p.name}${p.pack_label ? `, ${p.pack_label}` : ""}`}>Open</RowLink>
      </span>
    ) },
  ];

  return <DataTable caption="Products" rows={rows} rowKey={(p) => p.id} empty={empty} columns={columns} />;
}
