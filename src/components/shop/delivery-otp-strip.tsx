"use client";
import * as React from "react";
import Link from "next/link";
import { Eye, EyeOff, Headset, MessageSquareText, Phone, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { site } from "@/config/site";
import { cn, formatTime } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import type { CustomerDeliveryCode } from "@/types/app";

/** How long the OTP stays on screen after a tap before it covers itself again. */
const HIDE_AFTER_MS = 30_000;
/** The card's clock: it notices an expired OTP this often, and asks the server how things stand every third tick. */
const TICK_MS = 5_000;

const CHECK_FIRST = "Check your items first. Share the OTP with the delivery partner only after you’ve received them.";
const SOMEONE_ELSE = "Someone else receiving for you? Once they confirm the items, share the OTP with the delivery partner by phone.";
const NOBODY_ASKS = "Nobody from Merta Deal will ever ask you for it.";
const LOAD_FAILED = "We couldn’t get your OTP. Check your internet connection and try again.";

/** A mobile number as the customer may see it: the last two digits the server gave, nothing more. */
export function maskedMobile(tail: string) { return `+91 ••••••••${tail}`; }

/** "123456" → ["123", "456"]; "4827" → ["48", "27"]. */
function digitGroups(code: string) {
  if (code.length < 4) return [code];
  const cut = Math.ceil(code.length / 2);
  return [code.slice(0, cut), code.slice(cut)];
}

/** The OTP this phone was given, kept for this tab until it expires, so a refresh does not have to make a new one. */
type Held = { code: string; issued_at: string; expires_at: string };
const heldKey = (orderId: string) => `md_delivery_code:${orderId}`;
function readHeld(orderId: string): Held | null {
  try {
    const h = JSON.parse(sessionStorage.getItem(heldKey(orderId)) ?? "null") as Held | null;
    return h && typeof h.code === "string" && typeof h.issued_at === "string" && typeof h.expires_at === "string" ? h : null;
  } catch { return null; }
}
function writeHeld(orderId: string, h: Held | null) {
  try { if (h) sessionStorage.setItem(heldKey(orderId), JSON.stringify(h)); else sessionStorage.removeItem(heldKey(orderId)); } catch { /* private mode: the OTP simply is not kept across a refresh */ }
}

/** Development fixtures only (`/dev-preview/track`): the card drawn from this answer, with no network call. */
export type DeliveryCodePreview = { info: CustomerDeliveryCode; code: string; revealed?: boolean };

/**
 * The customer's delivery OTP while the order is out for delivery.
 *
 * The flow (0063): the rider marks arrival → the server sends a 6-digit OTP by SMS to the account's
 * registered mobile, when an approved SMS template is configured → the customer checks the items and
 * gives the OTP → the rider enters it. "Show OTP here" makes an OTP for this screen, which is how a
 * delivery completes when the SMS is not available or did not arrive; both work. With an `orderId` the
 * card asks `customer_delivery_code` (the order's own customer only) how things stand and says only what
 * the server said: "sent by SMS" appears only for status `sent`, and a number only as the two digits the
 * server gave. A revealed OTP covers itself after half a minute or when the app goes to the background,
 * and never leaves this phone.
 *
 * Before 0059 (and on the public track-by-code page, which has no `orderId`) the `otp` the server sent
 * with the page is shown as before.
 */
export function DeliveryOtpStrip({ otp, locked, className, orderId, refreshKey, preview }: {
  /** The code as the page carried it before 0059; null afterwards. */ otp: string | null | undefined;
  locked?: boolean | null; className?: string;
  /** The customer's own order: lets the card read the OTP state and make an on-screen OTP. */ orderId?: string;
  /** Changes whenever the screen has fresh order data (a Realtime event, a manual refresh): the card re-reads its state. */ refreshKey?: number | string | null;
  /** Development fixtures only. */ preview?: DeliveryCodePreview;
}) {
  if (preview) return <PreviewCode preview={preview} orderId={orderId} className={className} />;
  if (orderId) return <LiveCode orderId={orderId} legacyOtp={otp ?? null} locked={Boolean(locked)} refreshKey={refreshKey ?? null} className={className} />;
  if (locked) return <LockedCard className={className} />;
  if (otp) return <LegacyCode otp={otp} className={className} />;
  // No signed-in order here and no code on the page: the lookup by order number and phone number shows none.
  return (
    <section className={cn("rounded-xl border border-saffron-300 bg-saffron-50 p-4 text-sm", className)} role="status">
      <p className="font-bold text-ink">Delivery OTP</p>
      <p className="mt-0.5 text-ink-2">For your safety the delivery OTP is not shown on this page. Sign in and open this order to see it. If an OTP reaches you by SMS when the delivery partner arrives, that one works too.</p>
    </section>
  );
}

const SUPPORT_TEL = `tel:+${site.supportPhone.replace(/\D/g, "")}`;

function SupportLinks({ orderId }: { orderId?: string }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
      <a href={SUPPORT_TEL} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand-700"><Phone className="h-4 w-4" aria-hidden /> Call {site.supportPhone}</a>
      {orderId ? <Link href={`/account/support?order=${orderId}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand-700"><Headset className="h-4 w-4" aria-hidden /> Contact support</Link> : null}
    </div>
  );
}

function LockedCard({ className, orderId }: { className?: string; orderId?: string }) {
  return (
    <section className={cn("rounded-xl border border-danger/30 bg-danger-50 p-4 text-sm", className)} role="status">
      <p className="font-bold text-ink">Delivery OTP locked</p>
      <p className="mt-0.5 text-ink-2">Too many wrong OTPs were entered. Contact support to complete the delivery.</p>
      <SupportLinks orderId={orderId} />
    </section>
  );
}

/** Covers the OTP again after half a minute, or as soon as the app goes to the background. */
function useAutoCover(shown: boolean, cover: () => void) {
  React.useEffect(() => {
    if (!shown) return;
    const t = setTimeout(cover, HIDE_AFTER_MS);
    const onHide = () => { if (document.visibilityState === "hidden") cover(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", onHide); };
  }, [shown, cover]);
}

function Header({ sub }: { sub: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-saffron-100 text-saffron-700"><ShieldCheck className="h-5 w-5" aria-hidden /></span>
      <div className="min-w-0">
        <h2 id="otp-title" className="font-sans text-[15px] font-bold leading-snug tracking-normal text-ink">Delivery OTP</h2>
        <p className="mt-0.5 text-[13px] leading-snug text-ink-2">{sub}</p>
      </div>
    </div>
  );
}

/** The covered / revealed digits, in two groups ("123 456"). Tapping toggles; nothing is fetched here. */
function CodeButton({ code, shown, onToggle }: { code: string; shown: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-pressed={shown} aria-label={shown ? "Hide delivery OTP" : "Show delivery OTP"}
      className="tap mt-3 flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-card px-3 py-2.5 text-left shadow-card transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saffron-600">
      <span className="flex gap-3" aria-hidden>
        {digitGroups(code).map((g, gi) => (
          <span key={gi} className="flex gap-1">
            {g.split("").map((d, di) => (
              <span key={di}className="flex h-11 w-8 items-center justify-center rounded-lg border border-line bg-surface font-display text-xl font-extrabold tabular text-ink min-[380px]:w-9">{shown ? d : "•"}</span>
            ))}
          </span>
        ))}
      </span>
      <span className="sr-only" aria-live="polite">{shown ? `Your delivery OTP is ${code.split("").join(" ")}` : "Delivery OTP hidden"}</span>
      <span className="flex shrink-0 items-center gap-1.5 text-[13px] font-bold text-saffron-700">{shown ? <><EyeOff className="h-4 w-4" aria-hidden />Hide</> : <><Eye className="h-4 w-4" aria-hidden />Tap to reveal</>}</span>
    </button>
  );
}

function Guidance({ expiryMinutes }: { expiryMinutes?: number | null }) {
  return (
    <div className="mt-3 space-y-2 border-t border-saffron-200 pt-3 text-xs leading-relaxed text-ink-2">
      <p><span className="font-bold text-ink">{CHECK_FIRST}</span>{expiryMinutes && expiryMinutes > 0 ? ` The OTP is valid for ${expiryMinutes} minutes.` : ""} {NOBODY_ASKS}</p>
      <p className="flex items-start gap-2"><Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-saffron-700" aria-hidden />{SOMEONE_ELSE}</p>
    </div>
  );
}

/** The code the page itself carried (databases without 0059, and the public lookup page there). */
function LegacyCode({ otp, className }: { otp: string; className?: string }) {
  const [shown, setShown] = React.useState(false);
  const cover = React.useCallback(() => setShown(false), []);
  useAutoCover(shown, cover);
  return (
    <section aria-labelledby="otp-title" className={cn("rounded-xl border border-saffron-300 bg-saffron-50 p-4 shadow-card", className)}>
      <Header sub="For the delivery partner, at your door" />
      <CodeButton code={otp} shown={shown} onToggle={() => setShown((v) => !v)} />
      <Guidance />
    </section>
  );
}

type Notice = { text: string; reveal: "primary" | "secondary"; revealLabel?: string; support?: boolean; tone?: "info" | "problem" };

/** What the card says about the SMS, from the server's own answer only. */
function noticeFor(info: CustomerDeliveryCode, digits: number): Notice {
  const tail = info.sms?.phone_tail && /^\d{2}$/.test(info.sms.phone_tail) ? info.sms.phone_tail : null;
  const sms = info.sms?.status ?? null;
  switch (sms) {
    case "pending": case "queued":
      return { text: "Sending your OTP by SMS…", reveal: "secondary", revealLabel: "Show OTP here instead" };
    case "sent":
      return info.sms?.live
        ? { text: `OTP sent by SMS to ${tail ? maskedMobile(tail) : "your registered mobile"}.`, reveal: "secondary", revealLabel: "Didn’t get it? Show OTP here" }
        : { text: "The OTP sent by SMS has run out. Show a new one here, or ask the delivery partner to send it again.", reveal: "primary", tone: "problem" };
    case "failed":
      return { text: "We couldn’t send your OTP by SMS. Show it here instead.", reveal: "primary", tone: "problem" };
    case "unavailable":
      return { text: "OTP by SMS isn’t available right now. Show it here instead.", reveal: "primary", tone: "problem" };
    case "no_recipient":
      return { text: "We don’t have a mobile number for this order, so no SMS was sent. Show the OTP here, or contact support.", reveal: "primary", support: true, tone: "problem" };
    default:
      return info.arrived
        // 0077: the SMS is asked for when the delivery partner has the payment and taps Complete order.
        ? { text: "Your delivery partner has arrived. Your OTP comes by SMS when they complete the order. If no SMS comes, you can show it here.", reveal: "secondary", revealLabel: "Show OTP here" }
        : { text: `At your door, we’ll send a ${digits}-digit delivery OTP to ${tail ? maskedMobile(tail) : "your registered mobile"}. If no SMS comes, you can show it here.`, reveal: "secondary", revealLabel: "Show OTP here" };
  }
}

/** The card itself, drawn from the server's answer and the OTP held on this phone. */
function CodeCard({ info, live, expired, shown, busy, problem, orderId, className, onToggle, onReveal }: {
  info: CustomerDeliveryCode; live: Held | null; expired: boolean; shown: boolean; busy: boolean; problem: string | null; orderId?: string; className?: string;
  onToggle: () => void; onReveal: () => void;
}) {
  const digits = info.code_length ?? live?.code.length ?? 4;
  const n = noticeFor(info, digits);
  const label = busy ? "Getting your OTP…" : expired ? "Show a new OTP" : n.revealLabel ?? "Show OTP here";
  const primary = n.reveal === "primary" || expired;
  return (
    <section aria-labelledby="otp-title" className={cn("rounded-xl border border-saffron-300 bg-saffron-50 p-4 shadow-card", className)}>
      <Header sub={info.arrived ? "Your delivery partner is at your door" : "You’ll need it when your order reaches you"} />
      <p className={cn("mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-[13px] leading-snug", n.tone === "problem" ? "bg-card text-ink" : "bg-card text-ink-2")} role="status">
        <MessageSquareText className={cn("mt-0.5 h-4 w-4 shrink-0", n.tone === "problem" ? "text-danger" : "text-saffron-700")} aria-hidden />{n.text}
      </p>
      {n.support ? <SupportLinks orderId={orderId} /> : null}

      {live ? (
        <>
          <CodeButton code={live.code} shown={shown} onToggle={onToggle} />
          <p className="mt-1.5 text-xs text-ink-3">Valid until {formatTime(live.expires_at)}. After that, tap for a new one.</p>
        </>
      ) : (
        <button type="button" onClick={onReveal} disabled={busy} aria-busy={busy}
          className={cn("tap mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg px-3 text-[15px] font-bold shadow-card disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saffron-600",
            primary ? "bg-saffron-600 text-white" : "border border-saffron-300 bg-card text-saffron-700")}>
          <Eye className="h-4 w-4" aria-hidden />{label}
        </button>
      )}
      {expired && !live ? <p className="mt-1.5 text-xs text-ink-3">The OTP that was on this screen has run out.</p> : null}
      {problem ? <p className="mt-2 text-xs font-semibold text-danger" role="alert">{problem}</p> : null}

      <Guidance expiryMinutes={info.expiry_minutes} />
    </section>
  );
}

type Mode = "loading" | "ready" | "legacy" | "hidden" | "error";

function LiveCode({ orderId, legacyOtp, locked, refreshKey, className }: { orderId: string; legacyOtp: string | null; locked: boolean; refreshKey: number | string | null; className?: string }) {
  const [mode, setMode] = React.useState<Mode>("loading");
  const [info, setInfo] = React.useState<CustomerDeliveryCode | null>(null);
  const [held, setHeld] = React.useState<Held | null>(null);
  const heldRef = React.useRef<Held | null>(null);
  const [shown, setShown] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(0);
  const cover = React.useCallback(() => setShown(false), []);
  useAutoCover(shown, cover);

  const keep = React.useCallback((h: Held | null) => { heldRef.current = h; setHeld(h); writeHeld(orderId, h); }, [orderId]);

  const load = React.useCallback(async () => {
    try {
      const { data, error } = await createClient().rpc("customer_delivery_code" as never, { p_order_id: orderId, p_reveal: false } as never);
      if (error) {
        // The function is not there: this database still sends the code with the page.
        if (error.code === "PGRST202" || error.code === "42883") setMode("legacy");
        else if (/FORBIDDEN/.test(error.message)) setMode("hidden");
        else setMode((m) => (m === "ready" ? m : "error"));
        return;
      }
      const d = data as unknown as CustomerDeliveryCode;
      setInfo(d); setMode("ready"); setNow(Date.now());
      // An OTP kept on this phone is good only while it is still the one the server holds for this screen.
      const cur = heldRef.current ?? readHeld(orderId);
      const still = cur && d.available && d.app?.live && d.app.issued_at === cur.issued_at ? cur : null;
      if (still !== heldRef.current) keep(still);
      if (!still) setShown(false);
    } catch { setMode((m) => (m === "ready" ? m : "error")); }
  }, [orderId, keep]);

  React.useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    let ticks = 0;
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      setNow(Date.now());
      if (++ticks % 3 === 0) void load();
    }, TICK_MS);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load, refreshKey]);

  const expired = Boolean(held && now > 0 && new Date(held.expires_at).getTime() <= now);
  const live = held && !expired ? held : null;

  const reveal = async () => {
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const { data, error } = await createClient().rpc("customer_delivery_code" as never, { p_order_id: orderId, p_reveal: true } as never);
      const d = error ? null : (data as unknown as CustomerDeliveryCode | null);
      if (!d) { setProblem(LOAD_FAILED); return; }
      setInfo(d); setNow(Date.now());
      if (d.code && d.app?.issued_at && d.app.expires_at) { keep({ code: d.code, issued_at: d.app.issued_at, expires_at: d.app.expires_at }); setShown(true); }
      else if (!d.available) setProblem("This order is no longer out for delivery.");
    } catch { setProblem(LOAD_FAILED); }
    finally { setBusy(false); }
  };

  if (mode === "loading" || mode === "legacy" || mode === "hidden") return locked ? <LockedCard className={className} orderId={orderId} /> : legacyOtp ? <LegacyCode otp={legacyOtp} className={className} /> : null;
  if (mode === "error") {
    if (legacyOtp) return <LegacyCode otp={legacyOtp} className={className} />;
    return (
      <section className={cn("rounded-xl border border-saffron-300 bg-saffron-50 p-4 text-sm", className)} role="status">
        <p className="font-bold text-ink">Delivery OTP</p>
        <p className="mt-0.5 text-ink-2">We couldn&rsquo;t load your delivery OTP. Check your internet connection.</p>
        <button type="button" onClick={() => void load()} className="tap mt-2 inline-flex min-h-11 items-center gap-1.5 font-bold text-saffron-700"><RefreshCw className="h-4 w-4" aria-hidden /> Try again</button>
      </section>
    );
  }
  // The order's own lock comes from customer_delivery_code (the per-order total, 0063). The tracking flag counts
  // the per-code limit (5), after which the customer just needs a NEW code from "Show code", not support.
  if (info ? info.locked : locked) return <LockedCard className={className} orderId={orderId} />;
  if (!info?.available) return null;
  return <CodeCard info={info} live={live} expired={expired} shown={shown} busy={busy} problem={problem} orderId={orderId} className={className} onToggle={() => setShown((v) => !v)} onReveal={reveal} />;
}

/** `/dev-preview/track` only: the same card from a fixture answer; "Show OTP here" uses the fixture's code, nothing is fetched. */
function PreviewCode({ preview, orderId, className }: { preview: DeliveryCodePreview; orderId?: string; className?: string }) {
  const [held, setHeld] = React.useState<Held | null>(null);
  const [shown, setShown] = React.useState(false);
  const cover = React.useCallback(() => setShown(false), []);
  useAutoCover(shown, cover);
  const { info, code, revealed } = preview;
  const reveal = React.useCallback(() => {
    const at = Date.now();
    setHeld({ code, issued_at: new Date(at).toISOString(), expires_at: new Date(at + (info.expiry_minutes ?? 15) * 60_000).toISOString() });
    setShown(true);
  }, [code, info.expiry_minutes]);
  React.useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(reveal, 0);
    return () => clearTimeout(t);
  }, [revealed, reveal]);
  if (info.locked) return <LockedCard className={className} orderId={orderId} />;
  if (!info.available) return null;
  return <CodeCard info={info} live={held} expired={false} shown={shown} busy={false} problem={null} orderId={orderId} className={className} onToggle={() => setShown((v) => !v)} onReveal={reveal} />;
}
