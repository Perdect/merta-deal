"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy, MapPin, Package, Bike, Home, Wallet, BadgePercent, ShoppingBag } from "lucide-react";
import { ProductImage } from "@/components/shop/product-image";
import { cn, formatINR, formatTime } from "@/lib/utils";
import type { PaymentMethod } from "@/types/app";

export type PlacedItem = { name: string; image_url: string | null; quantity: number };

const AUTO_MS = 6500;

/**
 * Full-screen confirmation shown once, right after checkout, styled like a delivery app's "order placed"
 * moment: a green top with an animated tick and a short confetti burst, the minutes to arrival counted
 * from the order's own promised time (and the clock time under it), and the order number with Copy; then
 * a white card with where the order stands (four steps), what is in it (photos, count, total, a "You
 * saved" chip only for a real saving), where it goes and how it is paid. "Track order" fills up and
 * opens the tracking screen by itself; touching the card stops that so it can be read. Every line is
 * real order data; a figure that is missing (no promised time yet) is left out, never guessed. The
 * `?placed=1` flag is dropped from the address so a reload does not replay it.
 */
export function OrderPlacedSplash({ orderId, orderNumber, confirmed, label, addressLine, promisedAt, total, paymentMethod, paid, items, itemCount, savings }: {
  orderId: string; orderNumber?: string | null; confirmed: boolean; label: string | null; addressLine: string;
  promisedAt: string | null; total: number; paymentMethod: PaymentMethod; paid: boolean;
  items: PlacedItem[]; itemCount: number; /** Item discount + coupon, from the order row. 0 = no chip. */ savings: number;
}) {
  const [phase, setPhase] = React.useState<"in" | "out" | "gone">("in");
  const [auto, setAuto] = React.useState(true);
  const [copied, setCopied] = React.useState(false);
  const [now, setNow] = React.useState<number | null>(null);
  const dismiss = React.useCallback(() => setPhase((p) => (p === "in" ? "out" : p)), []);

  React.useEffect(() => {
    // The flag has done its job: the purchase event fired and this screen is up.
    if (typeof window !== "undefined" && window.location.search.includes("placed=1")) window.history.replaceState(window.history.state, "", `/orders/${orderId}`);
  }, [orderId]);
  React.useEffect(() => {
    if (!auto) return;
    const hold = setTimeout(dismiss, AUTO_MS);
    return () => clearTimeout(hold);
  }, [auto, dismiss]);
  React.useEffect(() => {
    if (phase !== "out") return;
    const t = setTimeout(() => setPhase("gone"), 320);
    return () => clearTimeout(t);
  }, [phase]);
  // Minutes to arrival, from the browser clock (first value after mount, then every 20 s).
  React.useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 20_000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, []);

  if (phase === "gone") return null;
  const mins = promisedAt && now !== null ? Math.max(1, Math.round((new Date(promisedAt).getTime() - now) / 60_000)) : null;
  const cod = paymentMethod === "cod";
  const stop = () => setAuto(false);
  const copy = async () => {
    stop();
    try { await navigator.clipboard.writeText(orderNumber ?? ""); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard refused: nothing to say */ }
  };
  const shown = items.slice(0, 4);
  const more = Math.max(0, items.length - shown.length);

  return (
    <div role="status" aria-live="polite"
      className={cn("fixed inset-0 z-[80] flex flex-col overflow-y-auto bg-brand-700 text-white", phase === "out" && "opacity-0 transition-opacity duration-300")}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[70%] bg-[radial-gradient(120%_80%_at_50%_0%,rgb(255_255_255/0.16),transparent_60%)]" aria-hidden />
      <button type="button" onClick={dismiss} aria-label="Skip to tracking"
        className="tap absolute right-4 z-10 rounded-full bg-white/15 px-4 py-1.5 text-xs font-bold text-white backdrop-blur-sm"
        style={{ top: "calc(var(--safe-top) + 12px)" }}>Skip</button>

      {/* Top: the moment */}
      <div className="relative flex shrink-0 flex-col items-center px-6 pb-5 text-center" style={{ paddingTop: "calc(var(--safe-top) + 36px)" }}>
        <span className="relative flex h-20 w-20 items-center justify-center" aria-hidden>
          <Confetti />
          <span className="relative flex h-20 w-20 items-center justify-center rounded-full bg-white text-brand-700 shadow-[0_14px_40px_rgb(0_0_0/0.28)] animate-tick-pop">
            <span className="absolute inset-0 rounded-full bg-white/60 animate-tick-ring" />
            <svg viewBox="0 0 24 24" className="relative h-10 w-10" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="5 12.5 10 17.5 19 7.5" pathLength={1} className="animate-tick-draw" style={{ strokeDasharray: 1, strokeDashoffset: 1 }} />
            </svg>
          </span>
        </span>
        <h1 className="mt-4 font-display text-[26px] font-extrabold leading-tight animate-rise" style={{ animationDelay: "0.3s" }}>
          {confirmed ? "Order confirmed!" : "Order placed!"}
        </h1>
        {mins !== null && confirmed ? (
          <div className="mt-2 animate-rise" style={{ animationDelay: "0.4s" }}>
            <p className="text-sm font-medium text-white/75">Arriving in</p>
            <p className="font-display text-[40px] font-extrabold leading-none tabular">{mins}<span className="ml-1 text-2xl font-bold">min</span></p>
            <p className="mt-1 text-xs font-semibold text-white/70">by {formatTime(promisedAt!)}</p>
          </div>
        ) : (
          <p className="mt-2 max-w-[18rem] text-sm text-white/80 animate-rise" style={{ animationDelay: "0.4s" }}>
            {confirmed ? "We are packing it now. Thank you for shopping local." : "We will confirm it as soon as your payment is received."}
          </p>
        )}
        {orderNumber ? (
          <button type="button" onClick={copy} className="tap mt-3 inline-flex items-center gap-2 rounded-full bg-white/15 py-1.5 pl-4 pr-3 text-xs font-bold tracking-wide text-white animate-rise" style={{ animationDelay: "0.5s" }} aria-label={`Order ${orderNumber}, copy`}>
            Order #{orderNumber}
            {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5 opacity-80" aria-hidden />}
            <span className="sr-only" aria-live="polite">{copied ? "Copied" : ""}</span>
          </button>
        ) : null}
      </div>

      {/* The card: where it stands, what is in it, where it goes, how it is paid */}
      <div onPointerDown={stop}
        className="relative mx-auto mt-auto w-full max-w-md rounded-t-[28px] bg-surface-2 text-ink shadow-[0_-12px_40px_rgb(0_0_0/0.22)] animate-slide-up sm:mb-6 sm:rounded-[28px]"
        style={{ animationDelay: "0.25s", paddingBottom: "calc(var(--safe-bottom) + 10px)" }}>
        <div className="mx-auto mb-1 mt-2.5 h-1 w-10 rounded-full bg-line-2" aria-hidden />
        <div className="space-y-2.5 px-4 pt-2">
          <Steps confirmed={confirmed} />

          {itemCount > 0 ? (
            <section className="flex items-center gap-3 rounded-2xl bg-card p-3.5 shadow-card">
              <div className="flex shrink-0 -space-x-3">
                {shown.length ? shown.map((it, i) => (
                  <span key={`${it.name}-${i}`} className="relative h-11 w-11 overflow-hidden rounded-xl border-2 border-card bg-white shadow-sm" style={{ zIndex: 10 - i }}>
                    <ProductImage image={it.image_url} productName={it.name} sizes="44px" className="h-full w-full" rounded="rounded-none" />
                  </span>
                )) : <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><ShoppingBag className="h-5 w-5" aria-hidden /></span>}
                {more > 0 ? <span className="relative flex h-11 w-11 items-center justify-center rounded-xl border-2 border-card bg-surface-2 text-xs font-bold text-ink-2">+{more}</span> : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline justify-between gap-2 text-[15px] font-bold text-ink"><span>{itemCount} {itemCount === 1 ? "item" : "items"}</span><span className="tabular">{formatINR(total)}</span></p>
                {savings > 0 ? <p className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-xs font-bold text-success"><BadgePercent className="h-3.5 w-3.5" aria-hidden />You saved {formatINR(savings)}</p> : <p className="mt-0.5 truncate text-xs text-ink-3">{shown.map((i) => i.name).join(", ")}</p>}
              </div>
            </section>
          ) : null}

          <section className="divide-y divide-line rounded-2xl bg-card shadow-card">
            <Row icon={<MapPin className="h-4.5 w-4.5" aria-hidden />} title={label ? `Delivering to ${label}` : "Delivering to"} body={addressLine} />
            <Row icon={<Wallet className="h-4.5 w-4.5" aria-hidden />}
              title={cod ? "Pay on delivery" : paid ? "Paid" : "Payment"}
              body={cod ? `Keep ${formatINR(total, { precise: true })} ready · cash or UPI to the rider` : paid ? `${formatINR(total, { precise: true })} paid online` : `${formatINR(total, { precise: true })} · waiting for your payment`} />
          </section>
        </div>

        <div className="mt-3 space-y-1 px-4">
          <button type="button" onClick={dismiss}
            className="tap relative flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-brand-600 text-base font-bold text-white shadow-[0_10px_24px_-12px_var(--color-brand-600)]">
            {auto ? <span className="absolute inset-0 origin-left bg-white/15 animate-fill-bar" style={{ animationDuration: `${AUTO_MS}ms` }} aria-hidden /> : null}
            <span className="relative inline-flex items-center gap-2">Track order <ArrowRight className="h-4.5 w-4.5" aria-hidden /></span>
          </button>
          <Link href="/" className="tap flex h-11 w-full items-center justify-center rounded-2xl text-[15px] font-bold text-brand-700 active:bg-card">Continue shopping</Link>
        </div>
      </div>
    </div>
  );
}

/** Placed → Packing → On the way → Delivered. Only the first one or two are reached at this moment. */
function Steps({ confirmed }: { confirmed: boolean }) {
  const steps = [
    { label: "Placed", icon: Check },
    { label: "Packing", icon: Package },
    { label: "On the way", icon: Bike },
    { label: "Delivered", icon: Home },
  ];
  const current = confirmed ? 1 : 0;
  return (
    <section className="rounded-2xl bg-card px-3 py-3.5 shadow-card" aria-label={`Order status: ${steps[current].label}`}>
      <ol className="flex items-start">
        {steps.map((s, i) => {
          const done = i < current; const now = i === current; const Icon = s.icon;
          return (
            <li key={s.label} className="relative flex flex-1 flex-col items-center text-center">
              {i > 0 ? <span className={cn("absolute right-1/2 top-4 h-[3px] w-full -translate-y-1/2 rounded-full", i <= current ? "bg-brand-600" : "bg-line")} aria-hidden /> : null}
              <span className={cn("relative flex h-8 w-8 items-center justify-center rounded-full", done ? "bg-brand-600 text-white" : now ? "bg-brand-600 text-white ring-4 ring-brand-100" : "bg-surface-2 text-ink-4")}>
                {now ? <span className="absolute inset-0 rounded-full bg-brand-500/40 motion-safe:animate-ping motion-safe:[animation-duration:2s]" aria-hidden /> : null}
                <Icon className="relative h-4 w-4" strokeWidth={2.4} aria-hidden />
              </span>
              <span className={cn("mt-1.5 text-[11px] font-semibold leading-tight", done || now ? "text-ink" : "text-ink-3")}>{s.label}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Row({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex items-start gap-3 px-3.5 py-3">
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">{icon}</span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-ink-3">{title}</span>
        <span className="mt-0.5 line-clamp-2 block text-sm font-semibold text-ink">{body}</span>
      </span>
    </div>
  );
}

/** A short burst of paper bits out of the tick (CSS only; gone after ~1.5 s; still for reduced motion). */
const BITS = [
  { dx: "-78px", dy: "-58px", r: "220deg", c: "#fbbf24", w: 8, h: 4 }, { dx: "70px", dy: "-66px", r: "-200deg", c: "#ffffff", w: 6, h: 6 },
  { dx: "-96px", dy: "4px", r: "160deg", c: "#86efac", w: 9, h: 4 }, { dx: "92px", dy: "-6px", r: "-260deg", c: "#fbbf24", w: 7, h: 4 },
  { dx: "-52px", dy: "-92px", r: "300deg", c: "#ffffff", w: 5, h: 5 }, { dx: "40px", dy: "-96px", r: "-140deg", c: "#fca5a5", w: 8, h: 4 },
  { dx: "-70px", dy: "52px", r: "180deg", c: "#fca5a5", w: 6, h: 4 }, { dx: "74px", dy: "48px", r: "-180deg", c: "#86efac", w: 6, h: 6 },
  { dx: "4px", dy: "-104px", r: "90deg", c: "#fbbf24", w: 4, h: 8 }, { dx: "-104px", dy: "-30px", r: "-90deg", c: "#ffffff", w: 7, h: 3 },
  { dx: "106px", dy: "-34px", r: "120deg", c: "#ffffff", w: 4, h: 7 }, { dx: "-24px", dy: "-88px", r: "-320deg", c: "#86efac", w: 5, h: 3 },
];
function Confetti() {
  return (
    <span className="pointer-events-none absolute inset-0" aria-hidden>
      {BITS.map((b, i) => (
        <span key={i} className="absolute left-1/2 top-1/2 rounded-[1px] animate-confetti"
          style={{ width: b.w, height: b.h, marginLeft: -b.w / 2, marginTop: -b.h / 2, backgroundColor: b.c, animationDelay: `${0.35 + (i % 4) * 0.04}s`, ["--dx" as string]: b.dx, ["--dy" as string]: b.dy, ["--r" as string]: b.r } as React.CSSProperties} />
      ))}
    </span>
  );
}
