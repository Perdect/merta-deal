"use client";
import * as React from "react";
import { nudgeLiveRefresh } from "@/components/admin/kit/live-list";
import { minutesWords } from "@/lib/orders/attention";

/* ================================================================================================
 * The page clock for the order lists. The server works every figure out against one clock (`asOf`:
 * the database's when order timing answered, else the server's) and sends that with the rows; here
 * the same figures move forward from it, so "12 min late" becomes "13 min late" without a reload and
 * without trusting the phone's own clock: now = asOf + the time that has passed in this browser since
 * that answer arrived. A refresh (Realtime, reconnect, a button) brings a new `asOf` and the figures
 * carry on from there.
 *
 * One shared timer for every figure on the page: a slow one for minutes, and a one-second one that
 * runs only while an offer countdown is on screen. Hidden tabs are caught up when shown again.
 * ============================================================================================== */

const SLOW_MS = 15_000;
const FAST_MS = 1_000;

/** Browser time at which each `asOf` was first seen. */
const seenAt = new Map<number, number>();
const subs = { slow: new Set<() => void>(), fast: new Set<() => void>() };
const snap = { slow: 0, fast: 0 };
const timers: { slow: ReturnType<typeof setInterval> | null; fast: ReturnType<typeof setInterval> | null } = { slow: null, fast: null };
let watching = false;

function tick(kind: "slow" | "fast") {
  snap[kind] = Date.now();
  subs[kind].forEach((f) => f());
}
function onShown() {
  if (document.visibilityState !== "visible") return;
  if (subs.slow.size) tick("slow");
  if (subs.fast.size) tick("fast");
}
const subscribeTo = (kind: "slow" | "fast") => (cb: () => void) => {
  subs[kind].add(cb);
  // A timer that was stopped left an old reading behind: take a fresh one before this subscriber reads it.
  if (!timers[kind]) snap[kind] = Date.now();
  if (!timers[kind]) timers[kind] = setInterval(() => { if (document.visibilityState === "visible") tick(kind); }, kind === "slow" ? SLOW_MS : FAST_MS);
  if (!watching) { watching = true; document.addEventListener("visibilitychange", onShown); window.addEventListener("pageshow", onShown); }
  return () => {
    subs[kind].delete(cb);
    if (!subs[kind].size && timers[kind]) { clearInterval(timers[kind]!); timers[kind] = null; }
  };
};
const subscribeSlow = subscribeTo("slow");
const subscribeFast = subscribeTo("fast");

/** Notes when an answer arrived, so its figures can move forward from it. */
function noteArrival(asOf: number) {
  if (seenAt.has(asOf)) return;
  seenAt.set(asOf, Date.now());
  // Keep the newest few: a page holds one or two answers at a time.
  if (seenAt.size > 24) for (const k of [...seenAt.keys()].slice(0, seenAt.size - 24)) seenAt.delete(k);
  tick("slow"); tick("fast");
}

/** The server's clock, as far as this browser can tell: `asOf` plus the time since that answer arrived. */
function useServerNow(asOf: number, kind: "slow" | "fast" = "slow"): number {
  React.useEffect(() => { noteArrival(asOf); }, [asOf]);
  const client = React.useSyncExternalStore(kind === "slow" ? subscribeSlow : subscribeFast, () => snap[kind], () => 0);
  const arrived = seenAt.get(asOf);
  return arrived && client ? asOf + Math.max(0, client - arrived) : asOf;
}

/**
 * A number of minutes that keeps counting: "2 hr 28 min late", "placed 4 min ago". With `since` (a
 * stored timestamp) it is the time from then to now; without one it carries on from `base`, the
 * figure the server gave.
 */
export function LiveMinutes({ since, base = 0, asOf, prefix = "", suffix = "", className }: {
  since?: string | null; base?: number; /** The clock the server used, in ms. */ asOf: number; prefix?: string; suffix?: string; className?: string;
}) {
  const now = useServerNow(asOf);
  const from = since ? new Date(since).getTime() : NaN;
  const minutes = Number.isNaN(from) ? base + Math.floor((now - asOf) / 60000) : Math.max(0, Math.floor((now - from) / 60000));
  return <span className={className}>{prefix}{minutes < 1 && suffix.trim() === "ago" ? "just now" : `${minutesWords(minutes)}${suffix}`}</span>;
}

/**
 * Time left on a rider offer, to the second, from the offer's own `expires_at`. When it runs out the
 * line says so and asks the page for one refresh, which brings what really happened (accepted,
 * offered again, nobody free).
 */
export function OfferCountdown({ expiresAt, asOf, className }: { expiresAt: string; asOf: number; className?: string }) {
  const now = useServerNow(asOf, "fast");
  const left = Math.ceil((new Date(expiresAt).getTime() - now) / 1000);
  const over = !(left > 0);
  React.useEffect(() => { if (over) nudgeLiveRefresh(1500); }, [over, expiresAt]);
  if (over) return <span className={className}>time is up</span>;
  return <span className={className}><span className="tabular">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span> left</span>;
}
