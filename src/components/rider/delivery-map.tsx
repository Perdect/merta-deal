"use client";
import * as React from "react";
import { APIProvider, AdvancedMarker, Map, useMap } from "@vis.gl/react-google-maps";
import { Bike, ExternalLink, Home, LoaderCircle, MapPinOff, Maximize, Maximize2, RefreshCw, Store as StoreIcon, WifiOff, X } from "lucide-react";
import { env, isMapsConfigured } from "@/lib/env";
import { isKeyRefused, listenForKeyRefusal, useKeyRefused } from "@/lib/maps-key";
import { RoadRouteLine, type RoadRoute } from "@/components/shop/tracking/road-route";
import { cn } from "@/lib/utils";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useT } from "@/lib/rider-i18n";
import { useRiderStore, GPS_STALE_MS } from "./rider-store";
import { useNow } from "./use-now";
import { agoLabel, useNetworkOnline } from "./rider-shell";
import { MapNotice, mapNoticeLink } from "./map-notice";
import dynamic from "next/dynamic";

// Development preview only: an OpenStreetMap stand-in for localhost, where the Google key does not answer. Never loaded by the live app.
const PreviewMap = dynamic(() => import("./preview-map").then((m) => m.PreviewMap), { ssr: false });

listenForKeyRefusal();

type Point = { lat: number; lng: number };
/**
 * Development preview only (`/dev-preview/rider`): force a state that cannot be reached on localhost.
 * `blank` stands in for the Google map (the Maps key works on mertadeal.com only) with `PreviewMap`: the same
 * sample points on OpenStreetMap tiles, labelled as a preview, so the screen can be checked with a map in it.
 */
export type DeliveryMapDemo = "nokey" | "refused" | "loading" | "blank";

/** A point with real numbers, stable while its coordinates are (a marker is not re-set every clock tick). */
function usePoint(p: Point | null | undefined): Point | null {
  const lat = p?.lat, lng = p?.lng;
  return React.useMemo(() => (typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null), [lat, lng]);
}

/** The value as it was when `hold` began: nothing is added to or taken off a map Google has refused (that throws). */
function useHeld<T>(value: T, hold: boolean): T {
  const [kept, setKept] = React.useState(value);
  if (!hold && kept !== value) setKept(value);
  return hold ? kept : value;
}

/** Keeps the leg in hand in view. Re-fits when a point has moved about 100 m, not on every GPS fix. */
function Fit({ points, full, pad = 0 }: { points: Point[]; /** The map fills the screen: fitted again once it has its new size. */ full: boolean; /** Pixels of the map's lower part that a sheet covers: the leg is fitted above it. */ pad?: number }) {
  const map = useMap();
  const key = points.map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`).join("|");
  React.useEffect(() => {
    if (!map || points.length === 0) return;
    let once: google.maps.MapsEventListener | null = null;
    // A beat later, so a map that has just changed size (full screen and back) is fitted to the size it has now.
    const id = setTimeout(() => {
      if (points.length === 1) { map.setCenter(points[0]); map.setZoom(16); return; }
      const b = new google.maps.LatLngBounds(); points.forEach((p) => b.extend(p));
      // Top: the notes over the map. Bottom: the details sheet covers the map's last 24 px (full screen: the distance line).
      map.fitBounds(b, full ? { top: 110, bottom: 120, left: 48, right: 48 } : pad ? { top: 52, bottom: pad + 20, left: 40, right: 40 } : { top: 72, bottom: 60, left: 44, right: 44 });
      // Two points a few metres apart (the rider at the door) would zoom to rooftop level.
      once = google.maps.event.addListenerOnce(map, "idle", () => { if ((map.getZoom() ?? 0) > 17) map.setZoom(17); });
    }, 120);
    return () => { clearTimeout(id); if (once) google.maps.event.removeListener(once); };
  }, [map, key, full, pad]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** A stop on the map: the one the rider is heading to is larger and carries its name. */
function StopPin({ kind, next, label }: { kind: "shop" | "drop"; next: boolean; label: string }) {
  const Icon = kind === "shop" ? StoreIcon : Home;
  return (
    <span className="flex flex-col items-center">
      <span className={cn("flex items-center justify-center rounded-full border-2 border-white text-white shadow-float", kind === "shop" ? "bg-success" : "bg-info", next ? "h-11 w-11" : "h-8 w-8 opacity-90")}>
        <Icon className={next ? "h-5 w-5" : "h-4 w-4"} aria-hidden />
      </span>
      {next ? <span className="mt-1 max-w-[140px] truncate rounded-full bg-card px-2 py-0.5 text-[12px] font-bold leading-tight text-ink shadow-sm">{label}</span> : null}
    </span>
  );
}

/** This phone on the map. A fix older than 30 s is drawn grey and still: a last known place, not "here now". */
function RiderPin({ old }: { old: boolean }) {
  return (
    <span className="relative flex h-11 w-11 items-center justify-center">
      {old ? null : <span className="absolute inset-0 rounded-full bg-brand-600/25 motion-safe:animate-ping motion-safe:[animation-duration:2.4s]" aria-hidden />}
      <span className={cn("relative flex h-10 w-10 items-center justify-center rounded-full border-[3px] border-white text-white shadow-float", old ? "bg-ink-3" : "bg-brand-600")}><Bike className="h-5 w-5" aria-hidden /></span>
    </span>
  );
}

type Note = { tone: "danger" | "warn" | "muted"; icon: React.ReactNode; text: string; hint?: string };

export type DeliveryMapProps = {
  /** The pickup point; null when the server sent no usable coordinates for it. */
  shop: Point | null;
  /** The customer's pin: sent by `rider_assignments()` only for a delivery this rider has accepted, and null for an address saved without one. */
  customer: Point | null;
  shopName: string;
  /** The stop the rider is heading to. */
  next: "store" | "customer";
  /** Google's road route for this leg, when the Routes call answered; never a guess. */
  route: RoadRoute | null;
  /** The leg is still ahead (the order is being collected): drawn lighter. */
  routeMuted?: boolean;
  /** `tall` while riding to a stop (about 42% of the screen), `short` while collecting or at the door, `fill` = the whole of its parent (the map-first ride screen, where a sheet lies over its lower part). */
  size: "tall" | "short" | "fill";
  /** `fill` only: how many pixels of the map's lower part the sheet covers now. Pins and the route are fitted above it. */
  padBottom?: number;
  /** In-app navigation is open on top: its map is the one Google map on screen, this one is put away. */
  paused?: boolean;
  /** The next stop in the phone's own maps app; null when that stop has no coordinates. */
  openUrl: string | null;
  /** A real distance worded by the caller ("1.3 km · straight line from your GPS"), for when no map can draw. */
  distance: string | null;
  demo?: DeliveryMapDemo;
};

/**
 * The map at the top of an active delivery: the warehouse, the customer's pin and this phone's own GPS fix,
 * with Google's road route for the leg in hand when it was really calculated. Everything drawn is data the
 * app holds; when something is missing the map says which thing, in plain words, and what still works:
 *   no Maps key / Google refused the key  → a notice instead of a map, with "Open in maps app"
 *   no internet before the map loaded     → a notice; the map is asked for once the connection is back
 *   still loading / slow                  → "Loading the map…", then a Reload offer
 *   location blocked, no GPS, no fix yet  → the stops are drawn, a note says the rider is not on the map
 *   an old fix                            → a grey, still pin marked as the last known place
 *   customer address without a pin        → a note; the written address in the sheet below is the guide
 * Pins go on only after the tiles have loaded with a key Google accepted, and nothing is added or removed
 * once a key is refused (that throws); a refusal that arrives later is drawn over the map, never swapped in.
 */
export function DeliveryMapPanel({ shop, customer, shopName, next, route, routeMuted = false, size, padBottom = 0, paused = false, openUrl, distance, demo }: DeliveryMapProps) {
  const { t } = useT();
  const gps = useRiderStore((s) => s.gps);
  const now = useNow();
  const online = useNetworkOnline();
  const refusedLive = useKeyRefused();
  const refused = refusedLive || demo === "refused";
  const [refusedAtStart] = React.useState(() => isKeyRefused() || demo === "refused");
  // A preview state stands in for the key's real answer; the app itself never passes `demo`.
  const configured = demo ? demo !== "nokey" : isMapsConfigured();
  const blank = demo === "blank";
  const mount = !demo;
  const [tiles, setTiles] = React.useState(false);
  const [moved, setMoved] = React.useState(false);
  const [slow, setSlow] = React.useState(false);
  // Owner, 26 Dec 2026: the rider can open this same map over the whole screen (the same pins and route, nothing
  // added); the phone's Back and the close button bring the delivery step back.
  const [full, setFull] = React.useState(false);
  const closeFull = React.useCallback(() => { setFull(false); setMoved(false); }, []);
  useBackToClose(full, closeFull);
  // Google's script is asked for only once there is a connection: a load that fails offline is never retried by the loader.
  const [wanted, setWanted] = React.useState(false);
  if (online && !wanted) setWanted(true);
  React.useEffect(() => {
    if (!mount || !wanted || tiles || refused) return;
    const id = setTimeout(() => setSlow(true), 12_000);
    return () => clearTimeout(id);
  }, [mount, wanted, tiles, refused]);

  const shopPt = usePoint(shop);
  const dropPt = usePoint(customer);
  const riderPt = usePoint(gps.fix);
  const age = gps.fix && now ? Math.max(0, now - gps.fix.at) : null;
  const old = age != null && age > GPS_STALE_MS;
  const dest = next === "store" ? shopPt : dropPt;
  // In view: the rider and the next stop; without one of them, everything that is known.
  const frame = React.useMemo(() => (riderPt && dest ? [riderPt, dest] : [shopPt, dropPt, riderPt].filter((p): p is Point => Boolean(p))), [riderPt, dest, shopPt, dropPt]);
  const drawnNow = React.useMemo(() => ({ shop: shopPt, drop: dropPt, rider: riderPt, old, route }), [shopPt, dropPt, riderPt, old, route]);
  const drawn = useHeld(drawnNow, refused);

  const fill = size === "fill";
  // The sheet's height is rounded so a pixel of difference does not fit the map again.
  const pad = fill && !full ? Math.round(padBottom / 8) * 8 : 0;
  const height = fill ? "h-full" : size === "tall" ? "h-[clamp(170px,calc(100dvh-468px),380px)]" : "h-[26dvh] min-h-[176px] max-h-[240px]";
  if (paused && full) setFull(false);
  if (paused) return <div className={cn("w-full bg-surface-2", height)} aria-hidden />;

  const extras = (
    <>
      {distance ? <p className="mt-1.5 text-[14px] font-bold text-ink">{distance}</p> : null}
      {openUrl ? <a href={openUrl} target="_blank" rel="noreferrer" className={mapNoticeLink}><ExternalLink className="h-4 w-4" aria-hidden />{t("map.openApp")}</a> : null}
    </>
  );
  const off = <MapPinOff className="h-5 w-5" aria-hidden />;

  // No map can be drawn at all: a notice takes its place (its own height, so the screen is not half empty).
  const cannot = !blank && !configured ? { title: t("map.noKeyTitle"), body: t("map.noKeyBody") }
    : !blank && refusedAtStart ? { title: t("map.refusedTitle"), body: t("map.refusedBody") }
    : frame.length === 0 ? { title: t("map.noPointsTitle"), body: t("map.noPointsBody") }
    : null;
  if (cannot) {
    return (
      <div role="group" aria-label={t("map.label")} className={cn("w-full bg-surface-2 px-5 pb-12 pt-6", fill && "h-full")}>
        <MapNotice icon={off} title={cannot.title} body={cannot.body}>{extras}</MapNotice>
      </div>
    );
  }

  const notes: Note[] = [];
  if (!online) notes.push({ tone: "danger", icon: <WifiOff className="h-4 w-4" aria-hidden />, text: t("map.noInternet") });
  if (gps.status === "denied" && !riderPt) notes.push({ tone: "danger", icon: <MapPinOff className="h-4 w-4" aria-hidden />, text: t("map.gpsDenied"), hint: t("map.gpsDeniedHint") });
  else if (gps.status === "unavailable" && !riderPt) notes.push({ tone: "danger", icon: <MapPinOff className="h-4 w-4" aria-hidden />, text: t("map.gpsNone") });
  else if (!riderPt) notes.push({ tone: "muted", icon: <LoaderCircle className="h-4 w-4 motion-safe:animate-spin" aria-hidden />, text: t("map.waitingGps") });
  else if (old && age != null) notes.push({ tone: "warn", icon: <Bike className="h-4 w-4" aria-hidden />, text: t("map.gpsOld", { ago: agoLabel(age, t) }) });
  if (next === "customer" && !dropPt) notes.push({ tone: "warn", icon: <MapPinOff className="h-4 w-4" aria-hidden />, text: t("map.noDropPin") });

  const showing = blank || (tiles && !refused);
  return (
    <div role="group" aria-label={t("map.label")} className={cn("w-full overflow-hidden bg-surface-2", full ? "fixed inset-0 z-[46] h-dvh" : cn("relative", height))}>
      {blank ? (
        <PreviewMap key={full ? "full" : "panel"} padBottom={pad} className="h-full w-full" route={drawn.route?.path ?? null} link={riderPt && dest ? [riderPt, dest] : shopPt && dropPt ? [shopPt, dropPt] : null}
          pins={[
            ...(shopPt ? [{ at: shopPt, kind: "shop" as const, label: t("map.pinShop"), next: next === "store" }] : []),
            ...(dropPt ? [{ at: dropPt, kind: "drop" as const, label: t("map.pinDrop"), next: next === "customer" }] : []),
            ...(riderPt ? [{ at: riderPt, kind: "rider" as const, label: old ? t("map.lastKnown") : t("map.you"), old }] : []),
          ]} />
      ) : wanted && mount ? (
        <APIProvider apiKey={env.mapsKey}>
          <Map defaultCenter={frame[0]} defaultZoom={15} mapId={env.mapsMapId} gestureHandling={full || fill ? "greedy" : "cooperative"} disableDefaultUI clickableIcons={false}
            onTilesLoaded={() => { if (!isKeyRefused()) setTiles(true); }} onDragstart={() => setMoved(true)} className="h-full w-full">
            {tiles ? (
              <>
                {drawn.route ? <RoadRouteLine route={drawn.route} muted={routeMuted} tone="blue" /> : null}
                {drawn.shop ? <AdvancedMarker position={drawn.shop} title={shopName} zIndex={next === "store" ? 4 : 3}><StopPin kind="shop" next={next === "store"} label={t("map.pinShop")} /></AdvancedMarker> : null}
                {drawn.drop ? <AdvancedMarker position={drawn.drop} title={t("map.pinDrop")} zIndex={next === "customer" ? 4 : 3}><StopPin kind="drop" next={next === "customer"} label={t("map.pinDrop")} /></AdvancedMarker> : null}
                {drawn.rider ? <AdvancedMarker position={drawn.rider} title={drawn.old ? t("map.lastKnown") : t("map.you")} zIndex={6}><RiderPin old={drawn.old} /></AdvancedMarker> : null}
                {moved || refused ? null : <Fit points={frame} full={full} pad={pad} />}
              </>
            ) : null}
          </Map>
        </APIProvider>
      ) : null}

      {/* Until the tiles are in: why there is no picture yet. Drawn over the map, which keeps loading underneath. */}
      {!showing && !refused ? (
        <div className="absolute inset-0 flex items-center justify-center bg-surface-2 px-5" style={{ paddingBottom: pad + 24 }}>
          {!online ? <MapNotice compact icon={<WifiOff className="h-5 w-5" aria-hidden />} title={t("map.offlineTitle")} body={t("map.offlineBody")}>{extras}</MapNotice>
            : slow ? (
              <MapNotice compact icon={off} title={t("map.refusedTitle")} body={t("map.slow")}>
                <button type="button" onClick={() => window.location.reload()} className={mapNoticeLink}><RefreshCw className="h-4 w-4" aria-hidden />{t("map.reload")}</button>
              </MapNotice>
            )
            : <p role="status" className="flex items-center gap-2 text-[15px] font-semibold text-ink-3 motion-safe:animate-pulse-soft"><LoaderCircle className="h-5 w-5 motion-safe:animate-spin" aria-hidden />{t("map.loading")}</p>}
        </div>
      ) : null}

      {/* Google refused the key after the map was up: laid over it, never swapped (a marker removed from a refused map throws). */}
      {refused && !blank ? (
        <div className="absolute inset-0 z-[1] flex items-center justify-center bg-surface-2 px-5" style={{ paddingBottom: pad + 24 }}>
          <MapNotice compact icon={off} title={t("map.refusedTitle")} body={t("map.refusedBody")}>{extras}</MapNotice>
        </div>
      ) : null}

      {/* What the map cannot show right now, in words: at most two notes, the most pressing first. */}
      {showing && notes.length ? (
        <ul className="pointer-events-none absolute left-3 right-[68px] flex flex-col items-start gap-1.5" style={{ top: full ? "calc(env(safe-area-inset-top) + 12px)" : 12 }} aria-live="polite">
          {notes.slice(0, 2).map((n) => (
            <li key={n.text} className={cn("flex max-w-full items-start gap-2 rounded-2xl bg-card/95 px-3 py-2 text-[13px] font-bold leading-snug shadow-float",
              n.tone === "danger" ? "text-danger" : n.tone === "warn" ? "text-warning" : "text-ink-2")}>
              <span className="mt-0.5 shrink-0">{n.icon}</span>
              <span className="min-w-0">{n.text}{n.hint ? <span className="block font-semibold text-ink-2">{n.hint}</span> : null}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {/* The rider moved the map: one tap brings the whole leg back into view. */}
      {showing && moved ? (
        <button type="button" onClick={() => setMoved(false)} className={cn("absolute right-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-card px-4 text-[14px] font-bold text-ink shadow-float select-none active:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600", full ? "bottom-[calc(env(safe-area-inset-bottom)+84px)]" : !fill && "bottom-9")} style={fill && !full ? { bottom: pad + 12 } : undefined}>
          <Maximize className="h-4 w-4 text-brand-700" aria-hidden />{t("map.recenter")}
        </button>
      ) : null}

      {/* Full screen and back: the same map, only larger. */}
      {showing ? (
        <button type="button" onClick={() => { if (full) closeFull(); else { setMoved(false); setFull(true); } }} aria-label={full ? t("map.closeFull") : t("map.fullScreen")} aria-pressed={full}
          className="absolute right-3 flex h-12 w-12 items-center justify-center rounded-full bg-card text-ink shadow-float select-none active:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          style={{ top: full ? "calc(env(safe-area-inset-top) + 12px)" : 12 }}>
          {full ? <X className="h-6 w-6" aria-hidden /> : <Maximize2 className="h-5 w-5 text-brand-700" aria-hidden />}
        </button>
      ) : null}

      {/* Full screen has no sheet under it: the real distance of the leg, when there is one, and the way back. */}
      {showing && full ? (
        <div className="absolute inset-x-3 flex items-center gap-3 rounded-[20px] bg-card px-4 py-3 shadow-float" style={{ bottom: "calc(env(safe-area-inset-bottom) + 12px)" }}>
          <p className="min-w-0 flex-1 text-[15px] font-bold leading-snug text-ink">{distance ?? t("map.label")}</p>
          <button type="button" onClick={closeFull} className="flex h-12 shrink-0 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-[15px] font-bold text-ink select-none active:bg-line">
            <X className="h-5 w-5" aria-hidden />{t("map.closeFullShort")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
