"use client";
import * as React from "react";
import { APIProvider, AdvancedMarker, Map, useMap } from "@vis.gl/react-google-maps";
import { Bike, LoaderCircle, LocateFixed, MapPinOff, WifiOff } from "lucide-react";
import { env, isMapsConfigured } from "@/lib/env";
import { isKeyRefused, listenForKeyRefusal, useKeyRefused } from "@/lib/maps-key";
import { cn } from "@/lib/utils";
import { useRiderStore, GPS_STALE_MS } from "./rider-store";
import { useNow } from "./use-now";
import { agoLabel, useNetworkOnline } from "./rider-shell";
import { MapNotice } from "./map-notice";
import type { DeliveryMapDemo } from "./delivery-map";
import { useT } from "@/lib/rider-i18n";
import dynamic from "next/dynamic";

// Development preview only: an OpenStreetMap stand-in for localhost, where the Google key does not answer. Never loaded by the live app.
const PreviewMap = dynamic(() => import("./preview-map").then((m) => m.PreviewMap), { ssr: false });

listenForKeyRefusal();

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
 * without a fix; it then says why in words (location blocked, no GPS on the phone, still waiting). Without a
 * Maps key it renders nothing and the waiting card says so. A refused key, no internet and a map that is
 * still loading each get their own line. The pin goes on only after the tiles have loaded (a refused key
 * otherwise throws when a marker is removed), and a fix older than 30 s is drawn grey as a last known place.
 */
export function MyLocationMap({ className, demo }: { className?: string; /** Development preview only. */ demo?: DeliveryMapDemo }) {
  const { t } = useT();
  const gps = useRiderStore((s) => s.gps);
  const now = useNow();
  const online = useNetworkOnline();
  const refusedLive = useKeyRefused();
  const refused = refusedLive || demo === "refused";
  const [refusedAtStart] = React.useState(() => isKeyRefused() || demo === "refused");
  const [tiles, setTiles] = React.useState(false);
  // Google's script is asked for only once there is a connection: a load that fails offline is never retried by the loader.
  const [wanted, setWanted] = React.useState(false);
  if (online && !wanted) setWanted(true);
  const lat = gps.fix?.lat, lng = gps.fix?.lng;
  const at = React.useMemo(() => (typeof lat === "number" && typeof lng === "number" ? { lat, lng } : null), [lat, lng]);
  const age = gps.fix && now ? Math.max(0, now - gps.fix.at) : null;
  const old = age != null && age > GPS_STALE_MS;
  // Nothing is added to or taken off a map Google has refused: the pin stays as it was when the refusal came.
  const [held, setHeld] = React.useState({ at, old });
  if (!refused && (held.at !== at || held.old !== old)) setHeld({ at, old });
  const pin = refused ? held : { at, old };

  const configured = demo ? demo !== "nokey" : isMapsConfigured();
  if (!configured) return null;
  const box = "flex h-full items-center justify-center bg-surface-2 px-5";
  const off = <MapPinOff className="h-5 w-5" aria-hidden />;
  if (refusedAtStart) return <div className={className}><div className={box}><MapNotice compact icon={off} title={t("map.refusedTitle")} /></div></div>;
  if (!at) {
    return (
      <div className={className}>
        <div className={box}>
          {gps.status === "denied" ? <MapNotice compact icon={off} title={t("gps.blocked")} body={t("map.gpsDeniedHint")} />
            : gps.status === "unavailable" ? <MapNotice compact icon={off} title={t("gps.none")} />
            : <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-3"><LocateFixed className="h-5 w-5" aria-hidden />{t("map.waitingGps")}</p>}
        </div>
      </div>
    );
  }
  const showing = demo === "blank" || (tiles && !refused);
  return (
    <div className={className}>
      <div className="relative h-full overflow-hidden bg-surface-2">
        {demo === "blank" ? (
          <PreviewMap className="h-full w-full" pins={[{ at, kind: "rider", label: old ? t("map.lastKnown") : t("map.you"), old }]} />
        ) : wanted && !demo ? (
          <APIProvider apiKey={env.mapsKey}>
            <Map defaultCenter={at} defaultZoom={16} mapId={env.mapsMapId} gestureHandling="cooperative" disableDefaultUI clickableIcons={false}
              onTilesLoaded={() => { if (!isKeyRefused()) setTiles(true); }} className="h-full w-full">
              {tiles && pin.at ? (
                <>
                  <AdvancedMarker position={pin.at} title={pin.old ? t("map.lastKnown") : t("map.you")} zIndex={5}>
                    <span className="relative flex h-10 w-10 items-center justify-center">
                      {pin.old ? null : <span className="absolute inset-0 rounded-full bg-brand-600/25 motion-safe:animate-ping motion-safe:[animation-duration:2.4s]" aria-hidden />}
                      <span className={cn("relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-white text-white shadow-float", pin.old ? "bg-ink-3" : "bg-brand-600")}><Bike className="h-4.5 w-4.5" aria-hidden /></span>
                    </span>
                  </AdvancedMarker>
                  {refused ? null : <Follow at={pin.at} />}
                </>
              ) : null}
            </Map>
          </APIProvider>
        ) : null}
        {!showing && !refused ? (
          <div className={cn("absolute inset-0", box)}>
            {!online ? <MapNotice compact icon={<WifiOff className="h-5 w-5" aria-hidden />} title={t("map.offlineTitle")} body={t("map.offlineBody")} />
              : <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-3 motion-safe:animate-pulse-soft"><LoaderCircle className="h-5 w-5 motion-safe:animate-spin" aria-hidden />{t("map.loading")}</p>}
          </div>
        ) : null}
        {/* Laid over the map, never swapped in: a marker removed from a map Google refused throws. */}
        {refused ? <div className={cn("absolute inset-0 z-10", box)}><MapNotice compact icon={off} title={t("map.refusedTitle")} /></div> : null}
        {showing ? (
          <span className={cn("pointer-events-none absolute left-2 top-2 rounded-full bg-card/95 px-2.5 py-1 text-[12px] font-semibold shadow-sm", old ? "text-warning" : "text-ink-2")}>
            {old && age != null ? t("map.gpsOld", { ago: agoLabel(age, t) }) : gps.fix?.accuracy ? t("map.accuracy", { m: Math.round(gps.fix.accuracy) }) : t("map.you")}
          </span>
        ) : null}
      </div>
    </div>
  );
}
