"use client";
import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import { haversineKm } from "@/lib/utils";
import { useRiderStore, type GpsFix } from "./rider-store";
import { locationOffNote, useLocationGate } from "./permission-disclosure";
import { useRiderLang } from "@/lib/rider-i18n";

const MIN_INTERVAL_MS = 5_000;
const MIN_MOVE_M = 20;
/** A send that has not answered by now is given up, so one hung request cannot hold back every later fix. */
const SEND_TIMEOUT_MS = 8_000;
/** A fix less exact than this (cell tower or Wi-Fi, often hundreds of metres out) waits while a better one is recent. */
const MAX_ACCURACY_M = 150;
/** How long a better fix counts as recent. After that a coarse fix is sent as it is, with its accuracy. */
const COARSE_WAIT_MS = 30_000;
const num = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Streams the rider's real GPS position to `record_rider_location` while `enabled`.
 * Uses `watchPosition` with high accuracy, throttled to one RPC every 5 s or 20 m moved,
 * and restarts the watch when the tab becomes visible again (browsers throttle hidden tabs —
 * true background tracking needs the native wrapper; the profile page says so).
 * Coordinates are sent exactly as the phone gave them. A fix worse than 150 m is held back only while a
 * better one reached the server in the last 30 s; a send that does not answer in 8 s is reported as not
 * synced; and once the phone says location is blocked or unavailable nothing old is sent again.
 *
 * The phone is not asked for its location before the rider has read and agreed to the location disclosure on
 * this phone (`useLocationGate`, permission-disclosure.tsx): until then no watch is started, so no permission
 * prompt can appear. And a fix is sent only while the app is on screen: a browser that still reports positions
 * to a hidden page gets nothing sent from here (the disclosure says "not in the background").
 */
/** How often the last fix is sent again while the rider stands still. */
const RESEND_MS = 20_000;

export function useRiderGps(enabled: boolean) {
  const setGps = useRiderStore((s) => s.setGps);
  const gate = useLocationGate(enabled);

  React.useEffect(() => {
    if (!enabled) { setGps({ status: "idle", error: null, sendError: null }); return; }
    // Not agreed on this phone yet: nothing is asked of the phone. After "Not now" the screens say location is off.
    if (!gate.ok) { setGps(gate.declined ? { status: "denied", error: locationOffNote(useRiderLang.getState().lang), sendError: null } : { status: "idle", error: null, sendError: null }); return; }
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) { setGps({ status: "unavailable", error: "This device or browser has no GPS support." }); return; }

    const supabase = createClient();
    let watchId: number | null = null;
    let lastSent: { at: number; lat: number; lng: number } | null = null;
    let inflight = false;
    let stopped = false;
    // When a fix within 150 m (or of unknown accuracy) last reached the server.
    let lastGoodSentAt = 0;
    // The newest fix the phone reported, and one that arrived while a send was on its way (sent right after).
    let latest: GpsFix | null = null;
    let queued: GpsFix | null = null;

    const coarse = (fix: GpsFix) => fix.accuracy != null && fix.accuracy > MAX_ACCURACY_M;
    const held = (fix: GpsFix) => coarse(fix) && Date.now() - lastGoodSentAt < COARSE_WAIT_MS;

    const send = async (fix: GpsFix) => {
      // Only while the app is on screen (see the note above); the watch itself is restarted when it comes back.
      if (document.visibilityState !== "visible") return;
      if (inflight || held(fix)) return;
      inflight = true;
      // A request on a connection that died without the phone noticing never answers: give it up after 8 s.
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), SEND_TIMEOUT_MS);
      let failure: string | null = null;
      try {
        const { error } = await supabase.rpc("record_rider_location", { p_lat: fix.lat, p_lng: fix.lng, p_accuracy: fix.accuracy ?? undefined, p_heading: fix.heading ?? undefined, p_speed: fix.speed ?? undefined }).abortSignal(ac.signal);
        if (error) failure = ac.signal.aborted ? "Location not sent: no answer from the server." : error.message;
      } catch (e) {
        failure = ac.signal.aborted ? "Location not sent: no answer from the server." : e instanceof Error ? e.message : "Location not sent.";
      } finally { clearTimeout(timer); inflight = false; }
      if (stopped) return;
      if (failure) { setGps({ sendError: failure }); return; }
      lastSent = { at: Date.now(), lat: fix.lat, lng: fix.lng };
      if (!coarse(fix)) lastGoodSentAt = lastSent.at;
      setGps({ lastSentAt: fix.at, sendError: null });
      const next = queued; queued = null;
      if (next && next.at > fix.at) void send(next);
    };

    const onPosition = (pos: GeolocationPosition) => {
      const c = pos.coords;
      const fix: GpsFix = { lat: c.latitude, lng: c.longitude, accuracy: num(c.accuracy), heading: num(c.heading), speed: num(c.speed), at: Date.now() };
      setGps({ status: "watching", fix, error: null });
      latest = fix;
      if (inflight) { queued = fix; return; }
      const elapsed = lastSent ? fix.at - lastSent.at : Infinity;
      const movedM = lastSent ? haversineKm(lastSent.lat, lastSent.lng, fix.lat, fix.lng) * 1000 : Infinity;
      if (elapsed >= MIN_INTERVAL_MS || movedM >= MIN_MOVE_M) void send(fix);
    };

    const onError = (err: GeolocationPositionError) => {
      // Blocked or switched off: the phone no longer stands behind its last position, so it is not sent again
      // (the 20 s re-send would otherwise keep a dead position reading "just now" on the shop's screens).
      if (err.code === err.PERMISSION_DENIED || err.code === err.POSITION_UNAVAILABLE) { latest = null; queued = null; }
      if (err.code === err.PERMISSION_DENIED) setGps({ status: "denied", error: "Location access is blocked. Allow location for this site in your browser settings." });
      else if (err.code === err.POSITION_UNAVAILABLE) setGps({ status: "error", error: "GPS signal unavailable right now. Move to an open area." });
      else setGps({ status: "error", error: "Waiting for a GPS fix…" });
    };

    const start = () => {
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      if (useRiderStore.getState().gps.status !== "watching") setGps({ status: "starting" });
      watchId = navigator.geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 2_000, timeout: 20_000 });
    };
    const onVisibility = () => { if (document.visibilityState === "visible") start(); };

    // A rider standing still gets no new fix from the browser, so the shop and the customer would see the
    // location go stale. The last real fix (if the phone reported it within two minutes) is sent again every
    // 20 s; an older one is not, so the map never claims a position the phone has not confirmed lately.
    const keepAlive = setInterval(() => {
      if (!latest || inflight || document.visibilityState !== "visible") return;
      if (Date.now() - latest.at > 120_000) return;
      if (lastSent && Date.now() - lastSent.at < RESEND_MS) return;
      void send(latest);
    }, 5_000);

    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      clearInterval(keepAlive);
      document.removeEventListener("visibilitychange", onVisibility);
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      setGps({ status: "idle" });
    };
  }, [enabled, gate.ok, gate.declined, setGps]);
}

/** Keeps the screen awake during an active delivery (real Screen Wake Lock API; silently unsupported elsewhere). */
export function useWakeLock(active: boolean) {
  React.useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try { lock = await navigator.wakeLock.request("screen"); if (cancelled) await lock.release(); } catch { /* denied or low battery — nothing to fake */ }
    };
    const onVisibility = () => { if (document.visibilityState === "visible") void acquire(); };
    void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { cancelled = true; document.removeEventListener("visibilitychange", onVisibility); void lock?.release(); };
  }, [active]);
}

/** Why a fix could not be had; the caller words it in the rider's language (`gpsError.<code>`). */
export type GpsFailure = "unsupported" | "denied" | "timeout" | "unavailable";
export class GpsError extends Error {
  code: GpsFailure;
  constructor(code: GpsFailure) { super(code); this.code = code; }
}

/** Resolves one real GPS fix (used when going online). Rejects with a `GpsError` naming the reason. */
export function getCurrentFix(): Promise<GpsFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) { reject(new GpsError("unsupported")); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: num(pos.coords.accuracy), heading: num(pos.coords.heading), speed: num(pos.coords.speed), at: Date.now() }),
      (err) => reject(new GpsError(err.code === err.PERMISSION_DENIED ? "denied" : err.code === err.TIMEOUT ? "timeout" : "unavailable")),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 5_000 },
    );
  });
}
