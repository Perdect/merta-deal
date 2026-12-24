"use client";
import * as React from "react";
import { APIProvider, Map, AdvancedMarker } from "@vis.gl/react-google-maps";
import { Bike, Home, MapPinOff, Store as StoreIcon } from "lucide-react";
import { env, isMapsConfigured } from "@/lib/env";
import { isKeyRefused } from "@/lib/maps-key";
import { FitAndTrail, LiveMap, Pin } from "@/components/shop/live-map";
import { GPS_STALE_MS, gpsAgeWords, useNow, useRiderFix } from "@/hooks/use-order-realtime";
import type { TrackingLocation } from "@/types/app";

type Point = { lat: number; lng: number };
/**
 * The order page's map: shop, customer and the rider's real position, kept current.
 *
 * The page renders with the last fix the server read. New fixes come from the order's one Realtime
 * subscription (`OrderAdminActions` passes them to `publishRiderFix`), and a page refresh may bring a
 * newer one too; this component draws whichever is newest. Under the map it says how old that fix is,
 * counting up by itself. Past a minute it is a "last known location": the pin turns grey, stops
 * pulsing and is titled so, and the line under the map says the phone has not reported since.
 * No fix, no rider pin; a pickup point without coordinates is left off the map.
 */
export function OrderLiveMap({ assignmentId, riderOn, store, customer, initial }: {
  /** The delivery whose rider is shown; null while nobody has accepted. */ assignmentId: string | null;
  /** A rider has accepted or collected the order. */ riderOn: boolean;
  store: (Point & { name: string }) | null; customer: Point | null;
  /** The last fix the server read for this delivery. */ initial: TrackingLocation | null;
}) {
  const { fix, trail } = useRiderFix(riderOn ? assignmentId : null, riderOn ? initial : null);
  const now = useNow(1000);
  const age = fix && now ? Math.max(0, now - new Date(fix.recorded_at).getTime()) : null;
  const stale = age != null && age > GPS_STALE_MS;
  const [pins, setPins] = React.useState(false);

  return (
    <>
      {!isMapsConfigured() ? (
        // Without a Maps key the shared fallback still gives the distance and a route link; it needs the shop's coordinates.
        store ? <LiveMap store={store} customer={customer} rider={fix} trail={trail} className="rounded-none border-0" /> : (
          <div className="flex items-start gap-3 bg-surface p-4 text-sm">
            <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
            <div><p className="font-medium text-ink">Map view needs a Google Maps key</p><p className="text-xs text-ink-3">The rider&rsquo;s GPS updates still arrive; their age is shown below.</p></div>
          </div>
        )
      ) : !store && !customer && !fix ? (
        <div className="flex items-start gap-3 bg-surface p-4 text-sm">
          <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
          <div><p className="font-medium text-ink">Nothing to place on a map yet</p><p className="text-xs text-ink-3">The pickup point and this address have no map pin, and the rider has sent no GPS fix.</p></div>
        </div>
      ) : (
        <APIProvider apiKey={env.mapsKey}>
          <Map defaultCenter={store ?? customer ?? { lat: fix!.lat, lng: fix!.lng }} defaultZoom={14} mapId={env.mapsMapId} gestureHandling="greedy" disableDefaultUI className="h-64 w-full sm:h-80"
            onTilesLoaded={() => { if (!isKeyRefused()) setPins(true); }}>
            {/* Pins go on once the tiles have loaded with a key Google accepted: a marker on a refused map throws. */}
            {pins ? <>
              {store ? <AdvancedMarker position={store} title={store.name}><Pin icon={<StoreIcon className="h-4 w-4" />} color="var(--color-success)" /></AdvancedMarker> : null}
              {customer ? <AdvancedMarker position={customer} title="Delivery address"><Pin icon={<Home className="h-4 w-4" />} color="var(--color-info)" /></AdvancedMarker> : null}
              {fix ? <AdvancedMarker position={{ lat: fix.lat, lng: fix.lng }} title={stale ? "Rider: last known location" : "Rider"} zIndex={10}><Pin icon={<Bike className="h-4 w-4" />} color={stale ? "var(--color-ink-4)" : "var(--color-saffron-500)"} pulse={!stale} /></AdvancedMarker> : null}
              <FitAndTrail store={store} customer={customer} rider={fix} trail={trail} showRoute={riderOn} />
            </> : null}
          </Map>
        </APIProvider>
      )}
      {riderOn ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-line px-4 py-2.5 text-xs text-ink-3 sm:px-5">
          {!fix ? <><span className="h-2 w-2 shrink-0 rounded-full bg-line-2" aria-hidden /><span className="font-semibold text-ink-2">No GPS fix from the rider yet</span><span>The pin appears when their phone reports.</span></>
            : age == null ? <span>Rider GPS…</span>
            : stale ? <><span className="h-2 w-2 shrink-0 rounded-full bg-ink-4" aria-hidden /><span className="font-semibold text-warning">Last known location</span><span className="tabular">GPS {gpsAgeWords(age)}</span><span>The rider&rsquo;s phone has not reported since.</span></>
            : <><span className="h-2 w-2 shrink-0 rounded-full bg-success motion-safe:animate-pulse-soft" aria-hidden /><span className="font-semibold tabular text-ink-2">GPS {gpsAgeWords(age)}</span>{fix.accuracy_m != null ? <span className="tabular">±{Math.round(fix.accuracy_m)} m</span> : null}{fix.speed_mps ? <span className="tabular">{Math.round(fix.speed_mps * 3.6)} km/h</span> : null}</>}
        </p>
      ) : null}
    </>
  );
}
