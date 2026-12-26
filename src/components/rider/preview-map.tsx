"use client";
import * as React from "react";

/**
 * DEVELOPMENT PREVIEW ONLY (`/dev-preview/rider`). The Google Maps key answers on mertadeal.com alone, so on
 * localhost the rider's map could only be a grey box. This draws the same points on OpenStreetMap tiles with
 * Leaflet (the library the address picker already ships in `public/vendor`), so the screen can be judged
 * with a map in it. The live app never mounts this: `DeliveryMapPanel` and `MyLocationMap` reach it only
 * through their `demo="blank"` state, which the app itself never passes.
 *
 * It draws what it is given and nothing else: the preview's sample points, a solid line when a road route was
 * handed in, otherwise a dashed straight link (what the live map also falls back to without a route).
 */
type Point = { lat: number; lng: number };
export type PreviewPin = { at: Point; kind: "shop" | "drop" | "rider"; label: string; next?: boolean; old?: boolean };

type Layer = { addTo: (m: LeafletMap) => Layer; remove: () => void };
type LeafletMap = { remove: () => void; fitBounds: (b: unknown, o?: object) => void; setView: (c: [number, number], z: number) => void; invalidateSize: () => void };
type Leaflet = {
  map: (el: HTMLElement, o?: object) => LeafletMap;
  tileLayer: (url: string, o?: object) => Layer;
  marker: (c: [number, number], o?: object) => Layer;
  polyline: (c: [number, number][], o?: object) => Layer;
  divIcon: (o: object) => unknown;
  latLngBounds: (c: [number, number][]) => unknown;
};

const LEAFLET = "/vendor/leaflet-1.9.4";
let loading: Promise<Leaflet> | null = null;
function loadLeaflet(): Promise<Leaflet> {
  const w = window as unknown as { L?: Leaflet };
  if (w.L) return Promise.resolve(w.L);
  loading ??= new Promise((resolve, reject) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = `${LEAFLET}/leaflet.css`; document.head.appendChild(css);
    const js = document.createElement("script"); js.src = `${LEAFLET}/leaflet.js`; js.async = true;
    js.onload = () => (w.L ? resolve(w.L) : reject(new Error("Map failed to load")));
    js.onerror = () => { loading = null; reject(new Error("Map failed to load")); };
    document.head.appendChild(js);
  });
  return loading;
}

const COLOR = { shop: "var(--color-brand-700)", drop: "var(--color-ink)", rider: "var(--color-brand-600)" } as const;
const GLYPH = {
  shop: '<path d="M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6"/>',
  drop: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',
  rider: '<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6h2l3 8M5.5 17.5L9 9h5l2 5"/>',
} as const;

/** One pin as plain markup: Leaflet takes HTML, and this file is never part of the live app. */
function pinHtml(p: PreviewPin) {
  const size = p.next || p.kind === "rider" ? 38 : 32;
  const fill = p.old ? "var(--color-ink-3)" : COLOR[p.kind];
  const text = p.label.replace(/[<>&"]/g, "");
  return `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;transform:translate(-50%,-${size / 2}px)">
    <span style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:9999px;background:${fill};border:2.5px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.28)">
      <svg width="${size * 0.5}" height="${size * 0.5}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${GLYPH[p.kind]}</svg>
    </span>
    <span style="white-space:nowrap;border-radius:9999px;background:rgba(255,255,255,.96);padding:1px 7px;font:700 11px/1.5 system-ui,sans-serif;color:#1f2937;box-shadow:0 1px 4px rgba(0,0,0,.2)">${text}</span>
  </div>`;
}

export function PreviewMap({ pins, route, link, zoom = 16, padBottom = 0, className }: { /** Pixels of the map's lower part under a sheet. */ padBottom?: number; pins: PreviewPin[]; /** A road route already in hand: drawn solid. */ route?: Point[] | null; /** Two points joined by a dashed straight line when there is no route. */ link?: [Point, Point] | null; zoom?: number; className?: string }) {
  const box = React.useRef<HTMLDivElement>(null);
  const [failed, setFailed] = React.useState(false);
  // One key for everything drawn, so the map is rebuilt only when a point really moved.
  const key = JSON.stringify([pins.map((p) => [p.kind, p.at.lat, p.at.lng, p.next, p.old, p.label]), route?.length ?? 0, link, zoom, padBottom]);
  const latest = React.useRef({ pins, route, link, zoom, padBottom });
  React.useEffect(() => { latest.current = { pins, route, link, zoom, padBottom }; });

  React.useEffect(() => {
    let map: LeafletMap | null = null;
    let gone = false;
    loadLeaflet().then((L) => {
      if (gone || !box.current) return;
      const d = latest.current;
      map = L.map(box.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(map);
      const pts: [number, number][] = d.pins.map((p) => [p.at.lat, p.at.lng]);
      if (d.route && d.route.length > 1) {
        const path: [number, number][] = d.route.map((p) => [p.lat, p.lng]);
        L.polyline(path, { color: "#ffffff", weight: 8, opacity: 0.95 }).addTo(map);
        L.polyline(path, { color: "#2563eb", weight: 5 }).addTo(map);
        pts.push(...path);
      } else if (d.link) {
        L.polyline(d.link.map((p) => [p.lat, p.lng] as [number, number]), { color: "#374151", weight: 3, dashArray: "6 8", opacity: 0.8 }).addTo(map);
      }
      for (const p of d.pins) L.marker([p.at.lat, p.at.lng], { interactive: false, zIndexOffset: p.kind === "rider" ? 600 : p.next ? 400 : 200, icon: L.divIcon({ html: pinHtml(p), className: "", iconSize: [0, 0] }) }).addTo(map);
      if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), d.padBottom ? { paddingTopLeft: [40, 52], paddingBottomRight: [40, 20 + d.padBottom], maxZoom: 17 } : { padding: [48, 48], maxZoom: 17 });
      else if (pts.length === 1) map.setView(pts[0], d.zoom);
      // The panel's height settles a frame later than its mount; without this the tiles stop short of the edge.
      requestAnimationFrame(() => { if (!gone) map?.invalidateSize(); });
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; map?.remove(); };
  }, [key]);

  return (
    <div className={className} data-preview-only>
      {/* `isolate`: Leaflet numbers its layers up to 1000; kept inside this box so the sheet that overlaps the map stays on top. */}
      <div className="relative isolate z-0 h-full w-full">
        <div ref={box} className="h-full w-full bg-line [&_.leaflet-control-attribution]:text-[9px]" />
        {failed ? <p className="absolute inset-0 flex items-center justify-center bg-line px-8 text-center text-[13px] font-semibold text-ink-3">The preview map could not load (no internet?).</p> : null}
        <span data-preview-badge className="pointer-events-none absolute left-2 top-2 z-[500] rounded-full bg-card/95 px-2.5 py-1 text-[11px] font-bold text-ink-2 shadow-sm">Preview map · sample points · live app uses Google Maps</span>
      </div>
    </div>
  );
}
