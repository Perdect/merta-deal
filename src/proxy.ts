import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy-session";
import { riderHost } from "@/config/site";

/** The one public address. Production traffic on *.vercel.app is sent here permanently (308). */
const CANONICAL_HOST = (() => { try { return new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "").host; } catch { return ""; } })();

export async function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  // Consolidate duplicate hosts onto mertadeal.com so search engines index one copy. Preview
  // deployments keep their own URLs, and /api stays put so webhooks and in-flight calls never bounce.
  // Staff portals (admin, rider) and their sign-in stay reachable on vercel.app with no redirect;
  // they are noindex, so this doesn't create duplicate pages for search engines.
  const path = request.nextUrl.pathname;
  // The rider app's own host: it serves the rider pages (and the APIs and files they use) and nothing else.
  if (host === riderHost.name) {
    if (path === "/") return NextResponse.redirect(new URL("/rider", request.url), 307);
    if (!/^\/(rider|api|q|auth|offline\.html|rider\.webmanifest)(\/|$)/.test(path)) {
      return NextResponse.redirect(new URL(path + request.nextUrl.search, `https://${CANONICAL_HOST || "mertadeal.com"}`), 308);
    }
    return updateSession(request);
  }
  // Once the rider host is live, the rider pages move there (riders sign in there once).
  if (riderHost.live && /^\/rider(\/|$)/.test(path) && host !== riderHost.name && !host.endsWith(".vercel.app") && !host.startsWith("localhost")) {
    return NextResponse.redirect(new URL(path + request.nextUrl.search, `https://${riderHost.name}`), 307);
  }
  const staff = /^\/(admin|rider|login|forgot-password|api)(\/|$)/.test(path);
  if (process.env.VERCEL_ENV === "production" && CANONICAL_HOST && host !== CANONICAL_HOST && host.endsWith(".vercel.app") && !staff) {
    const url = new URL(request.nextUrl.pathname + request.nextUrl.search, `https://${CANONICAL_HOST}`);
    return NextResponse.redirect(url, 308);
  }
  return updateSession(request);
}

export const config = {
  matcher: [
    // Skip static assets, images, the service worker and manifest, and the routes whose answers the CDN keeps
    // for every visitor (/api/img, /api/search, /api/qr): they read nothing about the visitor, and a response
    // that is stored and handed to other people must never be one the session cookies are written on.
    "/((?!_next/static|_next/image|api/img|api/search|api/qr|\\.well-known|favicon.ico|icon.svg|icons/|vendor/|sw.js|manifest.webmanifest|robots.txt|sitemap.xml|app-start.html|splash/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
