"use client";
import * as React from "react";
import { APIProvider, AdvancedMarker, Map, useMap } from "@vis.gl/react-google-maps";
import { Bike, LocateFixed } from "lucide-react";
import { env, isMapsConfigured } from "@/lib/env";
import { isKeyRefused, listenForKeyRefusal } from "@/lib/maps-key";

listenForKeyRefusal();
import { useRiderStore } from "./rider-store";
import { useT } from "@/lib/rider-i18n";

type Point = { lat: number; lng: number };

/** Keeps the rider in the middle as new fixes arrive (moves only when the fix moved ~20 m or more). */
function Follow({ at }: { at: Point }) {
  const map = useMap();
  const last = React.useRef<Point | null>(null);
  React.useEffect(() => {
    if (!map) return;
    const l = last.current;
    if (l && Math.abs(l.lat - at.lat) < 0.0002 && Math.abs(l.lng - at.lng) < 0.0002) return;
    last.current = at;
    map.panTo(at);
  }, [map, at]);
  return null;
}

/**
 * "You are here" on the waiting screen: this phone's own latest GPS fix on a small map. Nothing is drawn
 * without a fix (it says it is waiting for GPS instead), and nothing without a Maps key. The pin goes on
 * only after the tiles have loaded (a refused key otherwise throws when a marker is removed).
 */
export function MyLocationMap({ className }: { className?: string }) {
  const { t } = useT();
  const fix = useRiderStore((s) => s.gps.fix);
  const [tiles, setTiles] = React.useState(false);
  const at = React.useMemo(() => (fix ? { lat: fix.lat, lng: fix.lng } : null), [fix]);
  if (!isMapsConfigured()) return null;
  if (!at) {
    return (
      <div className={className}>
        <div className="flex h-full items-center justify-center gap-2 rounded-2xl bg-surface-2 text-[14px] font-semibold text-ink-3">
          <LocateFixed className="h-5 w-5" aria-hidden />{t("map.waitingGps")}
        </div>
      </div>
    );
  }
  return (
    <div className={className}>
      <div className="relative h-full overflow-hidden rounded-2xl">
        <APIProvider apiKey={env.mapsKey}>
          <Map defaultCenter={at} defaultZoom={16} mapId={env.mapsMapId} gestureHandling="cooperative" disableDefaultUI clickableIcons={false}
            onTilesLoaded={() => { if (!isKeyRefused()) setTiles(true); }} className="h-full w-full">
            {tiles ? (
              <>
                <AdvancedMarker position={at} title={t("map.you")} zIndex={5}>
                  <span className="relative flex h-10 w-10 items-center justify-center">
                    <span className="absolute inset-0 rounded-full bg-brand-600/25 motion-safe:animate-ping motion-safe:[animation-duration:2.4s]" aria-hidden />
                    <span className="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-brand-600 text-white shadow-float"><Bike className="h-4.5 w-4.5" aria-hidden /></span>
                  </span>
                </AdvancedMarker>
                <Follow at={at} />
              </>
            ) : null}
          </Map>
        </APIProvider>
        {fix?.accuracy ? <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-card/95 px-2.5 py-1 text-[12px] font-semibold text-ink-2 shadow-sm">{t("map.accuracy", { m: Math.round(fix.accuracy) })}</span> : null}
      </div>
    </div>
  );
}
