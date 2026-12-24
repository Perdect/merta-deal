"use client";
import { PaymentLine } from "./payment-status";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BellRing, MapPin, Package, Store as StoreIcon, VolumeX, Volume2, ChevronRight, Map as MapIcon, Clock } from "lucide-react";
import type { RiderAssignment } from "@/types/app";
import { respondAssignmentAction, type RespondResult } from "@/lib/actions/rider";
import { deliverPendingPushAction } from "@/lib/actions/alerts";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { useRinger } from "@/lib/alerts/use-ringer";
import type { PushConfig } from "@/components/alerts/alert-setup";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { useRiderStore, GPS_STALE_MS } from "./rider-store";
import { useNow } from "./use-now";
import { formatKm, mapPointUrl, mmss, requestDestination } from "./rider-utils";
import { cn, formatINR, formatTime, haversineKm } from "@/lib/utils";
import { readRiderAssignments } from "@/lib/live-reads";
import { useT } from "@/lib/rider-i18n";
import { useRoadRoute } from "@/components/shop/tracking/road-route";
import { RequestMap } from "./request-map";
import { isMapsConfigured } from "@/lib/env";

/** How long the phone rings the first time it sees an order. After that the request waits in the list, silently. */
export const RING_MS = 30_000;
/** An order that is offered again gets one short tone, and not more often than this. */
const REMIND_GAP_MS = 120_000;
/** A card stays for a moment after its time runs out, while the server is asked whether the order is offered again. */
const GRACE_MS = 5_000;
/** Room the request strip takes above the tab bar on the other tabs (its 56 px, the 10 px under it and a little air): the screen keeps that much clear at its end while the strip shows. */
export const REQUEST_STRIP_SPACE = 72;

const SEEN_KEY = "md-rider-seen-orders";
const SEEN_KEEP_MS = 48 * 3_600_000;
/** Orders this phone has already rung for, with when; kept for two days so a reload or a re-offer never rings twice. */
function readSeen(): Map<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}") as Record<string, number>;
    const cutoff = Date.now() - SEEN_KEEP_MS;
    return new Map(Object.entries(raw).filter(([, at]) => typeof at === "number" && at > cutoff));
  } catch { return new Map(); }
}
function writeSeen(seen: Map<string, number>) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries([...seen].slice(-200)))); } catch { /* private mode: it rings again after a reload, nothing else */ } }
const expiry = (o: RiderAssignment) => new Date(o.expires_at).getTime();
/** Vibrates when the phone can. Browsers refuse (and log) a vibration before the first tap on the page, so it is not asked for then. */
const vibrate = (pattern: number | number[]) => {
  try {
    if (typeof navigator === "undefined" || !("vibrate" in navigator)) return;
    const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (activation && !activation.hasBeenActive) return;
    navigator.vibrate(pattern);
  } catch { /* unsupported */ }
};

type Sound = { state: ReturnType<typeof useRinger>["sound"]; leader: boolean; muted: boolean };
type Requests = {
  /** Requests to show, oldest order first: the open ones, plus one whose time has just run out while the server is asked again. */
  shown: RiderAssignment[];
  /** How many of them can still be answered. */
  open: number;
  loaded: boolean;
  /** The phone is ringing for a new request right now. */
  ringing: boolean;
  /** The strip that leads to the requests is on screen (a tab other than home, requests open, keyboard down). */
  strip: boolean;
  sound: Sound;
  busy: { id: string; kind: "accept" | "reject" } | null;
  /** The request whose Decline has been tapped once and is waiting for the second tap. */
  armed: string | null;
  now: number;
  accept: (o: RiderAssignment) => void;
  decline: (o: RiderAssignment) => void;
  stopRinging: () => void;
  setMuted: (v: boolean) => void;
  unlock: () => void;
  claim: () => void;
};
const RequestsContext = React.createContext<Requests | null>(null);
const NONE: Requests = { shown: [], open: 0, loaded: false, ringing: false, strip: false, sound: { state: "unknown", leader: true, muted: false }, busy: null, armed: null, now: 0, accept: () => {}, decline: () => {}, stopRinging: () => {}, setMuted: () => {}, unlock: () => {}, claim: () => {} };
/** The rider's open delivery requests, as the shell holds them. Empty outside the shell. */
export function useRequests(): Requests { return React.useContext(RequestsContext) ?? NONE; }

type Source = () => Promise<{ ok: true; data: RiderAssignment[] } | { ok: false; error: string }>;
type Answer = (assignmentId: string, accept: boolean) => Promise<RespondResult>;
// Straight from the browser to Supabase: a poll no longer wakes a Vercel function (28 Nov 2026).
const fromServer: Source = () => readRiderAssignments(["offered"]);

/**
 * Holds the rider's open delivery requests for every page of the app. They come from the server
 * (`rider_assignments`, which also expires stale ones), re-read on every Realtime change to this rider's
 * assignments, after a reconnect or a return to the foreground, and on a slow timer (fast only while
 * Realtime is down). The home screen lists them; other tabs get a strip that leads there.
 *
 * Ringing: the phone rings once for an order it has not seen before, for at most `RING_MS`, and stops as
 * soon as the rider answers it or taps Stop. An order that is offered again (the server re-offers a packed
 * order every few minutes until someone takes it) does not ring a second time: it gets one short tone and
 * waits in the list. Mute silences everything. Accept and Decline report only what the database answered.
 *
 * `source`, `answer` and `home` exist so the development preview can show fixture requests; the app never passes them.
 */
export function RequestsProvider({ push, enabled, children, source = fromServer, answer = respondAssignmentAction, home = "/rider" }: { push: PushConfig; enabled: boolean; children: React.ReactNode; source?: Source; answer?: Answer; /** Where the request list is shown (the preview's own address in development). */ home?: string }) {
  const { t } = useT();
  const router = useRouter();
  const ringer = useRinger();
  const { setRinging, courier, ping } = ringer;
  const now = useNow();
  const version = useRiderStore((s) => s.assignmentsVersion);
  const realtime = useRiderStore((s) => s.realtime);
  const bump = useRiderStore((s) => s.bumpAssignments);
  const onDelivery = useRiderStore((s) => s.activeDelivery);
  const isOnline = useRiderStore((s) => s.isOnline);
  const [offers, setOffers] = React.useState<RiderAssignment[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [ring, setRing] = React.useState<Record<string, number>>({});
  const [busy, setBusy] = React.useState<Requests["busy"]>(null);
  const [armed, setArmed] = React.useState<string | null>(null);
  const seenRef = React.useRef<Map<string, number> | null>(null);
  const knownRef = React.useRef<Set<string>>(new Set());
  const loadedOnce = React.useRef(false);
  const remindedAt = React.useRef(0);
  const pingRef = React.useRef(ping);
  React.useEffect(() => { pingRef.current = ping; }, [ping]);

  const load = React.useCallback(async () => {
    try {
      const r = await source();
      if (!r.ok) return;
      setOffers(r.data); setLoaded(true);
      const first = !loadedOnce.current; loadedOnce.current = true;
      const added = r.data.filter((o) => !knownRef.current.has(o.id));
      if (!added.length) return;
      added.forEach((o) => knownRef.current.add(o.id));
      const seen = (seenRef.current ??= readSeen());
      const at = Date.now();
      const fresh = added.filter((o) => !seen.has(o.order.id));
      const busyNow = useRiderStore.getState().activeDelivery;
      if (fresh.length) {
        fresh.forEach((o) => seen.set(o.order.id, at)); writeSeen(seen);
        setRing((cur) => ({ ...cur, ...Object.fromEntries(fresh.map((o) => [o.order.id, at + RING_MS])) }));
        if (!busyNow) vibrate([300, 120, 300]);
        // On a delivery (a rider may hold two orders, 0068): no long ring while riding, one tone and a buzz.
        else { pingRef.current(); vibrate([200, 100, 200]); }
      } else if (!first && !busyNow && at - remindedAt.current > REMIND_GAP_MS) {
        // The same order, offered again: one short tone, never a second ring.
        remindedAt.current = at; pingRef.current(); vibrate(150);
      }
      if (push.configured && courier) void deliverPendingPushAction();
    } catch { /* offline: the next bump or poll retries */ }
  }, [source, push.configured, courier]);

  // The live channel is the fast path; this check is the net under it. A channel can say "live" and still
  // hear nothing (one that joined before the sign-in was readable), so while the rider is online and the
  // screen is visible the list is also asked for every 15 s (every 6 s while the channel is down): a new
  // request never waits for a reload. Hidden tabs and offline riders are not polled.
  React.useEffect(() => {
    if (!enabled) return;
    const first = setTimeout(load, 0);
    const id = setInterval(() => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (!useRiderStore.getState().isOnline && !useRiderStore.getState().activeDelivery) return;
      void load();
    }, realtime === "live" ? 15_000 : 6_000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load, enabled, realtime]);
  const firstRef = React.useRef(true);
  React.useEffect(() => { if (firstRef.current) { firstRef.current = false; return; } if (!enabled) return; const tm = setTimeout(load, 0); return () => clearTimeout(tm); }, [version, load, enabled]);

  const shown = React.useMemo(() => (now && enabled ? offers.filter((o) => now < expiry(o) + GRACE_MS) : [])
    .sort((a, b) => (a.order.created_at === b.order.created_at ? a.order.order_number.localeCompare(b.order.order_number) : a.order.created_at < b.order.created_at ? -1 : 1)), [offers, now, enabled]);
  const openList = shown.filter((o) => now < expiry(o));
  const open = openList.length;
  const ringing = !onDelivery && isOnline && openList.some((o) => (ring[o.order.id] ?? 0) > now);
  React.useEffect(() => { setRinging(ringing); }, [ringing, setRinging]);
  React.useEffect(() => () => setRinging(false), [setRinging]);
  // A request whose time has run out is asked about once more: the server records the expiry and, if the order is still waiting, offers it again.
  const expiredCount = now ? offers.filter((o) => now >= expiry(o)).length : 0;
  React.useEffect(() => { if (expiredCount > 0) { const tm = setTimeout(load, 800); return () => clearTimeout(tm); } }, [expiredCount, load]);

  // An armed Decline goes back to normal if it is not confirmed within a few seconds.
  React.useEffect(() => { if (!armed) return; const tm = setTimeout(() => setArmed(null), 4000); return () => clearTimeout(tm); }, [armed]);

  const busyRef = React.useRef(false);
  const respond = React.useCallback(async (offer: RiderAssignment, accept: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy({ id: offer.id, kind: accept ? "accept" : "reject" });
    setRing((cur) => { const next = { ...cur }; delete next[offer.order.id]; return next; });
    try {
      const r = await answer(offer.id, accept);
      setArmed(null);
      if (!r.ok) {
        if ("outcome" in r) {
          if (r.outcome === "taken") toast.warning(t("offer.takenTitle"), t("offer.takenBody"));
          else if (r.outcome === "expired") toast.warning(t("offer.expiredTitle"), t("offer.expiredBody"));
          else toast.info(t("offer.goneTitle"), r.error);
        } else toast.error(t("offer.sendFailed"), r.error);
        setOffers((cur) => cur.filter((x) => x.id !== offer.id));
        bump(); router.refresh();
        return;
      }
      if (accept) toast.success(r.data.already ? t("offer.alreadyYours") : t("offer.accepted"), t("offer.headTo", { name: offer.pickup.name }));
      else toast.info(t("offer.declined"), t("offer.declinedBody"));
      setOffers((cur) => cur.filter((x) => x.id !== offer.id));
      bump(); router.refresh();
    } catch { toast.error(t("offer.noConnectionTitle"), t("offer.noConnectionBody")); }
    finally { busyRef.current = false; setBusy(null); }
  }, [answer, bump, router, t]);

  const accept = React.useCallback((o: RiderAssignment) => { void respond(o, true); }, [respond]);
  // Decline is two taps on the same button: the first arms it for a few seconds, the second sends it. (It once opened a
  // confirm dialog that was drawn behind the request, so Decline appeared to do nothing and no decline was ever recorded.)
  const decline = React.useCallback((o: RiderAssignment) => { if (armed === o.id) void respond(o, false); else setArmed(o.id); }, [armed, respond]);
  const stopRinging = React.useCallback(() => setRing({}), []);
  const { setMuted, unlock: unlockSound, claim, sound: soundState, leader, muted } = ringer;
  const unlock = React.useCallback(() => { void unlockSound(); }, [unlockSound]);

  // Shown on a delivery too: a rider below rider_max_active_orders is offered more (0068).
  const pathname = usePathname();
  const keyboard = useKeyboardOpen();
  const strip = enabled && pathname !== home && open > 0 && (isOnline || onDelivery) && !keyboard;

  const value = React.useMemo<Requests>(() => ({ shown, open, loaded, ringing, strip, sound: { state: soundState, leader, muted }, busy, armed, now, accept, decline, stopRinging, setMuted, unlock, claim }),
    [shown, open, loaded, ringing, strip, soundState, leader, muted, busy, armed, now, accept, decline, stopRinging, setMuted, unlock, claim]);

  return <RequestsContext.Provider value={value}>{children}<RequestStrip /></RequestsContext.Provider>;
}

/** On the other tabs: a bar above the tab bar saying requests are waiting, which leads to the home screen where they are listed. */
function RequestStrip() {
  const { t } = useT();
  const { open, ringing, strip } = useRequests();
  if (!strip) return null;
  return (
    <Link href="/rider" className="fixed inset-x-3 z-[45] mx-auto flex min-h-14 max-w-lg items-center gap-3 rounded-[20px] bg-brand-600 px-4 py-2.5 text-white shadow-float motion-safe:animate-slide-up" style={{ bottom: "calc(var(--bottom-nav-h) + var(--safe-bottom) + 10px)" }}>
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20">
        {ringing ? <span className="absolute inset-0 rounded-full bg-white/30 motion-safe:animate-ping" aria-hidden /> : null}
        <BellRing className="relative h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-[16px] font-bold leading-tight">{open === 1 ? t("req.titleOne") : t("req.titleMany", { n: open })}</span>
      <span className="inline-flex shrink-0 items-center gap-0.5 text-[15px] font-bold">{t("req.see")}<ChevronRight className="h-5 w-5" aria-hidden /></span>
    </Link>
  );
}

/** The home screen's list of open requests: a heading that says how many, the sound line, then one card each. */
export function RequestList({ maps = true }: { /** False under an active delivery, whose own map is the one Google map on the screen. */ maps?: boolean } = {}) {
  const { t } = useT();
  const r = useRequests();
  const fix = useRiderStore((s) => s.gps.fix);
  if (!r.shown.length) return null;
  const near = fix && r.now && r.now - fix.at < GPS_STALE_MS ? { lat: fix.lat, lng: fix.lng } : null;
  const many = r.shown.length > 1;
  const pickupOf = (o: RiderAssignment) => ({ name: o.pickup.name, line: [o.pickup.address_line1, o.pickup.area].filter(Boolean).join(", ") });
  const firstPickup = pickupOf(r.shown[0]!);
  const shared = many && r.shown.every((o) => { const p = pickupOf(o); return p.name === firstPickup.name && p.line === firstPickup.line; }) ? firstPickup : null;
  const quiet = r.sound.state === "ready" && r.sound.leader && !r.sound.muted && !r.ringing;
  return (
    <section aria-labelledby="req-title" className="space-y-3">
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <h2 id="req-title" className="font-display text-[20px] font-extrabold leading-tight text-ink" aria-live="polite">{many ? t("req.titleMany", { n: r.shown.length }) : t("req.titleOne")}</h2>
          {many ? <p className="mt-0.5 text-[15px] text-ink-2">{t("req.hintMany")}</p> : null}
        </div>
        {/* Sound is on and nothing is ringing: the only thing left to offer is Mute, as one small button. */}
        {quiet ? <button type="button" onClick={() => r.setMuted(true)} className="tap -mt-1 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-card px-3.5 text-[14px] font-bold text-ink-2 shadow-card"><Volume2 className="h-4 w-4 text-brand-700" aria-hidden />{t("req.mute")}</button> : null}
      </div>
      {quiet ? null : <SoundLine />}
      {/* Several requests from the same shop: the shop and the note about the address are said once, not on every card. */}
      {shared ? (
        <div className="rounded-[20px] bg-card px-4 py-3 shadow-card">
          <p className="flex items-start gap-2.5 text-[15px] leading-snug text-ink-2"><StoreIcon className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden /><span className="min-w-0 break-words">{t("req.pickup")}: <span className="font-bold text-ink">{shared.name}</span>{shared.line ? `, ${shared.line}` : ""}</span></p>
          <p className="mt-1.5 pl-[30px] text-[13px] leading-snug text-ink-3">{t("req.afterAccept")}</p>
        </div>
      ) : null}
      <ul className="space-y-3">
        {r.shown.map((o) => (
          <li key={o.order.id}>
            <RequestCard o={o} now={r.now} busy={r.busy?.id === o.id ? r.busy.kind : null} locked={r.busy !== null} armed={r.armed === o.id} from={near} compact={Boolean(shared)} map={maps} onAccept={() => r.accept(o)} onDecline={() => r.decline(o)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Where the sound stands when it needs a word, in one line with one button: ringing (Stop), sound off (Turn on), muted (Unmute), another tab (Ring here). */
export function SoundLine() {
  const { t } = useT();
  const { ringing, sound, stopRinging, setMuted, unlock, claim } = useRequests();
  if (!ringing && sound.state === "ready" && sound.leader && !sound.muted) return null;
  const row = "flex min-h-12 items-center justify-between gap-3 rounded-[20px] px-3.5 py-2 text-[15px] font-semibold";
  const btn = "tap inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[15px] font-bold";
  if (sound.state === "unknown") return null;
  if (sound.state === "unsupported") return <p className={cn(row, "bg-card text-ink-2 shadow-card")}><span className="flex items-center gap-2"><VolumeX className="h-5 w-5 shrink-0" aria-hidden />{t("req.noSound")}</span></p>;
  if (sound.state === "locked") return (
    <div className={cn(row, "bg-warning-50 text-ink")}>
      <span className="flex min-w-0 items-center gap-2"><VolumeX className="h-5 w-5 shrink-0 text-warning" aria-hidden />{t("req.soundOff")}</span>
      <button type="button" onClick={unlock} className={cn(btn, "bg-card text-ink shadow-sm ring-1 ring-line")}>{t("req.turnSoundOn")}</button>
    </div>
  );
  if (sound.muted) return (
    <div className={cn(row, "bg-warning-50 text-ink")}>
      <span className="flex min-w-0 items-center gap-2"><VolumeX className="h-5 w-5 shrink-0 text-warning" aria-hidden />{t("req.muted")}</span>
      <button type="button" onClick={() => setMuted(false)} className={cn(btn, "bg-card text-ink shadow-sm ring-1 ring-line")}><Volume2 className="h-4 w-4" aria-hidden />{t("req.unmute")}</button>
    </div>
  );
  if (!sound.leader) return (
    <div className={cn(row, "bg-card text-ink-2 shadow-card")}>
      <span className="flex min-w-0 items-center gap-2"><Volume2 className="h-5 w-5 shrink-0" aria-hidden />{t("req.otherTab")}</span>
      <button type="button" onClick={claim} className={cn(btn, "bg-surface-2 text-ink")}>{t("req.ringHere")}</button>
    </div>
  );
  if (ringing) return (
    <div className={cn(row, "bg-brand-50 text-brand-800")} role="status">
      <span className="flex min-w-0 items-center gap-2"><BellRing className="h-5 w-5 shrink-0 motion-safe:animate-pulse-soft" aria-hidden />{t("req.ringing")}</span>
      <button type="button" onClick={stopRinging} className={cn(btn, "bg-card text-ink shadow-sm")}><VolumeX className="h-4 w-4" aria-hidden />{t("req.stopRinging")}</button>
    </div>
  );
  return null;
}

export type RequestCardProps = {
  o: RiderAssignment; now: number;
  /** This card's own answer is on its way to the server. */
  busy: "accept" | "reject" | null;
  /** Another card's answer is on its way: nothing else can be tapped until it is back. */
  locked: boolean;
  /** Decline has been tapped once. */
  armed: boolean;
  /** The rider's own fresh GPS fix, when there is one: used only for the straight-line distance to the shop. */
  from: { lat: number; lng: number } | null;
  /** One of several from the same shop: the list has already named the shop and said when the full address shows. */
  compact?: boolean;
  /** False leaves the trip map out (the earning and the countdown then sit in the header); the distances stay. */
  map?: boolean;
  onAccept: () => void; onDecline: () => void;
};

/**
 * One delivery request, free of data fetching so it can be drawn with fixture data. Laid out like a driver
 * app's booking card: the order and a countdown ring on top, a short meta row, the route as two stops joined
 * by a dotted line (green dot = pickup, pin = drop), what the rider earns and collects, then Decline and
 * Accept. Everything on it is what the server sent for an open request: the order number, the pickup point,
 * the area / city / pincode of the address and its drop point rounded to about 100 m, the straight-line
 * distance, the items, the cash to collect and the earning. The house, the customer's name and the phone are
 * not sent until it is accepted, and the card says so.
 */
export function RequestCard({ o, now, busy, locked, armed, from, compact = false, map = true, onAccept, onDecline }: RequestCardProps) {
  const { t } = useT();
  const msLeft = now ? expiry(o) - now : 0;
  const over = Boolean(now) && msLeft <= 0;
  const urgent = msLeft > 0 && msLeft < 30_000;
  const life = expiry(o) - new Date(o.offered_at).getTime();
  const frac = over ? 0 : now && life > 0 ? Math.min(1, Math.max(0, msLeft / life)) : 1;
  const dest = requestDestination(o);
  const earns = Number(o.earning) > 0;
  const shop = Number.isFinite(o.pickup.lat) && Number.isFinite(o.pickup.lng) ? { lat: o.pickup.lat, lng: o.pickup.lng } : null;
  // The leg the rider is paid for, by road when Google answers (shop → the drop point, rounded ~100 m),
  // else the server's straight-line distance. The rider → shop part is straight-line from a fresh GPS fix.
  const route = useRoadRoute(shop, dest.point);
  const legKm = route ? route.km : o.distance_km != null && Number(o.distance_km) > 0 ? Number(o.distance_km) : null;
  const toShop = from && shop ? haversineKm(from.lat, from.lng, shop.lat, shop.lng) : null;
  const total = legKm != null && toShop != null ? legKm + toShop : null;
  const pickupLine = [o.pickup.address_line1, o.pickup.area].filter(Boolean).join(", ");
  const items = o.items ?? [];
  const named = items.slice(0, 3).map((it) => `${it.name} × ${it.quantity}`).join(", ");
  const ring = <CountdownRing frac={frac} text={over ? "00:00" : now ? mmss(msLeft) : "--:--"} urgent={urgent} over={over}
    label={over ? t("req.timeUp") : now ? t("offer.expiresIn", { time: mmss(msLeft) }) : t("offer.expiresSoon")} />;
  const earning = earns ? <span className="rounded-full bg-success px-3 py-1.5 font-display text-[17px] font-extrabold tabular text-white shadow-float">{formatINR(o.earning)}</span> : null;
  const hasMap = map && Boolean(shop && dest.point && isMapsConfigured());
  return (
    <article className={cn("overflow-hidden rounded-[24px] bg-card shadow-card", urgent && "ring-2 ring-danger/50")} aria-label={t("req.order", { number: o.order.order_number })}>
      {/* The trip on a map, with the earning and the time left over it (delivery-partner app style). */}
      {hasMap ? (
        <RequestMap shop={shop!} drop={dest.point} rider={from} route={route} className="relative h-[170px] w-full bg-surface-2">
          <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between">
            {earning ?? <span />}
            <span className="rounded-full bg-card/95 p-0.5 shadow-float">{ring}</span>
          </div>
        </RequestMap>
      ) : null}

      <div className="px-4 pt-3.5">
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="break-words font-display text-[17px] font-extrabold leading-tight text-ink">{t("req.order", { number: o.order.order_number })}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px] font-semibold text-ink-3">
              <span className="inline-flex items-center gap-1"><Package className="h-3.5 w-3.5" aria-hidden />{o.order.item_count === 1 ? t("req.itemOne") : t("req.items", { n: o.order.item_count })}</span>
              {o.order.promised_at ? <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden />{t("active.promisedBy", { time: formatTime(o.order.promised_at) })}</span> : null}
            </p>
          </div>
          {/* Without a map the earning and the ring sit in the header instead. */}
          {hasMap ? null : <div className="flex shrink-0 items-center gap-2">{earning}{ring}</div>}
        </header>

        {/* Distances in one strip: to the shop, the paid leg, and the whole trip when both are known. */}
        <dl className="mt-3 grid grid-cols-3 divide-x divide-line rounded-2xl bg-surface-2 py-2.5 text-center">
          <div className="px-1"><dt className="text-[11px] font-bold uppercase tracking-wide text-ink-3">{t("req.toShopShort")}</dt><dd className="mt-0.5 font-display text-[17px] font-extrabold tabular text-ink">{toShop != null ? formatKm(toShop) : "—"}</dd></div>
          <div className="px-1"><dt className="text-[11px] font-bold uppercase tracking-wide text-ink-3">{t("req.dropShort")}</dt><dd className="mt-0.5 font-display text-[17px] font-extrabold tabular text-ink">{legKm != null ? formatKm(legKm) : "—"}</dd></div>
          <div className="px-1"><dt className="text-[11px] font-bold uppercase tracking-wide text-ink-3">{t("req.totalShort")}</dt><dd className="mt-0.5 font-display text-[17px] font-extrabold tabular text-brand-700">{total != null ? formatKm(total) : "—"}</dd></div>
        </dl>
        <p className="mt-1 px-1 text-[11px] text-ink-4">{route ? t("req.kmNoteRoad") : t("req.kmNoteStraight")}</p>

        {/* The two stops, short: the shop, then the drop area. */}
        <ol className="mt-2.5 space-y-2.5">
          <li className="relative flex gap-3">
            <span className="absolute -bottom-[14px] left-[11px] top-6 border-l-2 border-dashed border-ink-4" aria-hidden />
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center" aria-hidden><span className="h-4 w-4 rounded-full border-4 border-success bg-card" /></span>
            <p className="min-w-0 flex-1 break-words text-[15px] leading-snug text-ink-2"><span className="block text-[11px] font-bold uppercase tracking-wide text-ink-3">{t("req.pickup")}</span><span className="font-bold text-ink">{o.pickup.name}</span>{!compact && pickupLine ? `, ${pickupLine}` : ""}</p>
          </li>
          <li className="flex gap-3">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center text-brand-600" aria-hidden><MapPin className="h-6 w-6 fill-brand-100" strokeWidth={2.4} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-ink-3">{t("req.deliverTo")}</p>
              <p className="break-words text-[17px] font-extrabold leading-snug text-ink">{dest.area || dest.place || t("req.areaUnknown")}{dest.area && dest.place ? <span className="font-semibold text-ink-2"> · {dest.place}</span> : null}</p>
              {dest.landmark ? <p className="break-words text-[14px] leading-snug text-ink-2">{t("addr.near", { landmark: dest.landmark })}</p> : null}
              {!dest.point ? <p className="text-[12px] leading-snug text-ink-3">{t("req.noPin")}</p> : null}
            </div>
            {dest.point ? (
              <a href={mapPointUrl(dest.point.lat, dest.point.lng)} target="_blank" rel="noreferrer" aria-label={t("req.seeOnMap")} className="tap flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-brand-700">
                <MapIcon className="h-5 w-5" aria-hidden />
              </a>
            ) : null}
          </li>
        </ol>
        {named ? <p className="mt-2.5 truncate text-[13px] text-ink-3">{named}{items.length > 3 ? ` ${t("req.more", { n: items.length - 3 })}` : ""}</p> : null}

        {/* Cash: what to collect at the door, or that it is paid. */}
        <PaymentLine a={o} size="sm" className="mt-2.5">
          {earns ? null : <span className="ml-auto text-[12px] font-semibold text-ink-3">{t("req.earnNotSet")}</span>}
        </PaymentLine>
        {compact ? null : <p className="mt-1.5 px-1 text-[12px] text-ink-4">{t("req.afterAccept")}</p>}
      </div>

      {/* Decline / Accept stay in reach: the bar sticks above the tab bar while any part of the card is on screen. */}
      <div className="sticky z-10 mt-3 border-t border-line bg-card px-4 pb-4 pt-3" style={{ bottom: "calc(var(--bottom-nav-h) + var(--safe-bottom))" }}>
        {over ? <p className="rounded-2xl bg-surface-2 px-3.5 py-3 text-center text-[15px] font-semibold text-ink-2" role="status">{t("req.timeUp")}</p> : (
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2.5">
            <Button size="lg" variant={armed ? "danger" : "ghost"} className={cn("h-14 whitespace-normal rounded-2xl px-2 text-[15px] font-bold leading-tight", !armed && "bg-surface-2 text-ink hover:bg-line")} loading={busy === "reject"} disabled={locked} onClick={onDecline}>{busy === "reject" ? t("req.wait") : armed ? t("req.declineAgain") : t("req.decline")}</Button>
            <Button size="lg" className="h-14 rounded-2xl bg-success px-2 text-[18px] font-bold shadow-[0_10px_24px_-12px_var(--color-success)] hover:bg-success/90 focus-visible:ring-success" loading={busy === "accept"} disabled={locked} onClick={onAccept}>{busy === "accept" ? t("req.wait") : earns ? t("req.acceptEarn", { amount: formatINR(o.earning) }) : t("req.accept")}</Button>
          </div>
        )}
      </div>
    </article>
  );
}

/** The time left on a request as a ring that empties, with the time written inside it (and said in full to a screen reader). */
function CountdownRing({ frac, text, label, urgent, over }: { frac: number; text: string; label: string; urgent: boolean; over: boolean }) {
  const { t } = useT();
  const r = 28;
  const c = 2 * Math.PI * r;
  return (
    <span role="img" aria-label={label} className="relative flex h-[68px] w-[68px] shrink-0 items-center justify-center">
      <svg viewBox="0 0 68 68" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
        <circle cx="34" cy="34" r={r} fill="none" strokeWidth="5" className="stroke-surface-2" />
        <circle cx="34" cy="34" r={r} fill="none" strokeWidth="5" strokeLinecap={frac > 0.01 ? "round" : "butt"} strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
          className={cn(urgent ? "stroke-danger" : "stroke-brand-600", "transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none")} />
      </svg>
      <span className="relative flex flex-col items-center leading-none" aria-hidden>
        <span className={cn("text-[13px] font-extrabold tabular", over ? "text-ink-3" : urgent ? "text-danger" : "text-ink")}>{text}</span>
        <span className="mt-0.5 text-[11px] font-semibold text-ink-3">{t("req.left")}</span>
      </span>
    </span>
  );
}
