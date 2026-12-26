"use client";
import * as React from "react";
import { loadLeaflet, OSM_ATTRIBUTION, OSM_TILES, type LMap } from "@/lib/leaflet-lite";
import type { LatLng, ServiceArea } from "@/lib/service-areas";
import { cn } from "@/lib/utils";

/**
 * Where the shop delivers, as an outline on a map (0083): the areas that are switched on, exactly as
 * staff drew them, and the shop. For looking only: it does not move with one finger (the page scrolls
 * past it) and says nothing about whether orders are being taken this minute, which the cart checks live.
 * Map data © OpenStreetMap contributors.
 */
export function ServiceAreaMap({ areas, shop, className }: { areas: ServiceArea[]; shop: LatLng | null; className?: string }) {
  const box = React.useRef<HTMLDivElement>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let gone = false; let map: LMap | null = null;
    loadLeaflet().then((L) => {
      if (gone || !box.current) return;
      const touch = window.matchMedia("(pointer: coarse)").matches;
      map = L.map(box.current, { zoomControl: true, scrollWheelZoom: false, dragging: !touch, attributionControl: true });
      L.tileLayer(OSM_TILES, { maxZoom: 18, attribution: OSM_ATTRIBUTION }).addTo(map);
      map.attributionControl?.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>');
      const green = getComputedStyle(box.current).getPropertyValue("--color-brand-600").trim() || "#329537";
      const pts: [number, number][] = [];
      for (const a of areas) {
        const style = { color: green, weight: 2.5, fillColor: green, fillOpacity: 0.08, interactive: false };
        if (a.boundary) { L.polygon(a.boundary, style).addTo(map); pts.push(...a.boundary.map((p) => [p[0], p[1]] as [number, number])); }
        else {
          L.circle([a.center_lat, a.center_lng], { ...style, radius: a.radius_km * 1000 }).addTo(map);
          const dLat = a.radius_km / 110.574, dLng = a.radius_km / (111.32 * Math.cos((a.center_lat * Math.PI) / 180));
          pts.push([a.center_lat - dLat, a.center_lng - dLng], [a.center_lat + dLat, a.center_lng + dLng]);
        }
      }
      if (shop) {
        const icon = L.divIcon({ className: "", iconSize: [28, 28], iconAnchor: [14, 14],
          html: '<span style="display:flex;height:28px;width:28px;align-items:center;justify-content:center;border-radius:9999px;background:var(--color-ink);border:2px solid #fff;box-shadow:0 1px 4px rgb(0 0 0/.35)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6"/></svg></span>' });
        L.marker([shop.lat, shop.lng], { icon, interactive: false, keyboard: false }).addTo(map);
      }
      if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [18, 18], maxZoom: 15 });
      const m = map; setTimeout(() => { if (!gone) m.invalidateSize(); }, 80);
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; map?.remove(); };
  }, [areas, shop]);

  if (failed) return null;
  return (
    <figure className={cn("overflow-hidden rounded-lg border border-line bg-card shadow-card", className)}>
      <div className="relative isolate h-64 bg-surface-2 sm:h-80"><div ref={box} className="absolute inset-0" role="img" aria-label="Map of the delivery area" /></div>
      <figcaption className="flex items-center gap-2 border-t border-line px-3 py-2 text-xs text-ink-3">
        <span aria-hidden className="inline-block h-3 w-3 rounded-[3px] border-2 border-brand-600 bg-brand-50" />
        We deliver to addresses inside the green outline. Your address is checked on the map before you pay.
      </figcaption>
    </figure>
  );
}
