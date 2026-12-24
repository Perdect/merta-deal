"use client";
import * as React from "react";
import { usePathname, useRouter, useSelectedLayoutSegment } from "next/navigation";
import { chromeFor, type Chrome } from "@/lib/page-chrome";

/**
 * The path of the page on screen, for everything the shop frame decides by page (which bars show, which tab is
 * lit). It is the address, except while a product is open as a sheet over a page (`ProductSheet`): the address
 * is then the product's, but the page is still the one underneath, and its bars must not change behind the sheet.
 * Only for components the shop layout renders itself (it reads that layout's `@modal` slot); elsewhere it is
 * simply the address.
 */
export function useShopPath() {
  const pathname = usePathname();
  const slot = useSelectedLayoutSegment("modal");
  const sheet = slot !== null && pathname.startsWith("/p/");
  const [page, setPage] = React.useState(pathname);
  if (!sheet && page !== pathname) setPage(pathname);
  return sheet ? page : pathname;
}

/**
 * One piece of the site chrome (header, footer, cart bar, bottom tabs), shown or stepped aside per
 * page type on phones/tablets (see chromeFor). Desktop keeps it. `display: contents` keeps sticky
 * and fixed children behaving exactly as if unwrapped.
 */
export function ChromePart({ part, children }: { part: keyof Chrome; children: React.ReactNode }) {
  const show = chromeFor(useShopPath())[part];
  // The bottom tabs only exist below md; everything else switches below lg.
  return <div className={show ? "contents" : part === "bottomNav" ? "contents max-md:hidden" : "contents max-lg:hidden"}>{children}</div>;
}

/** Bottom padding for the docked tabs when the page has no footer to carry it (phones only). */
export function NavSpacer() {
  const c = chromeFor(useShopPath());
  if (!c.bottomNav || c.footer) return null;
  return <div aria-hidden className="md:hidden" style={{ height: "calc(var(--bottom-nav-h) + var(--safe-bottom) + 12px)" }} />;
}

/**
 * Room at the very end of a product page for its floating Add to Cart bar (phones only; from md up the
 * bar sits in the page). The footer comes after the page, so padding inside the page only left a gap
 * above the footer while the bar still covered the footer's last links at the end of the scroll.
 * 88 px = the bar at its tallest (quantity stepper with its caption, 86 px) plus its 8 px lift above the
 * tabs and 8 px of air, less the 16 px the footer already keeps clear of the tabs.
 */
export function BuyBarSpacer() {
  if (!useShopPath().startsWith("/p/")) return null;
  return <div aria-hidden className="h-22 bg-card md:hidden" />;
}

/* In-app history, so Back returns to the previous screen (with its scroll position) when there is
   one, and goes to a sensible page when a link was opened directly. */
const stack: string[] = [];

/** Records client-side navigations; rendered once by the shop layout. */
export function NavHistory() {
  const pathname = usePathname();
  React.useEffect(() => {
    if (stack.length > 1 && stack[stack.length - 2] === pathname) stack.pop(); // went back
    else if (stack[stack.length - 1] !== pathname) stack.push(pathname);
  }, [pathname]);
  return null;
}

/** A page that swaps its own address in place (`history.replaceState`: another size on the product page) names the
 *  new path here first, so the swap is not counted as one more screen (Back would then go nowhere on a page opened directly). */
export function replacedPath(path: string) { if (stack.length) stack[stack.length - 1] = path; }

export function useSmartBack(fallback: string) {
  const router = useRouter();
  return React.useCallback(() => {
    if (stack.length > 1) router.back();
    else router.push(fallback);
  }, [router, fallback]);
}
