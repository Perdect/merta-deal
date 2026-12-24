import { ProductView } from "@/components/shop/product-view";

/**
 * A product opened from inside the app (a tap on a card, a cart line, a search result): the same product view
 * as its page, drawn in the sheet over the screen the shopper was on. Opening the address directly, a reload
 * and a shared link are not intercepted and get the full page (`(shop)/p/[slug]`), which is also the only one
 * search engines see. The reads behind it are the cached public ones the page uses.
 */
/** Kept like the page: rendered on the first open of a product, then reused for an hour and refreshed at once by the catalogue tag. None are built with the deploy. */
export const revalidate = 3600;
export const dynamicParams = true;
export async function generateStaticParams() { return []; }

export default async function ProductSheetPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ProductView slug={slug} sheet />;
}
