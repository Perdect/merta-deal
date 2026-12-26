"use client";
import * as React from "react";
import { Loader2 } from "lucide-react";
import { loadLeaflet, OSM_ATTRIBUTION, OSM_TILES, type LLayer, type LMap, type Leaflet } from "@/lib/leaflet-lite";
import type { BoundaryPoint, LatLng } from "@/lib/service-areas";
import { cn } from "@/lib/utils";

/** How an area is drawn. */
export type MapArea = {
  id: string; name: string; boundary: BoundaryPoint[] | null; center_lat: number; center_lng: number; radius_km: number;
  state: "on" | "paused" | "off";
};
/** A saved address: inside an area taking orders, inside a paused one, or outside every area. */
export type MapDot = LatLng & { state: "in" | "paused" | "out" };

/**
 * The staff map of the service areas (Leaflet + OpenStreetMap, the address picker's own library, so it
 * needs no Maps key and works on any host). It draws exactly what it is given: the areas as they are
 * saved, the shop, one dot per saved address, and the boundary being drawn with a handle on each point.
 * Tapping the map while drawing asks for a point; dragging a handle moves it; tapping a handle removes
 * it. Nothing here decides who can order.
 */
export function AreaMap({ areas, dots, shop, selected, drawing, draft, ghost, fit, onSelect, onAdd, onMove, onRemove, className }: {
  areas: MapArea[]; dots: MapDot[]; shop: LatLng | null; selected: string | null;
  drawing: boolean; draft: BoundaryPoint[];
  /** The saved shape of the area being redrawn, shown faint for reference. */
  ghost: string | null;
  /** Changes when the map should frame something again: the points to frame. */
  fit: { key: number; points: [number, number][] };
  onSelect: (id: string) => void; onAdd: (p: LatLng) => void; onMove: (i: number, p: LatLng) => void; onRemove: (i: number) => void;
  className?: string;
}) {
  const box = React.useRef<HTMLDivElement>(null);
  const map = React.useRef<LMap | null>(null);
  const lib = React.useRef<Leaflet | null>(null);
  const groups = React.useRef<{ areas: LLayer | null; dots: LLayer | null; draft: LLayer | null }>({ areas: null, dots: null, draft: null });
  const [ready, setReady] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const handlers = React.useRef({ onSelect, onAdd, onMove, onRemove, drawing });
  React.useEffect(() => { handlers.current = { onSelect, onAdd, onMove, onRemove, drawing }; });

  React.useEffect(() => {
    let gone = false;
    loadLeaflet().then((L) => {
      if (gone || !box.current) return;
      const m = L.map(box.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
      L.tileLayer(OSM_TILES, { maxZoom: 19, attribution: OSM_ATTRIBUTION }).addTo(m);
      m.attributionControl?.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>');
      m.setView([26.6486, 74.0334], 13);
      m.on("click", (ev) => { if (handlers.current.drawing) handlers.current.onAdd(ev.latlng); });
      lib.current = L; map.current = m; setReady(true);
      setTimeout(() => { if (!gone) m.invalidateSize(); }, 80);
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; map.current?.remove(); map.current = null; lib.current = null; groups.current = { areas: null, dots: null, draft: null }; };
  }, []);

  // The wheel zooms the map only while drawing: at other times it scrolls the page past the map.
  React.useEffect(() => {
    if (!ready || !map.current) return;
    if (drawing) map.current.scrollWheelZoom.enable(); else map.current.scrollWheelZoom.disable();
  }, [ready, drawing]);

  // Leaflet sets colours as SVG attributes, where a CSS variable does not resolve: read the tokens once.
  const tone = React.useCallback((name: string, fallback: string) => {
    const v = box.current ? getComputedStyle(box.current).getPropertyValue(name).trim() : "";
    return v || fallback;
  }, []);

  React.useEffect(() => {
    const L = lib.current, m = map.current;
    if (!ready || !L || !m) return;
    groups.current.areas?.remove();
    const g = L.layerGroup().addTo(m); groups.current.areas = g;
    const colour = { on: tone("--color-success", "#15803d"), paused: tone("--color-warning", "#b45309"), off: tone("--color-ink-3", "#64748b") };
    const order = [...areas].sort((a, b) => Number(a.id === selected) - Number(b.id === selected) || Number(a.state !== "off") - Number(b.state !== "off"));
    for (const a of order) {
      const faded = drawing && a.id !== ghost;
      const isGhost = drawing && a.id === ghost;
      const style = {
        color: colour[a.state], weight: a.id === selected && !drawing ? 3.5 : 2,
        opacity: faded ? 0.45 : isGhost ? 0.6 : 1,
        dashArray: a.state === "on" && !isGhost ? undefined : "6 6",
        fillColor: colour[a.state], fillOpacity: isGhost ? 0 : a.state === "off" ? 0.03 : faded ? 0.04 : a.id === selected ? 0.16 : 0.08,
        interactive: !drawing,
      };
      const shape = a.boundary
        ? L.polygon(a.boundary, style)
        : L.circle([a.center_lat, a.center_lng], { ...style, radius: a.radius_km * 1000 });
      shape.addTo(g);
      if (!drawing) {
        shape.bindTooltip?.(`${a.name}${a.state === "paused" ? " · orders stopped" : a.state === "off" ? " · switched off" : ""}`, { sticky: true });
        shape.on("click", () => handlers.current.onSelect(a.id));
      }
    }
    if (shop) {
      const icon = L.divIcon({ className: "", iconSize: [30, 30], iconAnchor: [15, 15],
        html: '<span style="display:flex;height:30px;width:30px;align-items:center;justify-content:center;border-radius:9999px;background:var(--color-ink);border:2px solid #fff;box-shadow:0 1px 4px rgb(0 0 0/.35)"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6"/></svg></span>' });
      L.marker([shop.lat, shop.lng], { icon, interactive: false, keyboard: false, zIndexOffset: -100 }).addTo(g);
    }
  }, [ready, areas, selected, drawing, ghost, shop, tone]);

  React.useEffect(() => {
    const L = lib.current, m = map.current;
    if (!ready || !L || !m) return;
    groups.current.dots?.remove();
    const g = L.layerGroup().addTo(m); groups.current.dots = g;
    const colour = { in: tone("--color-success", "#15803d"), paused: tone("--color-warning", "#b45309"), out: tone("--color-danger", "#dc2626") };
    // Outside dots last, so one is never hidden under its neighbours.
    for (const d of [...dots].sort((a, b) => Number(a.state === "out") - Number(b.state === "out"))) {
      L.circleMarker([d.lat, d.lng], { radius: d.state === "out" ? 5 : 3.5, color: "#fff", weight: 1.5, fillColor: colour[d.state], fillOpacity: 1, interactive: false }).addTo(g);
    }
  }, [ready, dots, tone]);

  React.useEffect(() => {
    const L = lib.current, m = map.current;
    if (!ready || !L || !m) return;
    groups.current.draft?.remove(); groups.current.draft = null;
    if (!drawing) return;
    const g = L.layerGroup().addTo(m); groups.current.draft = g;
    const line = tone("--color-brand-600", "#1d4ed8");
    const pts = draft.map((p) => [p[0], p[1]] as [number, number]);
    const shape = pts.length >= 3 ? L.polygon(pts, { color: line, weight: 3, fillColor: line, fillOpacity: 0.14 })
      : pts.length === 2 ? L.polyline(pts, { color: line, weight: 3, dashArray: "6 6" }) : null;
    shape?.addTo(g);
    pts.forEach((p, i) => {
      const icon = L.divIcon({ className: "", iconSize: [28, 28], iconAnchor: [14, 14],
        html: `<span style="display:block;height:28px;width:28px;border-radius:9999px;background:transparent;display:flex;align-items:center;justify-content:center"><span style="display:block;height:16px;width:16px;border-radius:9999px;background:#fff;border:3px solid ${line};box-shadow:0 1px 3px rgb(0 0 0/.4)"></span></span>` });
      const h = L.marker(p, { icon, draggable: true, keyboard: false, title: "Drag to move. Tap to remove.", zIndexOffset: 500 }).addTo(g);
      h.on("drag", () => { const at = h.getLatLng?.(); if (at) { pts[i] = [at.lat, at.lng]; shape?.setLatLngs?.(pts); } });
      h.on("dragend", () => { const at = h.getLatLng?.(); if (at) handlers.current.onMove(i, at); });
      h.on("click", () => handlers.current.onRemove(i));
    });
  }, [ready, drawing, draft, tone]);

  React.useEffect(() => {
    const L = lib.current, m = map.current;
    if (!ready || !L || !m || !fit.points.length) return;
    if (fit.points.length === 1) m.setView(fit.points[0], 15);
    else m.fitBounds(L.latLngBounds(fit.points), { padding: [28, 28], maxZoom: 16 });
    // Only when asked to frame again (the key), not whenever the points' array is rebuilt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fit.key]);

  return (
    <div className={cn("relative isolate overflow-hidden bg-surface-2", drawing && "[&_.leaflet-container]:cursor-crosshair", className)}>
      <div ref={box} className="absolute inset-0" />
      {!ready && !failed ? <p className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-ink-3"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading map…</p> : null}
      {failed ? <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-ink-3">The map could not load. Check the connection and reload this page. Stopping and starting orders below still works.</p> : null}
    </div>
  );
}

/** The corners of an area's extent, for framing it on the map. */
export function extentOf(a: Pick<MapArea, "boundary" | "center_lat" | "center_lng" | "radius_km">): [number, number][] {
  if (a.boundary) return a.boundary.map((p) => [p[0], p[1]]);
  const dLat = a.radius_km / 110.574, dLng = a.radius_km / (111.32 * Math.cos((a.center_lat * Math.PI) / 180));
  return [[a.center_lat - dLat, a.center_lng - dLng], [a.center_lat + dLat, a.center_lng + dLng]];
}
