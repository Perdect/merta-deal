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
