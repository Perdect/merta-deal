"use client";
import * as React from "react";
import { useMap } from "@vis.gl/react-google-maps";

type Point = { lat: number; lng: number };
/** A road route from Google Routes (two-wheeler, traffic-aware), as /api/maps/eta?path=1 returns it. */
export type RoadRoute = { path: Point[]; km: number; minutes: number };

/** Google's encoded polyline format → points. */
export function decode(encoded: string): Point[] {
  const out: Point[] = [];
  let i = 0, lat = 0, lng = 0;
  while (i < encoded.length) {
    for (const axis of [0, 1]) {
      let shift = 0, result = 0, b: number;
      do { b = encoded.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < encoded.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta; else lng += delta;
    }
    out.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return out;
}

/**
 * Answers kept for the page's life, keyed by rounded ends: the origin to ~100 m (a rider's every GPS fix
 * would otherwise be a new call), the destination to ~10 m. `null` = Google gave no road route.
 */
const kept = new Map<string, RoadRoute | null>();
const round = (n: number, places: number) => n.toFixed(places);
const keyOf = (from: Point, to: Point) => `${round(from.lat, 3)},${round(from.lng, 3)}>${round(to.lat, 4)},${round(to.lng, 4)}`;
/** At most one new route per this long while the origin moves (a rider on the way). */
const MIN_GAP_MS = 30_000;

/**
 * The road route between two points, or null while there is none: not asked yet, Google declined, no
 * server key, or the answer was only a straight-line estimate. Nothing is ever drawn from a guess.
 */
export function useRoadRoute(from: Point | null, to: Point | null): RoadRoute | null {
  const key = from && to ? keyOf(from, to) : null;
  // The last route answered for this map: kept on screen while the next one (a rider who moved on) is on its way.
  const [shown, setShown] = React.useState<RoadRoute | null>(null);
  const last = React.useRef(0);
  React.useEffect(() => {
    if (!key || !from || !to || kept.has(key)) return;
    let cancelled = false;
    const wait = Math.max(0, last.current + MIN_GAP_MS - Date.now());
    const t = setTimeout(async () => {
      last.current = Date.now();
      try {
        const q = new URLSearchParams({ olat: String(from.lat), olng: String(from.lng), dlat: String(to.lat), dlng: String(to.lng), path: "1" });
        const r = await fetch(`/api/maps/eta?${q}`, { cache: "no-store" });
        const d = (await r.json()) as { estimate?: boolean; distance_km?: number; duration_min?: number; polyline?: string };
        const got = r.ok && !d.estimate && d.polyline && d.distance_km != null && d.duration_min != null
          ? { path: decode(d.polyline), km: d.distance_km, minutes: d.duration_min } : null;
        kept.set(key, got);
        if (!cancelled) setShown(got);
      } catch { /* offline: keep what is on screen; the next move asks again */ }
    }, wait);
    return () => { cancelled = true; clearTimeout(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const route = !key ? null : kept.has(key) ? kept.get(key) ?? null : shown;
  return route;
}

/**
 * The route drawn the way delivery apps draw it: a thick line in the brand green over a white casing, so
 * it reads on any map colour. `muted` draws it lighter (the part of the trip still ahead of a pickup).
 */
export function RoadRouteLine({ route, muted = false, tone = "green" }: { route: RoadRoute; muted?: boolean; /** The rider app draws its route in blue (26 Dec 2026); the customer's tracking map keeps the brand green. */ tone?: "green" | "blue" }) {
  const map = useMap();
  React.useEffect(() => {
    if (!map || route.path.length < 2) return;
    const casing = new google.maps.Polyline({ map, path: route.path, clickable: false, strokeColor: "#ffffff", strokeOpacity: 0.95, strokeWeight: 9, zIndex: 2 });
    const line = new google.maps.Polyline({ map, path: route.path, clickable: false, strokeColor: tone === "blue" ? (muted ? "#93b4f5" : "#2563eb") : muted ? "#7cb87f" : "#15803d", strokeOpacity: 1, strokeWeight: 5, zIndex: 3 });
    return () => { casing.setMap(null); line.setMap(null); };
  }, [map, route, muted, tone]);
  return null;
}
