import type { Metadata } from "next";
import { getAllCategories, getAllBrands, spGet, spPage, type SP } from "@/lib/data/admin";
import { listCatalogueProducts, countProductTabs, countProductSummary, withSubcategories, type ProductFilters } from "@/lib/data/admin-catalogue";
import { ProductsListView } from "@/components/admin/catalogue/product-list";

export const metadata: Metadata = { title: "Products" };

export default async function AdminProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  // Lookups run alongside the list; the category tree is only awaited first when a category filter needs it.
  const categoriesP = getAllCategories(); const brandsP = getAllBrands();
  const category = spGet(sp, "category");
  const filters: ProductFilters = {
    q: spGet(sp, "q"), status: spGet(sp, "status"), categoryIds: category ? withSubcategories(await categoriesP, category) : undefined, brand: spGet(sp, "brand"),
    photo: spGet(sp, "photo"), stock: spGet(sp, "stock"),
    // No sort chosen: name, then brand, then price, so the sizes of one product sit together.
    sort: spGet(sp, "sort") || "sizes",
  };
  const [list, counts, summary, categories, brands] = await Promise.all([
    listCatalogueProducts({ ...filters, page: spPage(sp) }), countProductTabs(filters), countProductSummary(filters), categoriesP, brandsP,
  ]);
  const params = Object.fromEntries(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));

  return (
    <ProductsListView basePath="/admin/products" params={params} list={list} tabCounts={counts} summary={summary}
      categories={categories} categorySlug={category ? categories.find((c) => c.id === category)?.slug ?? "" : null} brands={brands} />
  );
}
