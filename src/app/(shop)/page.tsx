import { getPublicSettings, getCategories } from "@/lib/data/catalog";
import { businessNode, jsonLdHtml } from "@/lib/seo-schema";
import { getHomeData, DEFAULT_ESSENTIALS } from "@/lib/data/home";
import { getCategoryTabs } from "@/lib/data/catalog";
import { EmptyState } from "@/components/ui/states";
import { Button } from "@/components/ui/button";
import { ProductSection, ServiceStrip } from "@/components/home/home-sections";
import { CakeRequest, LocalIntro } from "@/components/home/local-intro";
import { HomeBrowse } from "@/components/home/home-browse";
import { DealZone } from "@/components/home/deal-zone";
import { site } from "@/config/site";
import { paymentPhrase } from "@/lib/seo-copy";
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, MapPin, ShoppingBag } from "lucide-react";

export const revalidate = 3600; // 1 h (28 Nov 2026, Hobby plan): admin changes still show at once through the catalogue tag

/** "grocery, sweets and fast food" — the categories on sale, so the copy never promises a paused one. */
const listNames = (names: string[]) => { const n = names.length ? names : ["grocery"]; return n.length === 1 ? `${n[0]} and daily essentials` : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`; };
const capitalise = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const homeTitle = `${site.seoName} | Online Grocery Delivery in ${site.city}`;
const homeH1 = `Online grocery delivery in ${site.city}`;

/** Description states only what the shop offers today: payment wording follows the live settings. */
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getPublicSettings();
  const pay = paymentPhrase(settings);
  const cats = (await getCategories()).filter((c) => !c.parent_id).map((c) => c.name.toLowerCase());
  const homeDescription = `Order ${listNames(cats)} online in ${site.city}, Rajasthan with ${site.seoName}. Check delivery availability for your pincode and shop online.${pay ? ` ${pay}` : ""}`;
  return {
    title: { absolute: homeTitle },
    description: homeDescription,
    alternates: { canonical: "/" },
    openGraph: { type: "website", siteName: site.seoName, locale: "en_IN", url: "/", title: homeTitle, description: homeDescription, images: [{ url: "/og/merta-deal-share-3.jpg", width: 1200, height: 630, alt: `${site.seoName} — online grocery delivery in ${site.city}` }] },
  };
}

/** Business identity (shared with the service pages) and the site itself, for search engines. */
const homeJsonLd = (settings: Record<string, unknown>) => ({
  "@context": "https://schema.org",
  "@graph": [
    businessNode(settings),
    { "@type": "WebSite", "@id": `${site.url}/#website`, url: `${site.url}/`, name: site.seoName, alternateName: site.name, inLanguage: "en-IN", publisher: { "@id": `${site.url}/#organization` } },
  ],
});

/**
 * Homepage, shopping first: the category tabs band → banner → Deal Zone → the product rows → the
 * page's headline and local intro → service strip. One concurrent batch of queries;
 * each product appears once.
 */
export default async function HomePage() {
  const settings = await getPublicSettings();
  const essentials = Array.isArray(settings.home_essentials) ? (settings.home_essentials as string[]) : DEFAULT_ESSENTIALS;
  const welcomeCode = typeof settings.welcome_coupon_code === "string" && settings.welcome_coupon_code ? settings.welcome_coupon_code : "WELCOME50";
  const [home, tabs] = await Promise.all([getHomeData(essentials, welcomeCode), getCategoryTabs().catch(() => [])]);
  // If the tile query fails the rail still lists the lines, from the home feed's own category list.
  const railTabs = tabs.length ? tabs : home.categories.map((c) => ({ id: c.id, slug: c.slug, name: c.name, image: c.images[0] ?? null, color: c.color, count: 0, tiles: [] }));
  const num = (k: string, d: number) => { const v = Number(settings[k]); return Number.isFinite(v) && v > 0 ? v : d; };
  // Headline promise: the quick-commerce single figure (the settings minimum); the window stays in the order promise.
  const etaLabel = `${num("delivery_eta_min_minutes", 20)} min`;

  return (
    <div className="space-y-5 pt-2.5 sm:space-y-8 sm:pt-5">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(homeJsonLd(settings)) }} />
      {home.sections.length ? (
        <HomeBrowse
          tabs={railTabs}
          lead={<DealZone key="deals" deals={home.deals} />}
          items={home.sections.map((s, i) => ({ key: s.key, node: <ProductSection key={s.key} section={s} first={i === 0} /> }))}
          lines={home.lines.filter((l) => l.section.products.length).map((l) => ({ key: l.slug, title: l.section.title, count: l.section.products.length }))}
        />
      ) : (
        <>
          <EmptyState title="Stocking up" description="Products will appear here as soon as they are in stock." action={<Button href="/categories" variant="outline">Browse categories</Button>} compact />
        </>
      )}
      {/* The page's headline and what the shop is, under the shopping: the tabs, banner and offers lead. */}
      <section className="relative mx-4 overflow-hidden rounded-2xl border border-brand-100 bg-gradient-to-br from-[#f0f9f2] via-white to-[#fff8eb] px-5 py-5 flex flex-col gap-4 sm:mx-0 sm:flex-row sm:items-center sm:gap-8 sm:rounded-3xl sm:px-9 sm:py-7">
        <div className="relative min-w-0 max-w-2xl sm:flex-1">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-white/80 px-3 py-1 text-xs font-bold tracking-wide text-brand-800"><MapPin className="h-3.5 w-3.5" aria-hidden /> MADE FOR {site.city.toUpperCase()}</p>
          <h1 className="mt-3 max-w-xl font-display text-[22px] font-extrabold leading-[1.15] tracking-tight text-ink sm:text-[30px]">{homeH1}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-2">{capitalise(listNames(home.categories.map((c) => c.name.toLowerCase())))} delivered to your home in {site.city}, Rajasthan. Browse local essentials and place your order in a few simple steps.</p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Link href="/search" className="tap inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"><ShoppingBag className="h-4 w-4" aria-hidden />Start shopping<ArrowRight className="h-4 w-4" aria-hidden /></Link>
            <Link href="/categories" className="tap inline-flex min-h-11 items-center justify-center rounded-xl border border-line-2 bg-white/90 px-5 text-sm font-semibold text-ink transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700">Browse categories</Link>
          </div>
          <p className="mt-3 text-xs font-medium text-ink-3">{etaLabel} delivery target across {site.city}</p>
        </div>
        {/* The owner's picture (6 Dec 2026: a smiling customer taking a Merta Deal bag; the same as the sign-in popup and the link preview), on every screen.
            Shown whole in its own 3:2 shape, as in the sign-in popup (owner, 15 Dec 2026): the square box cut off the hand passing the bag.
            On phones (owner, 15 Dec 2026: "same photo on mobile home page too") it runs full width above the text. */}
        <div className="relative order-first aspect-[3/2] w-full shrink-0 overflow-hidden rounded-2xl shadow-card sm:order-none sm:w-[300px] lg:w-[420px]">
          <Image src="/brand/merta-deal-hero-3.jpg" alt={`A smiling customer receiving a Merta Deal grocery bag in ${site.city}`} fill quality={90} sizes="(max-width: 639px) 100vw, (max-width: 1023px) 300px, 420px" className="object-cover" />
        </div>
      </section>
      <CakeRequest />
      <ServiceStrip etaLabel={etaLabel} />
      <LocalIntro etaLabel={etaLabel} produce={home.categories.some((c) => c.slug === "fruits" || c.slug === "vegetables")} />
    </div>
  );
}
