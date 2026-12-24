"use client";
import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { X } from "lucide-react";
import { Skeleton } from "@/components/ui/states";
import { cn } from "@/lib/utils";

/**
 * A product opened from inside the app is a sheet over the screen the shopper was on (a listing, the home, the
 * cart, search), not a page of its own: the list stays where it was underneath, and closing the sheet (the
 * round button, a drag on the handle, the dimmed area, Escape, or the phone's Back) returns to it at the same
 * place. The address is still the product's own (`/p/<slug>`), so a shared link or a reload opens the full page.
 *
 * How: the shop layout has a `@modal` slot, and `@modal/(.)p/[slug]` intercepts in-app navigations to a
 * product. This shell is that slot's layout, so it stays mounted while one product in the sheet replaces
 * another. The router keeps a slot's last content when the shopper moves on to a page with no sheet (a link
 * inside the sheet), which is why the shell draws nothing unless the address is a product's.
 *
 * The page behind is not pinned (`useScrollLock`): it never moves, so there is nothing to put back when the
 * sheet closes. The sheet's own scroller keeps the scroll to itself.
 */
export function ProductSheet({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const showing = pathname.startsWith("/p/");
  const panel = React.useRef<HTMLDivElement>(null);
  const close = React.useCallback(() => router.back(), [router]);

  // Escape closes the sheet, unless a dialog opened from it (share, sizes, the cart) is on top: that one takes it.
  React.useEffect(() => {
    if (!showing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelectorAll('[role="dialog"]').length > 1) return;
      e.preventDefault(); close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showing, close]);

  // The page behind stays exactly where it was. A product opened from inside the sheet (or from the cart over
  // it) is a navigation, and the router scrolls the window to the top for one; this runs after it, before paint.
  const pageY = React.useRef<number | null>(null);
  React.useLayoutEffect(() => {
    if (!showing) { pageY.current = null; return; }
    if (pageY.current === null) { pageY.current = window.scrollY; return; }
    // Not while a dialog has the page pinned (the window then reads 0 and cannot be scrolled).
    if (window.scrollY !== pageY.current && !document.documentElement.classList.contains("md-scroll-lock")) window.scrollTo({ top: pageY.current, behavior: "instant" as ScrollBehavior });
  }, [showing, pathname]);

  // Keyboard and screen-reader focus moves into the sheet when it opens.
  React.useEffect(() => { if (showing) panel.current?.focus({ preventScroll: true }); }, [showing]);

  // A drag that did not close the sheet, or Back to the product before this one: the panel is back in place.
  React.useEffect(() => { panel.current?.style.removeProperty("transform"); panel.current?.style.removeProperty("transition"); }, [pathname]);

  /* Drag the handle down to close (phones). Only the handle row takes the drag, so the photos still swipe
     sideways and the sheet still scrolls. */
  const drag = React.useRef<{ y: number; dy: number } | null>(null);
  const onDown = (e: React.PointerEvent) => { drag.current = { y: e.clientY, dy: 0 }; e.currentTarget.setPointerCapture(e.pointerId); if (panel.current) panel.current.style.transition = "none"; };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || !panel.current) return;
    drag.current.dy = Math.max(0, e.clientY - drag.current.y);
    panel.current.style.transform = `translateY(${drag.current.dy}px)`;
  };
  const onUp = () => {
    const d = drag.current; drag.current = null;
    if (!d || !panel.current) return;
    if (d.dy > 90) { close(); return; }
    panel.current.style.transition = "transform 0.2s ease-out";
    panel.current.style.transform = "";
  };

  /* Another product opened from inside the sheet (similar products, more from the brand) takes this one's
     place in the history instead of adding a step: the sheet is always one step, so Close, the handle and the
     phone's Back all return to the list in one go. A new tab / window is left to the browser, and the size
     chips to the product itself (they switch in place). */
  const swapProduct = (e: React.MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href^="/p/"]') : null;
    if (!a || a.target === "_blank" || a.closest('[role="radiogroup"]')) return;
    const to = new URL(a.href);
    if (to.origin !== window.location.origin || to.pathname === window.location.pathname) return;
    e.preventDefault();
    router.replace(to.pathname + to.search, { scroll: false });
  };

  if (!showing) return null;
  const round = "flex h-10 w-10 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600";
  return (
    // Under the app's own dialogs (z-60: cart, share, sizes, sign-in), over everything of the page (tabs and bars are z-40).
    <div className="fixed inset-0 z-[45]">
      <div aria-hidden onClick={close} className="absolute inset-0 bg-black/55 motion-safe:animate-fade-in" />
      {/* Phones: the close button floats above the sheet, as the delivery apps do. */}
      <button type="button" onClick={close} aria-label="Close" className={cn(round, "absolute left-1/2 -translate-x-1/2 bg-ink text-white shadow-float motion-safe:animate-fade-in md:hidden")} style={{ top: "calc(env(safe-area-inset-top, 0px) + 6px)" }}>
        <X className="h-5 w-5" strokeWidth={2.25} aria-hidden />
      </button>
      <div ref={panel} role="dialog" aria-modal="true" aria-label="Product details" tabIndex={-1}
        className="absolute inset-x-0 bottom-0 top-[calc(env(safe-area-inset-top,0px)+54px)] flex flex-col overflow-hidden rounded-t-[24px] bg-surface shadow-sheet outline-none max-md:motion-safe:animate-sheet-up md:inset-auto md:left-1/2 md:top-1/2 md:h-[min(92dvh,900px)] md:w-[min(1040px,calc(100vw-48px))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:shadow-float md:motion-safe:animate-fade-in">
        {/* The handle: its own row above the photo (white, like the photo's ground), so it never sits on the text once the sheet is scrolled. */}
        <div onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} className="flex h-6 shrink-0 touch-none items-center justify-center bg-white md:hidden">
          <span aria-hidden className="h-1.5 w-11 rounded-full bg-ink/20" />
        </div>
        {/* From md up the dialog has its own top row, so the button never sits on the product's own controls. */}
        <div className="hidden shrink-0 justify-end px-3 pt-3 md:flex">
          <button type="button" onClick={close} aria-label="Close" className={cn(round, "border border-line bg-card text-ink hover:bg-surface-2")}>
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {/* Room at the end for the docked Add to Cart bar (phones); from md up the bar is part of the content. */}
        <div data-product-sheet-scroll="" onClickCapture={swapProduct} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(var(--safe-bottom)+104px)] md:px-6 md:pb-6 md:pt-2">
          {children}
        </div>
      </div>
    </div>
  );
}

/* What the tapped card already showed (its name and photo), so the sheet opens with them while the rest loads.
   Read from the card at the tap: nothing extra is sent with every card for it. */
let peek: { path: string; name: string | null; image: string | null } | null = null;

/** Notes the card behind a tap on any product link. Rendered once by the shop layout. */
export function ProductPeek() {
  React.useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href^="/p/"]') : null;
      if (!a) return;
      const card = a.closest("article");
      const img = card?.querySelector("img");
      peek = { path: new URL(a.href).pathname, name: a.getAttribute("aria-label") ?? card?.querySelector("a[aria-label]")?.getAttribute("aria-label") ?? null, image: img?.currentSrc || img?.src || null };
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}

/** The sheet while a product loads: the card's own photo and name when it was opened from a card, in the layout the product takes. */
export function ProductSheetLoading() {
  const pathname = usePathname();
  const [seen] = React.useState(() => (peek && peek.path === pathname ? peek : null));
  const ref = React.useRef<HTMLDivElement>(null);
  // A product opened from inside the sheet starts at its top.
  React.useEffect(() => { ref.current?.closest("[data-product-sheet-scroll]")?.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }); }, []);
  return (
    <div ref={ref} role="status" aria-label="Loading product">
      <div className="md:grid md:grid-cols-[1.05fr_1fr] md:items-start md:gap-8">
        <div className="relative aspect-square w-full bg-white md:rounded-2xl md:border md:border-line">
          {seen?.image
            // The card's own picture, already on the phone: the sharp one replaces it with the product.
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={seen.image} alt="" className="absolute inset-0 h-full w-full object-contain p-6" />
            : <Skeleton className="absolute inset-0 rounded-none bg-white md:rounded-2xl" />}
        </div>
        <div className="min-w-0">
          <div className="relative -mt-6 rounded-t-[28px] bg-card px-4 pb-5 pt-5 md:mt-0 md:rounded-2xl md:border md:border-line md:p-6">
            <Skeleton className="h-4 w-16" />
            {seen?.name ? <p className="mt-2 font-display text-[22px] font-bold leading-tight text-ink md:text-2xl">{seen.name}</p> : <Skeleton className="mt-3 h-6 w-4/5" />}
            <Skeleton className="mt-2 h-4 w-1/3" />
            <Skeleton className="mt-4 h-7 w-24 rounded-md" />
            <Skeleton className="mt-5 h-8 w-28" />
            <Skeleton className="mt-2 h-4 w-40" />
          </div>
          <div className="mt-4 space-y-4 px-4 sm:px-0">
            <Skeleton className="h-32 w-full rounded-2xl" />
            <Skeleton className="h-40 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** A product that cannot be shown in the sheet (removed since the list was drawn, or a read that failed). */
export function ProductSheetNotice({ title, children, onRetry }: { title: string; children: React.ReactNode; onRetry?: () => void }) {
  const router = useRouter();
  const button = "tap inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold";
  return (
    <div className="flex min-h-[50dvh] flex-col items-center justify-center px-6 pt-10 text-center">
      <p className="font-display text-lg font-bold text-ink">{title}</p>
      <p className="mt-1 text-sm text-ink-2">{children}</p>
      <div className="mt-4 flex gap-2">
        {onRetry ? <button type="button" onClick={onRetry} className={cn(button, "bg-brand-700 text-white")}>Try again</button> : null}
        <button type="button" onClick={() => router.back()} className={cn(button, "border border-line-2 text-brand-700")}>Go back</button>
      </div>
    </div>
  );
}
