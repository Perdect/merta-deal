"use client";
import * as React from "react";
import { Share2, ChevronRight, Link2 } from "lucide-react";
import { ProductImage } from "./product-image";
import { toast } from "@/components/ui/toast";
import { Modal } from "@/components/ui/overlay";
import { WhatsAppIcon } from "@/components/shared/whatsapp-icon";
import { cn, formatINR } from "@/lib/utils";


/** Share sheet: WhatsApp first (how Merta shares), then copy link, then the phone's own share menu. */
function useShare(name: string, price?: number) {
  const [open, setOpen] = React.useState(false);
  const [canNative, setCanNative] = React.useState(false);
  const url = () => window.location.href.split("#")[0];
  const text = () => `${name}${price != null ? ` – ${formatINR(price)}` : ""} on Merta Deal`;
  const show = () => { setCanNative(typeof navigator.share === "function"); setOpen(true); };
  const copy = async () => { try { await navigator.clipboard.writeText(url()); toast.success("Link copied"); setOpen(false); } catch { toast.error("Could not copy the link"); } };
  const native = async () => { setOpen(false); try { await navigator.share({ title: name, text: text(), url: url() }); } catch { /* dismissed */ } };
  const row = "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-semibold text-ink transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-600";
  const sheet = (
    <Modal open={open} onClose={() => setOpen(false)} title="Share product" size="sm">
      <div className="-mx-2 space-y-1 pb-1">
        <a href={open ? `https://wa.me/?text=${encodeURIComponent(`${text()}\n${url()}`)}` : "#"} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} className={row}>
          <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-[#25D366] text-white"><WhatsAppIcon className="h-[22px] w-[22px]" /></span>WhatsApp
        </a>
        <button type="button" onClick={copy} className={row}><span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-ink"><Link2 className="h-5 w-5" strokeWidth={1.75} /></span>Copy link</button>
        {canNative ? <button type="button" onClick={native} className={row}><span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-ink"><Share2 className="h-5 w-5" strokeWidth={1.75} /></span>More options</button> : null}
      </div>
    </Modal>
  );
  return { show, sheet };
}

/** Share icon: in the product info card (desktop) and the AppBar (phones/tablets). */
export function ShareButton({ name, price, className }: { name: string; price?: number; className?: string }) {
  const { show, sheet } = useShare(name, price);
  return <><button type="button" onClick={show} aria-label="Share" className={cn("flex h-11 w-11 items-center justify-center rounded-full border border-line bg-card text-ink hover:bg-surface-2", className)}><Share2 className="h-5 w-5" /></button>{sheet}</>;
}

/**
 * Edge-to-edge swipeable gallery on phones (Back / Share / Cart live in the page's AppBar), a plain
 * framed gallery with thumbnails on desktop.
 */
export function ProductHero({ images, name, brand, packSize, badge, dimmed, rail, sheet, children }: {
  images: string[]; name: string; brand?: string | null; packSize?: string | null; price: number; mrp: number;
  /** Keep the desktop thumbnail column for a single photo too: another size of this product has several, and the
   *  photo (and Add to Cart under it) must not change size when the shopper switches between them. */
  rail?: boolean;
  /** Drawn inside the product sheet (a dialog from md up): the photo is tied to the dialog's height, not the page's. */
  sheet?: boolean;
  /** Where "back" goes when the page was opened directly (no history). */
  backHref: string;
  /** Top-left corner of the photo: the saving, or that the product is out of stock. Never takes a tap. */
  badge?: React.ReactNode;
  /** Fade the photos (out of stock). */
  dimmed?: boolean;
  /** Overlay slot (top-right of the gallery). */
  children?: React.ReactNode;
}) {
  const scroller = React.useRef<HTMLDivElement>(null);
  const hero = React.useRef<HTMLDivElement>(null);
  const [active, setActive] = React.useState(0);
  const list = images.length ? images : [null];
  const withRail = list.length > 1 || Boolean(rail);
  // Other photos (another size was picked on the page): start again at the first one.
  const photos = images.join("|");
  React.useEffect(() => { if (scroller.current) scroller.current.scrollLeft = 0; }, [photos]);

  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    setActive(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
  };
  const goTo = (i: number) => scroller.current?.scrollTo({ left: i * scroller.current.clientWidth, behavior: "smooth" });

  return (
    <>
      {/* The thumbnail rail only exists with several photos; a lone photo takes the full width (unless `rail` keeps the column). */}
      <div className={cn(withRail && "md:grid md:grid-cols-[72px_1fr] md:gap-3")}>
        {withRail ? (
          <div className="hidden gap-2 md:order-1 md:flex md:flex-col">
            {list.map((src, i) => (
              <button key={i} type="button" onClick={() => goTo(i)} aria-label={`Image ${i + 1}`} aria-current={i === active} className={cn("h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-white transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 motion-reduce:transition-none", i === active ? "border-brand-600" : "border-line hover:border-line-2")}>
                <ProductImage image={src} brand={brand} productName={name} className="h-full w-full" sizes="64px" />
              </button>
            ))}
          </div>
        ) : null}
        <div ref={hero} className="relative md:order-2">
          <div ref={scroller} onScroll={onScroll} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden bg-white md:rounded-2xl md:border md:border-line">
            {list.map((src, i) => (
              <div key={i} className="w-full shrink-0 snap-center">
                {/* Square, except on a short desktop screen: there the product page keeps this column stuck under
                    the top bar, so the photo gives up height (16 px above it, Add to Cart and its caption below,
                    16 px to spare = 116 px) rather than push Add to Cart off the screen. From lg up the breadcrumb
                    sits above the column until the page is scrolled (40 px more), so Add to Cart is on screen
                    when the page opens as well. The picture is contained, so it is never cropped. Same condition
                    as the sticky column in `p/[slug]/page.tsx`. */}
                <ProductImage image={src} brand={brand} productName={name} packSize={packSize} className={cn("aspect-square w-full", sheet ? "md:[@media(min-height:480px)]:max-h-[calc(min(92dvh,900px)-140px)]" : "md:[@media(min-height:480px)]:max-h-[calc(100dvh-var(--header-h,69px)-116px)] lg:[@media(min-height:480px)]:max-h-[calc(100dvh-var(--header-h,69px)-156px)]", dimmed && "opacity-60")} rounded="rounded-none" sizes="(max-width: 768px) 100vw, 560px" priority={i === 0} />
              </div>
            ))}
          </div>
          {list.length > 1 ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-10 flex justify-center gap-1.5 md:hidden">
              {list.map((_, i) => <span key={i} className={cn("h-1.5 rounded-full transition-all duration-200 motion-reduce:transition-none", i === active ? "w-4 bg-brand-700" : "w-1.5 bg-ink/25")} />)}
            </div>
          ) : null}
          {list.length > 1 ? <button type="button" onClick={() => goTo((active + 1) % list.length)} aria-label="Next image" className="absolute bottom-4 right-4 hidden h-10 w-10 items-center justify-center rounded-full border border-line bg-card text-ink shadow-card hover:bg-surface-2 md:flex"><ChevronRight className="h-5 w-5" /></button> : null}
          {badge ? <div className="pointer-events-none absolute left-3 top-3 md:left-4 md:top-4">{badge}</div> : null}
          {children ? <div className="absolute bottom-9 right-3 md:bottom-auto md:top-3">{children}</div> : null}
        </div>
      </div>
    </>
  );
}
