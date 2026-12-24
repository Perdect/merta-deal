import type { Metadata } from "next";

/** Static per product (rendered on first visit, then cached), refreshed every 10 minutes and at once on catalogue changes; nothing personal is rendered here. */
export const revalidate = 3600; // 1 h (28 Nov 2026, Hobby plan): admin changes still show at once through the catalogue tag
export const dynamicParams = true;
/**
 * Every active product is built with the deploy (26 Nov 2026: a product page was rendered on its first visit
 * after each deploy, 1–11 s for whoever came first, often a visitor from Google or WhatsApp). A product added
 * later is still rendered on its first visit; a failed read here only means none are built ahead.
 */
export async function generateStaticParams() {
  try {
    const { data } = await createPublicClient().from("products").select("slug").eq("is_active", true).limit(1000);
    return (data ?? []).filter((p) => p.slug).map((p) => ({ slug: p.slug as string }));
  } catch { return []; }
}
import { createPublicClient } from "@/lib/supabase/public";
import { notFound } from "next/navigation";
import { getProductDetail, getPublicSettings } from "@/lib/data/catalog";
import { paymentPhrase } from "@/lib/seo-copy";
import { ProductView, pageTitle } from "@/components/shop/product-view";
import { site } from "@/config/site";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [p, settings] = await Promise.all([getProductDetail(slug), getPublicSettings()]);
  if (!p) notFound(); // during metadata, so crawlers get a real 404 status, not a soft 404
  const pack = p.pack_label ? ` ${p.pack_label}` : "";
  const price = p.selling_price ?? null;
  const title = pageTitle(p);
  const stock = !p.inventory_id ? "Currently unavailable" : p.stock_status === "out_of_stock" ? "Out of stock right now" : `₹${price} at ${site.seoName}`;
  const brandPrefix = p.brand_name && !p.name.toLowerCase().startsWith(p.brand_name.toLowerCase()) ? `${p.brand_name} ` : "";
  const pay = paymentPhrase(settings);
  const description = `${brandPrefix}${p.name}${pack}. ${stock}${p.mrp && price != null && p.mrp > price ? ` (MRP ₹${p.mrp})` : ""}. Home delivery across ${site.city}, Rajasthan — usually ${site.deliveryWindowShort}.${pay ? ` ${pay}` : ""}`;
  const image = p.image_url ? (p.image_url.startsWith("http") ? p.image_url : `${site.url}${p.image_url}`) : undefined;
  return { title, description, alternates: { canonical: `/p/${slug}` }, openGraph: { type: "website", siteName: site.seoName, locale: "en_IN", title, description, url: `/p/${slug}`, images: image ? [{ url: image, alt: `${p.name}${pack}` }] : undefined } };
}

/** The page itself is drawn by `ProductView`, which the in-app product sheet shares (`@modal/(.)p/[slug]`). */
export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  return <ProductView slug={slug} />;
}
