"use client";
import * as React from "react";
import { APIProvider, Map, AdvancedMarker, useMap } from "@vis.gl/react-google-maps";
import { Bike, Store as StoreIcon, Home, Navigation, MapPinOff } from "lucide-react";
import { env, isMapsConfigured } from "@/lib/env";
import type { TrackingLocation } from "@/types/app";
import { cn, haversineKm, timeAgo } from "@/lib/utils";
import { useRoadRoute } from "@/components/shop/tracking/road-route";
import { isKeyRefused, listenForKeyRefusal } from "@/lib/maps-key";

listenForKeyRefusal();

type Point = { lat: number; lng: number };
type Props = { store: Point & { name: string }; customer: Point | null; rider: TrackingLocation | null; trail: Point[]; className?: string; showRoute?: boolean; /** Where the road route goes (default the customer); "store" = from the rider to the shop. */ routeTo?: "store" | "customer" };

/**
 * Live delivery map. Uses Google Maps when NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is set. Without a key it
 * renders an honest fallback (distance, last GPS fix, open-in-maps link) — never a fake map.
 */
export function LiveMap(props: Props) {
  // Pins go on once the tiles have loaded with a key Google accepted, and then stay: adding or removing a
  // marker on a map whose key was refused throws and took the whole screen to the error page.
  const [pins, setPins] = React.useState(false);
  if (!isMapsConfigured()) return <MapFallback {...props} />;
  return (
    <APIProvider apiKey={env.mapsKey}>
      <div className={cn("overflow-hidden rounded-lg border border-line", props.className)}>
        <Map defaultCenter={props.store} defaultZoom={14} mapId={env.mapsMapId} gestureHandling="greedy" disableDefaultUI className="h-64 w-full sm:h-80"
          onTilesLoaded={() => { if (!isKeyRefused()) setPins(true); }}>
          {pins ? <>
          <AdvancedMarker position={props.store} title={props.store.name}><Pin icon={<StoreIcon className="h-4 w-4" />} color="#329537" /></AdvancedMarker>
          {props.customer ? <AdvancedMarker position={props.customer} title="Delivery address"><Pin icon={<Home className="h-4 w-4" />} color="#2563EB" /></AdvancedMarker> : null}
          {props.rider ? <AdvancedMarker position={{ lat: props.rider.lat, lng: props.rider.lng }} title="Rider"><Pin icon={<Bike className="h-4 w-4" />} color="#F2A93B" pulse /></AdvancedMarker> : null}
          <FitAndTrail store={props.store} customer={props.customer} rider={props.rider} trail={props.trail} showRoute={props.showRoute} routeTo={props.routeTo} />
          </> : null}
        </Map>
      </div>
    </APIProvider>
  );
}

/** The round map marker shared by every delivery map. */
export function Pin({ icon, color, pulse }: { icon: React.ReactNode; color: string; pulse?: boolean }) {
  return <span className={cn("flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-white shadow-float", pulse && "animate-pulse-soft")} style={{ backgroundColor: color }}>{icon}</span>;
}

/**
 * Keeps the points in view and draws what is real: the trail of GPS fixes received, and Google's road
 * route when the Routes call answers. `store` may be missing (a pickup point without coordinates):
 * it is then simply left out, never replaced by a made-up position. `refit` re-runs the fit on demand.
 */
export function FitAndTrail({ store, customer, rider, trail, showRoute, routeTo = "customer", padding = 60, refit = 0 }: Omit<Props, "className" | "store"> & { store: Point | null; padding?: number | google.maps.Padding; refit?: number }) {
  const map = useMap();
  const polyRef = React.useRef<google.maps.Polyline | null>(null);
  React.useEffect(() => {
    if (!map) return;
    const pts: Point[] = [store, customer, rider ? { lat: rider.lat, lng: rider.lng } : null].filter((x): x is Point => Boolean(x));
    if (pts.length === 0) return;
    if (pts.length === 1) { map.setCenter(pts[0]); map.setZoom(16); return; }
    const b = new google.maps.LatLngBounds(); for (const pt of pts) b.extend(pt);
    map.fitBounds(b, padding);
  }, [map, store?.lat, store?.lng, customer?.lat, customer?.lng, rider?.lat, rider?.lng, refit]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (!map) return;
    polyRef.current?.setMap(null);
    if (trail.length > 1) { polyRef.current = new google.maps.Polyline({ path: trail, strokeColor: "#F2A93B", strokeOpacity: 0.9, strokeWeight: 4, map }); }
    return () => polyRef.current?.setMap(null);
  }, [map, trail]);
  // Google's road route (Routes API through /api/maps/eta; the older Directions service is not enabled on
  // this key, so it never drew anything): from the rider when there is a fix, else from the store.
  // To the shop: only from a real fix (there is no route from the shop to itself).
  const origin = rider ? { lat: rider.lat, lng: rider.lng } : routeTo === "store" ? null : store;
  const dest = routeTo === "store" ? store : customer;
  const route = useRoadRoute(showRoute ? origin : null, showRoute ? dest : null);
  React.useEffect(() => {
    if (!map || !route || route.path.length < 2) return;
    const casing = new google.maps.Polyline({ map, path: route.path, clickable: false, strokeColor: "#ffffff", strokeOpacity: 0.95, strokeWeight: 9, zIndex: 2 });
    const line = new google.maps.Polyline({ map, path: route.path, clickable: false, strokeColor: "#15803d", strokeOpacity: 1, strokeWeight: 5, zIndex: 3 });
    return () => { casing.setMap(null); line.setMap(null); };
  }, [map, route]);
  return null;
}

function MapFallback({ store, customer, rider, className }: Props) {
  const dest = customer ?? store;
  const km = rider ? haversineKm(rider.lat, rider.lng, dest.lat, dest.lng) : null;
  const dirUrl = `https://www.google.com/maps/dir/?api=1&origin=${rider ? `${rider.lat},${rider.lng}` : `${store.lat},${store.lng}`}&destination=${dest.lat},${dest.lng}&travelmode=driving`;
  return (
    <div className={cn("rounded-lg border border-dashed border-line-2 bg-surface p-4", className)}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-3"><MapPinOff className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1 text-sm">
          {rider ? (
            <>
              <p className="font-semibold text-ink">Rider is about {km!.toFixed(1)} km away <span className="font-normal text-ink-3">(straight-line estimate)</span></p>
              <p className="text-xs text-ink-3">Last GPS update {timeAgo(rider.recorded_at)}{rider.speed_mps ? ` · ${Math.round(rider.speed_mps * 3.6)} km/h` : ""}{rider.accuracy_m ? ` · ±${Math.round(rider.accuracy_m)} m` : ""}</p>
            </>
          ) : <p className="font-semibold text-ink">Live rider location will appear here once a rider is on the way.</p>}
          <p className="mt-1 text-xs text-ink-3">Interactive map requires a Google Maps API key (NEXT_PUBLIC_GOOGLE_MAPS_API_KEY). GPS updates still stream in real time.</p>
          <a href={dirUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700"><Navigation className="h-3.5 w-3.5" /> Open route in Google Maps</a>
        </div>
      </div>
    </div>
  );
}
