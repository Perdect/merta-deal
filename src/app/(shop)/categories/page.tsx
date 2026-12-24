import type { Metadata } from "next";
import { getCategoryTabs, searchAllProducts } from "@/lib/data/catalog";
import { ShopPageHeader } from "@/components/shop/shop-page-header";
import { SearchLink } from "@/components/shop/search-link";
import { CategoryBrowser } from "@/components/shop/category-browser";
import { CategoryTiles } from "@/components/shop/category-tiles";

export const metadata: Metadata = { title: "Shop by Category – Grocery, Sweets, Cakes & Dry Fruits in Merta City", description: "Browse every MertaDeal category — grocery and kirana staples, sweets, cakes, bakery items and dry fruits — with home delivery in Merta City.", alternates: { canonical: "/categories" } };
export const dynamic = "force-dynamic";

/**
 * The Categories screen. It opens on every line as a heading with its shelves as picture tiles under it
 * (24 Dec 2026, owner; a shelf tile opens that shelf's own page, `/c/<slug>`); a line with no shelf is one large
 * tile that opens the line here (`?tab=`): the chips to move between lines and every product of the line.
 * Links that already carry `?tab=` are unchanged.
 */
export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [{ tab }, tabs] = await Promise.all([searchParams, getCategoryTabs()]);
  const picked = tabs.find((t) => t.slug === tab);
  const frame = "bg-card px-4 pb-6 pt-1 sm:rounded-2xl sm:px-5 lg:mt-4 lg:border lg:border-line lg:py-5";
  if (!picked) {
    return (
      <div className={frame}>
        <ShopPageHeader title="Categories" barTitle="Categories" cart barClassName="-mt-1 mb-0" actions={<SearchLink />} className="px-0 lg:pb-3" />
        <CategoryTiles tabs={tabs} />
      </div>
    );
  }
  // Every product of a line is shown (the owner asked for no "See all" step), but only the opening tab's list
  // comes with the page; the others load from the CDN-cached feed when their tab is picked (26 Nov 2026: all
  // four lines in the page made it ~1 MB).
  const list = picked.tiles.length === 0 ? await searchAllProducts({ category: picked.slug, sort: "popular" }) : null;
  const products = list && !list.error ? { [picked.slug]: { items: list.items, total: list.total } } : {};
  return (
    <div className={frame}>
      {/* No gap under the bar: the category band sits flush against it, as it does on the home. Back goes to the tiles. */}
      <ShopPageHeader title="Categories" barTitle="Categories" back="/categories" cart barClassName="-mt-1 mb-0" actions={<SearchLink />} className="px-0 lg:pb-3" />
      <CategoryBrowser tabs={tabs} initial={picked.slug} products={products} />
    </div>
  );
}
