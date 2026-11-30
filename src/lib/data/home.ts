import { cache } from "react";
import { createPublicClient } from "@/lib/supabase/public";
import { unstable_cache } from "next/cache";
import { CATALOGUE_TAG } from "@/lib/data/catalog";
import type { ProductCard } from "@/types/app";

/** Launch staples shown first under "Everyday essentials". Override with the `home_essentials` setting (JSON array of slugs). */
export const DEFAULT_ESSENTIALS = [
  "potato-aloo-1-kg", "onion-pyaz-1-kg", "tomato-tamatar-1-kg", "banana-kela-1-dozen",
  "aashirvaad-shudh-chakki-atta-5-kg", "tata-sampann-toor-dal-arhar-1-kg", "fortune-sunlite-refined-sunflower-oil-1-l", "fortune-everyday-basmati-rice-1-kg",
];
/** Transparent cut-outs used to compose each category tile (falls back to the category's best sellers). */
const TILE_PRODUCTS: Record<string, string[]> = {
  grocery: ["aashirvaad-shudh-chakki-atta-5-kg", "fortune-sunlite-refined-sunflower-oil-1-l"],
  fruits: ["banana-kela-1-dozen", "pomegranate-anar-500-g"],
  vegetables: ["onion-pyaz-1-kg", "potato-aloo-1-kg"],
};
const SECTION_SIZE = 6;

/** `cover` = the category's own image (set in admin), shown alone; otherwise two product cut-outs. */
export type HomeCategory = { id: string; name: string; slug: string; color: string | null; images: string[]; cover: boolean };
export type WelcomeOffer = { code: string; title: string; discount: number; isPercent: boolean; minOrder: number; maxDiscount: number | null; expiresAt: string | null };
export type HomeSection = { key: string; title: string; href: string | null; products: ProductCard[] };
/**
 * Products selling below their MRP right now, one group per line of the shop.
 * `pct` is the biggest saving in the group and `images` are that group's own best-priced products, so a
 * deal tile can only ever say what a customer will find when they tap it.
 */
export type DealGroup = { key: string; name: string; href: string; pct: number; count: number; images: string[]; color: string | null; /** The line's own picture (Admin → Categories), drawn large on its tile. */ picture: string | null };
/**
 * One tile of the home's "Late Night" block: a craving, the photos of products that answer it, and the
 * search it opens. Built from the live catalogue, so a tile exists only while something in it can be ordered.
 */
export type NightTile = { key: string; label: string; href: string; images: string[]; count: number };
/** Everything one line of the shop sells, for the home's category chips: no row limit and no "See all". */
export type HomeLine = { slug: string; section: HomeSection };
export type HomeData = { categories: HomeCategory[]; sections: HomeSection[]; lines: HomeLine[]; offers: WelcomeOffer[]; deals: DealGroup[]; night: NightTile[] };
/**
 * What the Late Night block offers. The catalogue has no shelves under its four lines, so each tile is a
 * search: `q` is the word the tile opens (`/search?q=…`, kept inside `line` when that line exists) and
 * `match` picks the same products out of the home feed for the tile's photos. Wording and order only: a tile
 * with nothing sellable that has a photo is left out, and the block itself needs at least three tiles.
 * Search is looser than `match` (it also reads brand and category), so a tile never states a product count.
 */
const NIGHT_GROUPS: { key: string; label: string; q: string; line?: string; match: RegExp }[] = [
  { key: "namkeen", label: "Namkeen", q: "namkeen", line: "snacks", match: /namkeen/i },
  { key: "chips", label: "Chips", q: "chips", line: "snacks", match: /chips/i },
  { key: "cold-drinks", label: "Cold Drinks", q: "drink", line: "snacks", match: /drink/i },
  { key: "chocolates", label: "Chocolates", q: "chocolate", line: "snacks", match: /chocolate/i },
  { key: "noodles", label: "Instant Noodles", q: "noodles", line: "snacks", match: /noodles/i },
  { key: "coffee", label: "Coffee", q: "coffee", match: /coffee/i },
];
/** A saving smaller than this is not called a deal. */
const DEAL_MIN_PCT = 5;

/**
 * Everything the homepage needs in one concurrent batch: top-level categories, the sellable catalogue
 * (small at launch — one query, ranked by popularity), and the welcome coupon if it is live.
 * Each product appears in at most one section, so a small catalogue never looks repetitive.
 */
const cachedHomeData = unstable_cache(async (essentialSlugs: string[], welcomeCode: string): Promise<HomeData> => {
  const supabase = createPublicClient();
  const nowIso = new Date().toISOString();
  const [cats, cards, coupon] = await Promise.all([
    supabase.from("categories").select("id, name, slug, color, image_url, parent_id, sort_order").eq("is_active", true).order("sort_order"),
    supabase.from("v_product_cards").select("*").not("inventory_id", "is", null).order("popularity_score", { ascending: false }).limit(400),
    // Every live coupon (the welcome code is shown first).
    supabase.from("coupons").select("code, title, type, value, min_order_amount, max_discount, expires_at, usage_limit, used_count")
      .eq("is_active", true).lte("starts_at", nowIso).order("min_order_amount").limit(10),
  ]);

  const allCats = cats.data ?? [];
  const top = allCats.filter((c) => !c.parent_id);
  // Climb to the top-level line a product belongs to, however deep its category sits, so a product
  // filed under a sub-sub-category still appears in its parent line's row instead of silently nowhere.
  const parentOf = new Map(allCats.map((c) => [c.id, c.parent_id]));
  const topOf = new Map<string, string>();
  for (const c of allCats) {
    let id = c.id;
    for (let hop = 0; hop < 8; hop++) { const up = parentOf.get(id); if (!up) break; id = up; }
    topOf.set(c.id, id);
  }
  const products = (cards.data ?? []) as unknown as ProductCard[];
  const bySlug = new Map(products.map((p) => [p.slug, p]));
  const sellable = (p: ProductCard | undefined): p is ProductCard => Boolean(p && p.stock_status !== "out_of_stock");
  const topSlugOf = (p: ProductCard) => top.find((c) => c.id === topOf.get(p.category_id))?.slug;

  const categories: HomeCategory[] = top.map((c) => {
    const curated = (TILE_PRODUCTS[c.slug] ?? []).map((s) => bySlug.get(s)?.image_url).filter(Boolean) as string[];
    const fallback = products.filter((p) => topSlugOf(p) === c.slug && p.image_url).map((p) => p.image_url as string);
    if (c.image_url) return { id: c.id, name: c.name, slug: c.slug, color: c.color, images: [c.image_url], cover: true };
    return { id: c.id, name: c.name, slug: c.slug, color: c.color, images: [...new Set([...curated, ...fallback])].slice(0, 2), cover: false };
  });

  // Pack-size variants share a name (Atta 5 kg / 10 kg), so de-duplicate by name, not only by id.
  const used = new Set<string>();
  const take = (list: ProductCard[]) => {
    const out: ProductCard[] = [];
    for (const p of list) {
      if (out.length >= SECTION_SIZE) break;
      const key = p.name.trim().toLowerCase();
      if (!used.has(key)) { out.push(p); used.add(key); }
    }
    return out;
  };
  const essentials = take([...essentialSlugs.map((s) => bySlug.get(s)).filter(sellable), ...products.filter((p) => sellable(p) && p.image_url)]);
  const inTop = (slug: string) => products.filter((p) => sellable(p) && topSlugOf(p) === slug).sort((a, b) => Number(Boolean(b.image_url)) - Number(Boolean(a.image_url)));
  const sections: HomeSection[] = [
    { key: "essentials", title: "Everyday essentials", href: null, products: essentials },
    // Every other live top-level category gets its own row in catalogue order (Snacks, Sweets, and
    // Fruits / Vegetables if they are brought back), so a new line shows up here without a code change.
    ...top.filter((c) => c.slug !== "grocery").map((c) => ({
      key: c.slug, title: c.slug === "vegetables" ? "Fresh vegetables" : c.slug === "fruits" ? "Fresh fruits" : c.name, href: `/c/${c.slug}`, products: take(inTop(c.slug)),
    })),
    { key: "grocery", title: "Grocery essentials", href: "/c/grocery", products: take(inTop("grocery")) },
  ].filter((s) => s.products.length);

  // A chosen chip shows the whole line: what can be ordered first (photos before plain tiles), then what is
  // sold out, one card per product name (sizes of the same product are picked on the card).
  const lines: HomeLine[] = top.map((c) => {
    const all = products.filter((p) => topSlugOf(p) === c.slug)
      .sort((a, b) => Number(sellable(b)) - Number(sellable(a)) || Number(Boolean(b.image_url)) - Number(Boolean(a.image_url)));
    const seen = new Set<string>();
    const list = all.filter((p) => { const k = p.name.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
    return { slug: c.slug, section: { key: `line-${c.slug}`, title: c.name, href: null, products: list } };
  });

  const offers: WelcomeOffer[] = (coupon.data ?? [])
    .filter((k) => (!k.expires_at || k.expires_at > nowIso) && (k.usage_limit == null || (k.used_count ?? 0) < k.usage_limit))
    .map((k) => ({ code: k.code, title: k.title, discount: Number(k.value), isPercent: k.type === "percentage", minOrder: Number(k.min_order_amount ?? 0), maxDiscount: k.max_discount == null ? null : Number(k.max_discount), expiresAt: k.expires_at }))
    .sort((a, b) => Number(b.code === welcomeCode) - Number(a.code === welcomeCode));

  const onDeal = products.filter((p) => sellable(p) && Number(p.discount_pct ?? 0) >= DEAL_MIN_PCT).sort((a, b) => Number(b.discount_pct) - Number(a.discount_pct));
  const dealGroup = (key: string, name: string, href: string, color: string | null, picture: string | null, list: ProductCard[]): DealGroup | null => list.length
    ? { key, name, href, color, picture, pct: Math.round(Number(list[0].discount_pct)), count: list.length, images: [...new Set(list.map((p) => p.image_url).filter(Boolean) as string[])].slice(0, 3) }
    : null;
  // A Deal Zone tile opens its line sorted by the biggest discount, with no filter switched on (owner 30 Nov
  // 2026: "Filters 2" appearing by itself on the category looked like a fault).
  const dealQuery = "sort=discount";
  const deals = top.map((c) => dealGroup(c.slug, c.name, `/c/${c.slug}?${dealQuery}`, c.color, c.image_url, onDeal.filter((p) => topSlugOf(p) === c.slug)))
    .filter((d): d is DealGroup => d !== null);

  const night: NightTile[] = NIGHT_GROUPS.map((g) => {
    const line = g.line && top.some((c) => c.slug === g.line) ? g.line : undefined;
    const list = products.filter((p) => sellable(p) && g.match.test(p.name) && (!line || topSlugOf(p) === line));
    // One photo per product name: sizes of the same product share a picture.
    const seen = new Set<string>();
    const images = list.filter((p) => p.image_url && !seen.has(p.name.trim().toLowerCase()) && seen.add(p.name.trim().toLowerCase())).map((p) => p.image_url as string);
    return { key: g.key, label: g.label, href: `/search?q=${encodeURIComponent(g.q)}${line ? `&category=${line}` : ""}`, images: [...new Set(images)].slice(0, 2), count: list.length };
  }).filter((t) => t.images.length > 0);

  return { categories, sections, lines, offers, deals, night };
}, ["home-data"], { tags: [CATALOGUE_TAG, "coupons"], revalidate: 3600 });
/** Served from the data cache for a minute: the home screen is the same for every visitor. */
export const getHomeData = cache((essentialSlugs: string[], welcomeCode: string) => cachedHomeData(essentialSlugs, welcomeCode));
