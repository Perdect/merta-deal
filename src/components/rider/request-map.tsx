"use client";
import * as React from "react";
import { APIProvider, AdvancedMarker, Map, useMap } from "@vis.gl/react-google-maps";
import { Bike, MapPin, Store as StoreIcon } from "lucide-react";
import { env, isMapsConfigured } from "@/lib/env";
import { isKeyRefused, listenForKeyRefusal } from "@/lib/maps-key";

listenForKeyRefusal();
import { RoadRouteLine, type RoadRoute } from "@/components/shop/tracking/road-route";

type Point = { lat: number; lng: number };

/** Keeps every point in view; the map is a picture of the trip, not something to pan. */
function Fit({ points }: { points: Point[] }) {
  const map = useMap();
  const key = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join("|");
  React.useEffect(() => {
    if (!map || points.length === 0) return;
    if (points.length === 1) { map.setCenter(points[0]); map.setZoom(15); return; }
    const b = new google.maps.LatLngBounds(); points.forEach((p) => b.extend(p));
    map.fitBounds(b, { top: 36, bottom: 28, left: 28, right: 28 });
  }, [map, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

const pin = (bg: string, icon: React.ReactNode) => (
  <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-white shadow-float" style={{ backgroundColor: bg }}>{icon}</span>
);

/**
 * The trip on a request card, as delivery-partner apps show it: the shop, the drop point (rounded to about
 * 100 m: the exact door is only sent after accepting), the rider when the phone has a fresh fix, and the
 * road route from the shop to the drop when Google returned one. Not interactive. Nothing is drawn that
 * was not given; without a Maps key or a drop point it renders nothing and the card's text carries it.
 * Pins go on only after the tiles have loaded (a refused key otherwise throws when a marker is removed).
 */
export function RequestMap({ shop, drop, rider, route, className, children }: { shop: Point; drop: Point | null; rider: Point | null; route: RoadRoute | null; className?: string; children?: React.ReactNode }) {
  const [tiles, setTiles] = React.useState(false);
  if (!isMapsConfigured() || !drop) return null;
  const points = [shop, drop, ...(rider ? [rider] : [])];
  return (
    <div className={className}>
      <APIProvider apiKey={env.mapsKey}>
        <Map defaultCenter={drop} defaultZoom={14} mapId={env.mapsMapId} gestureHandling="none" disableDefaultUI clickableIcons={false} keyboardShortcuts={false}
          onTilesLoaded={() => { if (!isKeyRefused()) setTiles(true); }} className="h-full w-full">
          {tiles ? (
            <>
              {route ? <RoadRouteLine route={route} tone="blue" /> : null}
              <AdvancedMarker position={shop} title="Warehouse">{pin("#15803d", <StoreIcon className="h-4 w-4" aria-hidden />)}</AdvancedMarker>
              <AdvancedMarker position={drop} title="Drop area">{pin("#c2410c", <MapPin className="h-4 w-4" aria-hidden />)}</AdvancedMarker>
              {rider ? <AdvancedMarker position={rider} title="You" zIndex={5}>{pin("#1f2933", <Bike className="h-4 w-4" aria-hidden />)}</AdvancedMarker> : null}
              <Fit points={points} />
            </>
          ) : null}
        </Map>
      </APIProvider>
      {children}
    </div>
  );
}
