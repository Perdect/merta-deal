"use client";
import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import type { TrackingLocation } from "@/types/app";
import { realtimeTopic } from "@/lib/realtime-topic";
import { subscribeLive } from "@/lib/realtime/live";

/** A tab hidden for longer than this may have slept through changes (its timers and socket are throttled). */
const AWAY_MS = 20_000;

/**
 * Subscribes to Supabase Realtime for one order: order row, its assignments, status history and
 * rider GPS points. Calls `onChange` (debounced) so the caller can refetch the tracking payload,
 * and streams raw location points for the map trail.
 *
 * Returns whether the channel is connected (joined, and not refused by the server). Changes are only
 * really delivered once the server has also confirmed the Postgres subscription behind the channel, a few
 * seconds after the join (see `subscribeLive`), so until then, and whenever the channel is down, the caller
 * is polled instead (never while live, so a connected page costs nothing extra). Missed changes are
 * recovered: changes flowing again after a drop or a slow start, the tab coming back to the foreground
 * after a while and the network returning each trigger one refetch.
 */
export function useOrderRealtime(orderId: string, assignmentId: string | null, onChange: () => void, onLocation?: (loc: TrackingLocation) => void) {
  const changeRef = React.useRef(onChange);
  const locRef = React.useRef(onLocation);
  React.useEffect(() => { changeRef.current = onChange; locRef.current = onLocation; });
  const [connected, setConnected] = React.useState(false);

  React.useEffect(() => {
    const supabase = createClient();
    let t: ReturnType<typeof setTimeout> | null = null;
    const bump = () => { if (t) clearTimeout(t); t = setTimeout(() => changeRef.current(), 400); };
    const ch = supabase.channel(realtimeTopic(`order:${orderId}`))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${orderId}` }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "delivery_assignments", filter: `order_id=eq.${orderId}` }, bump)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "order_status_history", filter: `order_id=eq.${orderId}` }, bump);
    if (assignmentId) {
      ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "delivery_locations", filter: `assignment_id=eq.${assignmentId}` }, (payload) => {
        const r = payload.new as { lat: number; lng: number; heading: number | null; speed_mps: number | null; accuracy_m: number | null; recorded_at: string };
        locRef.current?.({ lat: r.lat, lng: r.lng, heading: r.heading, speed_mps: r.speed_mps, accuracy_m: r.accuracy_m, recorded_at: r.recorded_at });
      });
    }
    let live = false; let dirty = false;
    const stop = subscribeLive(ch, {
      onJoin: () => setConnected(true),
      onState: (s) => { live = s === "live"; if (s !== "connecting") setConnected(live); },
      onCatchUp: bump, // whatever changed while changes were not being delivered
    });
    // Fallback polling only while realtime is not delivering (down, refused, or not confirmed yet);
    // a live subscription already pushes every change, so polling then is wasted work. A hidden tab
    // is not polled either: it refetches once when it is shown again.
    const poll = setInterval(() => { if (live) return; if (document.visibilityState === "hidden") { dirty = true; return; } changeRef.current(); }, 20000);
    let hiddenAt = document.visibilityState === "hidden" ? Date.now() : 0;
    const onVisible = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
      const away = hiddenAt ? Date.now() - hiddenAt : 0; hiddenAt = 0;
      if (dirty || !live || away > AWAY_MS) { dirty = false; bump(); }
    };
    const onOnline = () => bump();
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) bump(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      stop(); void supabase.removeChannel(ch); clearInterval(poll); if (t) clearTimeout(t);
      document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("online", onOnline); window.removeEventListener("pageshow", onPageShow);
    };
  }, [orderId, assignmentId]);
  return connected;
}

/* ------------------------------------------------------------------------------------------------
 * The rider's newest GPS fix per delivery, shared between the parts of one screen. A screen keeps ONE
 * order subscription (above); whoever holds it passes the fixes on with `publishRiderFix`, and the map
 * and the "GPS … ago" text read them with `useRiderFix`. Only real fixes go in: the points Realtime
 * delivered and the last one the server page read. Kept per assignment, so a reassigned order never
 * shows the previous rider's position.
 * ---------------------------------------------------------------------------------------------- */

type RiderTrack = { last: TrackingLocation; trail: { lat: number; lng: number }[] };
const tracks = new Map<string, RiderTrack>();
const trackSubs = new Set<() => void>();
const subscribeTracks = (cb: () => void) => { trackSubs.add(cb); return () => { trackSubs.delete(cb); }; };
const at = (loc: TrackingLocation) => new Date(loc.recorded_at).getTime();

/** Records a fix for a delivery. An older or repeated fix is ignored, so the position never steps back. */
export function publishRiderFix(assignmentId: string, loc: TrackingLocation) {
  const cur = tracks.get(assignmentId);
  if (cur && !(at(loc) > at(cur.last))) return;
  tracks.set(assignmentId, { last: loc, trail: [...(cur?.trail ?? []).slice(-200), { lat: loc.lat, lng: loc.lng }] });
  // A browser tab looks at one or two deliveries at a time: keep the newest few.
  if (tracks.size > 12) for (const k of [...tracks.keys()].slice(0, tracks.size - 12)) tracks.delete(k);
  trackSubs.forEach((f) => f());
}

/**
 * The newest fix this screen holds for a delivery, and the points received so far. `server` is the fix
 * the page was rendered with; it is used until a newer one arrives (and before the page has hydrated).
 */
export function useRiderFix(assignmentId: string | null | undefined, server: TrackingLocation | null | undefined): { fix: TrackingLocation | null; trail: { lat: number; lng: number }[] } {
  const track = React.useSyncExternalStore(subscribeTracks, () => (assignmentId ? tracks.get(assignmentId) ?? null : null), () => null);
  const seed = server ?? null;
  const seedAt = seed?.recorded_at ?? null;
  // The server's fix joins the same record: a page refresh (the fallback while Realtime is down) may bring a newer one.
  React.useEffect(() => { if (assignmentId && seed) publishRiderFix(assignmentId, seed); }, [assignmentId, seedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  return React.useMemo(() => {
    if (!track) return { fix: seed, trail: seed ? [{ lat: seed.lat, lng: seed.lng }] : [] };
    return { fix: seed && at(seed) > at(track.last) ? seed : track.last, trail: track.trail };
  }, [track, seedAt]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A fix older than this is called what it is, a last known location, and its pin stops pulsing. */
export const GPS_STALE_MS = 60_000;

/** "20 s ago", "3 min ago", "2 hr ago": seconds matter for a position, so they are shown under a minute. */
export function gpsAgeWords(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} hr ago` : `${Math.floor(s / 86400)} d ago`;
}

/**
 * A clock for ages that must keep moving ("GPS 20 s ago"): the browser's time, re-read every `everyMs`.
 * 0 on the server and while the page hydrates, so nothing time-dependent is drawn until the browser is asked.
 */
export function useNow(everyMs = 1000): number {
  const subscribe = React.useCallback((cb: () => void) => { const id = setInterval(cb, everyMs); return () => clearInterval(id); }, [everyMs]);
  return React.useSyncExternalStore(subscribe, () => Math.floor(Date.now() / everyMs) * everyMs, () => 0);
}
