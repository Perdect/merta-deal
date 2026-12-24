"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { APIProvider, Map, AdvancedMarker, InfoWindow, useMap } from "@vis.gl/react-google-maps";
import { Bike, MapPinOff } from "lucide-react";
import { env, isMapsConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/client";
import { site } from "@/config/site";
import { Avatar } from "@/components/ui/misc";
import { EmptyBlock, StatusPill } from "@/components/admin/kit";
import { OnlinePill, RiderQuietPill, RIDER_UNREACHABLE_DEFAULT_MIN, VEHICLE_LABEL, riderQuiet, type LiveRiderRow } from "@/components/admin/ops/pills";
import { cn, haversineKm, timeAgo } from "@/lib/utils";
import { realtimeTopic } from "@/lib/realtime-topic";
import { requestLiveRefresh } from "@/components/admin/kit/live-list";

const later = (a: string | null | undefined, b: string | null | undefined) => (!a ? b ?? null : !b ? a : new Date(a).getTime() >= new Date(b).getTime() ? a : b);
/** The server's rows, each with the newest app check-in the page holds for that rider. */
const withSeen = (rows: LiveRiderRow[], seen: Record<string, string | null> | undefined) => rows.map((r) => ({ ...r, last_seen_at: later(r.last_seen_at, seen?.[r.id]) }));
const isOnline = (r: LiveRiderRow) => r.is_online !== false;
const holding = (r: LiveRiderRow) => r.busy && Boolean(r.current_order);
/** A fix older than the limit is a last known position, not where the rider is. With the check switched off (0) nothing is marked. */
const gpsOld = (r: LiveRiderRow, now: number, limit: number) => limit > 0 && (!r.last_location_at || now - new Date(r.last_location_at).getTime() > limit * 60_000);

/**
 * Live rider board for admins. Always renders the list; renders a Google map with the riders who have a
 * position only when NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is set. Positions update via Supabase Realtime on
 * `delivery_partners` (RLS: admins can read all riders).
 *
 * On the board: every approved rider who is online, and (0078) a rider who is NOT online and still holds
 * a delivery, because that is the rider the shop most needs to see. Each row gives three separate facts:
 * availability (Online / Offline / Finishing, then offline), when the app last checked in (`seen`, kept
 * current by the same Realtime rows) and when it last sent a GPS fix. A rider holding a delivery who has
 * been unheard for `unreachableMinutes` (the `rider_unreachable_minutes` setting; `heldSince` = when they
 * accepted, so a fresh accept is not called quiet) gets a "No contact N min" pill and a grey pin.
 * A rider going online or offline asks the server page to re-render, so the counts above the board and
 * the list below it never disagree with it for long.
 */
export function RidersLiveBoard({ initial, seen, heldSince, unreachableMinutes = RIDER_UNREACHABLE_DEFAULT_MIN }: { initial: LiveRiderRow[]; /** Last app check-in per rider, as the server read it. */ seen?: Record<string, string | null>; /** When each rider accepted the delivery they hold. */ heldSince?: Record<string, string | null>; unreachableMinutes?: number }) {
  const router = useRouter();
  const [riders, setRiders] = React.useState(() => withSeen(initial, seen));
  const [prev, setPrev] = React.useState({ initial, seen });
  if (initial !== prev.initial || seen !== prev.seen) { setPrev({ initial, seen }); setRiders(withSeen(initial, seen)); }
  const ridersRef = React.useRef(riders);
  React.useEffect(() => { ridersRef.current = riders; }, [riders]);
  const [status, setStatus] = React.useState<"connecting" | "live" | "offline">("connecting");
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  React.useEffect(() => {
    const supabase = createClient();
    const ch = supabase.channel(realtimeTopic("admin:riders"))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "delivery_partners" }, (payload) => {
        const r = payload.new as { id: string; is_online: boolean; status: string; current_lat: number | null; current_lng: number | null; last_location_at: string | null; last_seen_at?: string | null; offline_after_deliveries?: boolean };
        const shown = ridersRef.current.find((x) => x.id === r.id);
        // A rider who goes offline while holding a delivery stays: an order is still with them.
        const stays = (x: LiveRiderRow | undefined) => r.status === "active" && (r.is_online || Boolean(x && holding(x)));
        // Joined or left the board, or the online switch changed: the server page holds the name, the counts and the list, so let it re-render.
        if (Boolean(shown) !== stays(shown) || (shown && isOnline(shown) !== r.is_online)) requestLiveRefresh(() => React.startTransition(() => router.refresh()), 800);
        setRiders((cur) => {
          const idx = cur.findIndex((x) => x.id === r.id);
          if (!stays(cur[idx])) return idx >= 0 ? cur.filter((x) => x.id !== r.id) : cur;
          if (idx < 0) return cur; // new riders appear on next server refresh (need profile join)
          const was = cur[idx];
          const next = [...cur]; next[idx] = { ...was, lat: r.current_lat, lng: r.current_lng, last_location_at: r.last_location_at, last_seen_at: later(was.last_seen_at, r.last_seen_at), is_online: r.is_online, finishing: r.offline_after_deliveries === undefined ? Boolean(r.is_online && was.finishing) : r.is_online && r.offline_after_deliveries }; return next;
        });
      })
      .subscribe((s) => setStatus(s === "SUBSCRIBED" ? "live" : s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED" ? "offline" : "connecting"));
    return () => { supabase.removeChannel(ch); };
  }, [router]);
  const quietOf = (r: LiveRiderRow) => (holding(r) ? riderQuiet(now, unreachableMinutes, { seenAt: r.last_seen_at, gpsAt: r.last_location_at, heldSince: heldSince?.[r.id] }) : null);
  const withFix = riders.filter((r) => r.lat != null && r.lng != null);
  const online = riders.filter(isOnline);
  const busy = riders.filter((r) => r.busy).length;
  const offlineHolding = riders.length - online.length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
        <span className="tabular"><span className="font-semibold text-ink">{online.length}</span> online · <span className="font-semibold text-ink">{busy}</span> on a delivery · <span className="font-semibold text-ink">{online.filter((r) => !r.busy).length}</span> free{offlineHolding ? <> · <span className="font-semibold text-danger">{offlineHolding}</span> offline with a delivery</> : null}</span>
        <StatusPill tone={status === "live" ? "green" : status === "offline" ? "red" : "neutral"}>{status === "live" ? "Live updates on" : status === "offline" ? "Live updates off — refresh the page" : "Connecting…"}</StatusPill>
      </div>
      {isMapsConfigured() ? <RidersMap riders={withFix} now={now} limit={unreachableMinutes} quietOf={quietOf} /> : (
        <div className="flex items-start gap-3 rounded-lg border border-dashed border-line-2 bg-surface p-3 text-sm">
          <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
          <div><p className="font-medium text-ink">Map view needs a Google Maps key</p><p className="text-xs text-ink-3">Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY to plot online riders. Positions still stream live into the list below.</p></div>
        </div>
      )}
      {riders.length === 0 ? (
        <EmptyBlock icon={Bike} title="No riders online right now" description="Riders appear here as soon as an approved rider goes online in the rider app." />
      ) : (
        <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {riders.map((r) => {
            const km = r.lat != null && r.lng != null ? haversineKm(r.lat, r.lng, site.center.lat, site.center.lng) : null;
            const old = gpsOld(r, now, unreachableMinutes);
            const quiet = quietOf(r);
            const accepted = holding(r) && r.current_order!.status !== "picked_up" ? heldSince?.[r.id] : null;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
                <Avatar name={r.name} src={r.avatar_url} size={32} className="shrink-0" />
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-sm font-medium text-ink"><Link href={`/admin/riders/${r.id}`} className="hover:underline">{r.name ?? "Rider"}</Link> <span className="text-xs font-normal text-ink-3">{VEHICLE_LABEL[r.vehicle_type] ?? r.vehicle_type}{r.vehicle_number ? ` · ${r.vehicle_number}` : ""}</span></p>
                  {/* Two separate facts, and it wraps instead of cutting off on a phone: the app's last check-in → the last GPS fix → where that fix was. */}
                  <p className="text-xs text-ink-3">{r.last_seen_at ? `App seen ${timeAgo(r.last_seen_at)}` : "App: no check-in yet"} · <span className={old ? "font-medium text-warning" : ""}>{r.last_location_at ? `GPS ${timeAgo(r.last_location_at)}` : "GPS never reported"}</span>{km != null ? ` · ${old ? "last fix " : ""}${km.toFixed(1)} km from ${site.city} centre` : ""}{accepted ? ` · accepted ${timeAgo(accepted)}` : ""}</p>
                </div>
                <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  {holding(r) ? (
                    <>
                      <OnlinePill online={isOnline(r)} finishing={r.finishing} />
                      <Link href={`/admin/orders/${r.current_order!.id}`} className="hover:opacity-80"><StatusPill tone="blue">{r.current_order!.status === "picked_up" ? "Delivering" : "Accepted · not collected yet"} · {r.current_order!.order_number}</StatusPill></Link>
                      <RiderQuietPill quiet={quiet} />
                    </>
                  ) : r.finishing ? <OnlinePill online finishing /> : <StatusPill tone="green">Online · free</StatusPill>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function RidersMap({ riders, now, limit, quietOf }: { riders: LiveRiderRow[]; now: number; limit: number; quietOf: (r: LiveRiderRow) => ReturnType<typeof riderQuiet> }) {
  const [active, setActive] = React.useState<string | null>(null);
  // Grey = a last known position: the rider on a delivery has gone quiet, or the fix is older than the limit.
  const grey = (r: LiveRiderRow) => Boolean(quietOf(r)) || gpsOld(r, now, limit);
  const what = (r: LiveRiderRow) => (r.busy ? `On ${r.current_order?.order_number ?? "a delivery"}` : "Free") + (isOnline(r) ? "" : " · offline");
  return (
    <APIProvider apiKey={env.mapsKey}>
      <div className="overflow-hidden rounded-lg border border-line">
        <Map defaultCenter={site.center} defaultZoom={13} mapId="merta-deal-admin-riders" gestureHandling="cooperative" disableDefaultUI className="h-64 w-full sm:h-80">
          {riders.map((r) => (
            <AdvancedMarker key={r.id} position={{ lat: r.lat!, lng: r.lng! }} title={`${r.name ?? "Rider"} — ${r.busy ? "on a delivery" : "free"}${grey(r) ? " — last known position" : ""}`} onClick={() => setActive(r.id)}>
              <span className={cn("flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-white shadow-float", grey(r) ? "bg-ink-4" : r.busy ? "bg-info" : "bg-success")}><Bike className="h-4 w-4" aria-hidden /></span>
            </AdvancedMarker>
          ))}
          {riders.filter((r) => r.id === active).map((r) => { const quiet = quietOf(r); return (
            <InfoWindow key={r.id} position={{ lat: r.lat!, lng: r.lng! }} onCloseClick={() => setActive(null)}>
              <div className="text-xs"><p className="font-semibold">{r.name}</p><p>{VEHICLE_LABEL[r.vehicle_type] ?? r.vehicle_type} {r.vehicle_number ?? ""}</p><p>{what(r)} · {grey(r) ? "last known position, " : ""}GPS {timeAgo(r.last_location_at)}</p>{quiet ? <p className="font-semibold">{quiet.kind === "no_contact" ? "No contact" : "No GPS"} for {quiet.minutes} min</p> : null}</div>
            </InfoWindow>
          ); })}
          <FitAll riders={riders} />
        </Map>
      </div>
      <p className="mt-1.5 flex flex-wrap gap-3 text-xs text-ink-3">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-success" aria-hidden />Free</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-info" aria-hidden />On a delivery</span>
        {limit > 0 ? <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-ink-4" aria-hidden />Last known position (no GPS for {limit} min)</span> : null}
      </p>
    </APIProvider>
  );
}

function FitAll({ riders }: { riders: LiveRiderRow[] }) {
  const map = useMap();
  const fitted = React.useRef(false);
  React.useEffect(() => {
    if (!map || fitted.current || riders.length < 2) return;
    const b = new google.maps.LatLngBounds(); riders.forEach((r) => b.extend({ lat: r.lat!, lng: r.lng! })); map.fitBounds(b, 48); fitted.current = true;
  }, [map, riders]);
  return null;
}
