import { NextResponse, type NextRequest } from "next/server";
import { getPublicSettings } from "@/lib/data/catalog";
import { searchAllProducts } from "@/lib/data/catalog";
import { getHomeData, DEFAULT_ESSENTIALS } from "@/lib/data/home";

export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9-]{1,60}$/;

/**
 * Every product of one line, fetched when a shopper picks it (26 Nov 2026: the home and the Categories
 * screen used to build all four lines into the page, which made the home 1.5 MB of HTML).
 *   ?line=<slug>      the home's list for that line (same order and same one-card-per-product rule as before,
 *                     read from the cached home data)
 *   ?category=<slug>  the Categories screen's list (`searchAllProducts`, most popular first)
 * Public and identical for everyone, outside the proxy (no cookies), so the CDN keeps it for a minute.
 */
export async function GET(req: NextRequest) {
  const line = req.nextUrl.searchParams.get("line");
  const category = req.nextUrl.searchParams.get("category");
  const cache = { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" };
  try {
    if (line && SLUG.test(line)) {
      const settings = await getPublicSettings();
      const essentials = Array.isArray(settings.home_essentials) ? (settings.home_essentials as string[]) : DEFAULT_ESSENTIALS;
      const welcome = typeof settings.welcome_coupon_code === "string" && settings.welcome_coupon_code ? settings.welcome_coupon_code : "WELCOME50";
      const home = await getHomeData(essentials, welcome);
      const found = home.lines.find((l) => l.slug === line);
      return NextResponse.json({ title: found?.section.title ?? null, items: found?.section.products ?? [], total: found?.section.products.length ?? 0 }, { headers: cache });
    }
    if (category && SLUG.test(category)) {
      const r = await searchAllProducts({ category, sort: "popular" });
      if (r.error) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
      return NextResponse.json({ items: r.items, total: r.total }, { headers: cache });
    }
    return NextResponse.json({ error: "line or category required" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
