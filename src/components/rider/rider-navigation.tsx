"use client";
import * as React from "react";
import { createPortal } from "react-dom";
import { APIProvider, AdvancedMarker, Map, useMap } from "@vis.gl/react-google-maps";
import { ArrowUp, ArrowUpLeft, ArrowUpRight, CornerUpLeft, CornerUpRight, Flag, Home, LocateFixed, MapPinOff, Navigation, RotateCcw, Store as StoreIcon, Volume2, VolumeX, X } from "lucide-react";
import { env } from "@/lib/env";
import { cn, formatTime, haversineKm } from "@/lib/utils";
import { decode } from "@/components/shop/tracking/road-route";
import { isKeyRefused, listenForKeyRefusal, useKeyRefused } from "@/lib/maps-key";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useRiderStore, type GpsFix } from "./rider-store";
import { navigateUrl } from "./rider-utils";
import { useT } from "@/lib/rider-i18n";
import { speak, VOICE_KEY } from "./nav-voice";

listenForKeyRefusal();

type Point = { lat: number; lng: number };
type Step = { start: number; end: number; meters: number; text: string; maneuver: string };
type NavRoute = { path: Point[]; cum: number[]; total: number; minutes: number; steps: Step[] };

/** Metres between two points, flat-earth: plenty for a town and far cheaper than haversine per segment. */
const M_PER_DEG = 111_320;
function toXY(p: Point, lat0: number) { return { x: p.lng * M_PER_DEG * Math.cos((lat0 * Math.PI) / 180), y: p.lat * M_PER_DEG }; }
function dist(a: Point, b: Point) { const A = toXY(a, a.lat), B = toXY(b, a.lat); return Math.hypot(A.x - B.x, A.y - B.y); }

/** Google's steps → one flat path with each step's start and end index and the running distance along it. */
function build(d: { duration_min: number; steps: { m: number; p: string; i: string; k: string }[] }): NavRoute | null {
  const path: Point[] = []; const steps: Step[] = [];
  for (const s of d.steps) {
    const pts = decode(s.p);
    if (pts.length === 0) continue;
    const start = Math.max(0, path.length - 1);
    for (const [j, pt] of pts.entries()) { if (j === 0 && path.length && dist(path[path.length - 1], pt) < 0.5) continue; path.push(pt); }
    steps.push({ start, end: path.length - 1, meters: s.m, text: s.i.replace(/\s*\n\s*/g, " · "), maneuver: s.k });
  }
  if (path.length < 2) return null;
  const cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + dist(path[i - 1], path[i]));
  return { path, cum, total: cum[cum.length - 1], minutes: d.duration_min, steps };
}

/** Where the rider is along the route: the nearest point on it, how far off it they are, which step they are in. */
function locate(r: NavRoute, at: Point) {
  let best = { seg: 0, t: 0, off: Infinity };
  for (let i = 0; i < r.path.length - 1; i++) {
    const A = toXY(r.path[i], at.lat), B = toXY(r.path[i + 1], at.lat), P = toXY(at, at.lat);
    const dx = B.x - A.x, dy = B.y - A.y; const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2)) : 0;
    const off = Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy));
    if (off < best.off) best = { seg: i, t, off };
  }
  const along = r.cum[best.seg] + best.t * (r.cum[best.seg + 1] - r.cum[best.seg]);
  const stepIdx = Math.max(0, r.steps.findIndex((s) => best.seg >= s.start && best.seg < s.end));
  const snapped = { lat: r.path[best.seg].lat + best.t * (r.path[best.seg + 1].lat - r.path[best.seg].lat), lng: r.path[best.seg].lng + best.t * (r.path[best.seg + 1].lng - r.path[best.seg].lng) };
  return { seg: best.seg, off: best.off, along, left: Math.max(0, r.total - along), stepIdx, snapped };
}

const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1)} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`);

function ManeuverIcon({ k, className }: { k: string; className?: string }) {
  const p = { className, "aria-hidden": true } as const;
  if (k === "DESTINATION") return <Flag {...p} />;
  if (k.includes("UTURN")) return <RotateCcw {...p} />;
  if (k === "TURN_SLIGHT_LEFT" || k === "FORK_LEFT" || k === "RAMP_LEFT" || k === "MERGE") return <ArrowUpLeft {...p} />;
  if (k === "TURN_SLIGHT_RIGHT" || k === "FORK_RIGHT" || k === "RAMP_RIGHT") return <ArrowUpRight {...p} />;
  if (k.includes("LEFT")) return <CornerUpLeft {...p} />;
  if (k.includes("RIGHT")) return <CornerUpRight {...p} />;
  return <ArrowUp {...p} />;
}

/** Off the route by more than this (with a fix at least this good) asks Google for a new route. */
const OFF_ROUTE_M = 45;
const REROUTE_GAP_MS = 20_000;
const ARRIVED_M = 40;

/**
 * Turn-by-turn inside the rider app (owner, 27 Nov 2026: "navigate in the map below, not in my personal
 * map app"). A full-screen map that follows this phone's GPS, Google's two-wheeler road route to the next
 * stop (Routes API through /api/maps/eta?nav=1, steps in the rider's language), the next turn and its
 * distance at the top, time / distance / arrival at the bottom, spoken turns that can be muted. Leaving the
 * route asks for a new one (at most every 20 s). Nothing is guessed: without a fix it waits for GPS, and if
 * Google gives no road route it says so and offers the phone's map app as the only way out.
 */
export function RiderNavigation({ onClose, dest, destKind, destName, store }: {
  onClose: () => void; dest: Point; destKind: "store" | "customer"; destName: string; store: Point | null;
}) {
  const { t, lang } = useT();
  const fix = useRiderStore((s) => s.gps.fix);
  const [route, setRoute] = React.useState<NavRoute | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [follow, setFollow] = React.useState(true);
  const [tiles, setTiles] = React.useState(false);
  // A key Google refuses: no map (removing a marker from a refused map throws), the turns above still work.
  const refused = useKeyRefused();
  const [voice, setVoice] = React.useState(() => { try { return localStorage.getItem(VOICE_KEY) !== "off"; } catch { return true; } });
  const lastAsk = React.useRef(0);
  const asking = React.useRef(false);
  const spoken = React.useRef<string>("");
  useBackToClose(true, onClose);

  const ask = React.useCallback(async (from: GpsFix) => {
    if (asking.current) return;
    asking.current = true; lastAsk.current = Date.now();
    try {
      const q = new URLSearchParams({ olat: String(from.lat), olng: String(from.lng), dlat: String(dest.lat), dlng: String(dest.lng), nav: "1", lang });
      const r = await fetch(`/api/maps/eta?${q}`, { cache: "no-store" });
      const d = await r.json() as { estimate?: boolean; duration_min?: number; steps?: { m: number; p: string; i: string; k: string }[] };
      const built = r.ok && !d.estimate && d.steps?.length && d.duration_min != null ? build({ duration_min: d.duration_min, steps: d.steps }) : null;
      if (built) { setRoute(built); setFailed(false); } else setFailed(true);
    } catch { setFailed(true); }
    finally { asking.current = false; }
  }, [dest.lat, dest.lng, lang]);

  const where = React.useMemo(() => (route && fix ? locate(route, fix) : null), [route, fix]);

  // First route as soon as there is a fix; a new one when the rider has clearly left it.
  React.useEffect(() => {
    if (!fix) return;
    const goodFix = fix.accuracy == null || fix.accuracy <= 50;
    const due = Date.now() - lastAsk.current > REROUTE_GAP_MS;
    if (!route && !failed && !asking.current && lastAsk.current === 0) { void ask(fix); return; }
    if ((failed || (where && where.off > OFF_ROUTE_M && goodFix)) && due) void ask(fix);
  }, [fix, route, failed, where, ask]);

  const arrived = fix ? haversineKm(fix.lat, fix.lng, dest.lat, dest.lng) * 1000 <= ARRIVED_M || (where != null && where.left <= ARRIVED_M) : false;
  const step = where && route ? route.steps[where.stepIdx] : null;
  const next = where && route ? route.steps[where.stepIdx + 1] ?? null : null;
  const toTurn = where && route && step ? (next ? Math.max(0, route.cum[step.end] - where.along) : where.left) : null;
  const instruction = arrived ? t("nav.arrived") : next ? next.text || t("nav.continue") : route ? t("nav.destinationAhead") : null;
  const maneuver = arrived || !next ? "DESTINATION" : next.maneuver;
  const minutesLeft = where && route ? Math.max(1, Math.round(route.minutes * (where.left / Math.max(1, route.total)))) : null;
  const arriveAt = minutesLeft != null && fix ? formatTime(new Date(fix.at + minutesLeft * 60_000)) : null;

  // Spoken turns: once when a turn becomes the next one, once more when it is close.
  React.useEffect(() => {
    if (!voice || !instruction) return;
    const near = toTurn != null && toTurn <= 80;
    const key = `${arrived ? "arrived" : where?.stepIdx}:${near ? "near" : "far"}`;
    if (spoken.current === key) return;
    spoken.current = key;
    speak(arrived || near || toTurn == null ? instruction : t("nav.inDistance", { d: fmtDist(toTurn), text: instruction }), lang);
  }, [voice, instruction, toTurn, arrived, where?.stepIdx, lang, t]);

  const toggleVoice = () => {
    const v = !voice; setVoice(v);
    try { localStorage.setItem(VOICE_KEY, v ? "on" : "off"); } catch { /* this phone only */ }
    if (v && instruction) speak(instruction, lang); else window.speechSynthesis?.cancel();
  };

  const rider = fix ? { lat: fix.lat, lng: fix.lng } : null;
  const center = rider ?? dest;
  // Drawn straight under <body> (which carries the rider theme), never inside the screen it was opened from: a
  // layer made by anything around that screen (its fade-in did, 26 Dec 2026) put the app's top bar and tab bar
  // over the turn banner and the Exit row.
  return createPortal(
    <div className={cn("fixed inset-0 z-[46] flex flex-col bg-surface-2", lang === "hi" && "font-hindi")} lang={lang === "hi" ? "hi" : "en-IN"} role="dialog" aria-modal="true" aria-label={t("nav.title")}>
      {/* The next turn: what to do and how far away it is. */}
      <div className="relative z-10 bg-brand-700 px-4 pb-3 text-white shadow-float" style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}>
        <div className="flex items-center gap-3">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15"><ManeuverIcon k={maneuver} className="h-8 w-8" /></span>
          <div className="min-w-0 flex-1">
            {!rider ? <p className="text-[18px] font-bold leading-snug">{t("map.waitingGps")}</p>
              : !route && !failed ? <p className="text-[18px] font-bold leading-snug">{t("nav.finding")}</p>
              : failed && !route ? <p className="text-[17px] font-bold leading-snug">{t("nav.noRoute")}</p>
              : <>
                  {toTurn != null && !arrived ? <p className="font-display text-[26px] font-extrabold leading-none tabular">{fmtDist(toTurn)}</p> : null}
                  <p className="mt-1 line-clamp-2 text-[17px] font-semibold leading-snug">{instruction}</p>
                </>}
          </div>
          <button type="button" onClick={toggleVoice} aria-label={voice ? t("nav.mute") : t("nav.unmute")} aria-pressed={!voice} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 active:bg-white/25">
            {voice ? <Volume2 className="h-5 w-5" aria-hidden /> : <VolumeX className="h-5 w-5" aria-hidden />}
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <APIProvider apiKey={env.mapsKey}>
          <Map defaultCenter={center} defaultZoom={17} mapId={env.mapsMapId} gestureHandling="greedy" disableDefaultUI clickableIcons={false}
            onTilesLoaded={() => { if (!isKeyRefused()) setTiles(true); }} onDragstart={() => setFollow(false)} className="h-full w-full">
            {tiles ? (
              <>
                <AdvancedMarker position={dest} title={destName} zIndex={4}>
                  <span className={cn("flex h-10 w-10 items-center justify-center rounded-full border-2 border-white text-white shadow-float", destKind === "store" ? "bg-success" : "bg-info")}>
                    {destKind === "store" ? <StoreIcon className="h-5 w-5" aria-hidden /> : <Home className="h-5 w-5" aria-hidden />}
                  </span>
                </AdvancedMarker>
                {store && destKind === "customer" ? <AdvancedMarker position={store} title="Warehouse" zIndex={3}><span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-success/80 text-white"><StoreIcon className="h-3.5 w-3.5" aria-hidden /></span></AdvancedMarker> : null}
                {rider ? (
                  <AdvancedMarker position={where && where.off <= OFF_ROUTE_M ? where.snapped : rider} title={t("map.you")} zIndex={6}>
                    <span className="flex h-11 w-11 items-center justify-center rounded-full border-[3px] border-white bg-brand-600 text-white shadow-float">
                      <Navigation className="h-5 w-5 fill-current" style={{ transform: `rotate(${(fix?.heading ?? 0) - 45}deg)` }} aria-hidden />
                    </span>
                  </AdvancedMarker>
                ) : null}
                <RouteLine route={route} where={where} rider={rider} dest={dest} />
                <Follow on={follow} at={where && where.off <= OFF_ROUTE_M ? where.snapped : rider} />
              </>
            ) : null}
          </Map>
        </APIProvider>
        {/* Overlaid, never swapped: a marker added to or removed from a map Google refused throws. */}
        {refused ? <div className="absolute inset-0 z-10 bg-surface-2"><div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <MapPinOff className="h-8 w-8 text-ink-3" aria-hidden />
            <p className="text-[16px] font-semibold text-ink-2">{t("nav.mapFailed")}</p>
            <a href={navigateUrl(dest.lat, dest.lng)} target="_blank" rel="noreferrer" className="text-[14px] font-semibold text-ink-3 underline underline-offset-4">{t("nav.openPhoneMap")}</a>
          </div></div> : null}
        {!follow && rider ? (
          <button type="button" onClick={() => setFollow(true)} className="absolute bottom-4 right-4 flex h-12 items-center gap-2 rounded-full bg-card px-4 text-[15px] font-bold text-ink shadow-float active:bg-surface-2">
            <LocateFixed className="h-5 w-5 text-brand-700" aria-hidden />{t("nav.recenter")}
          </button>
        ) : null}
      </div>

      {/* Time, distance and arrival; Exit goes back to the delivery steps. */}
      <div className="relative z-10 rounded-t-[24px] bg-card px-4 pt-4 shadow-sheet" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 14px)" }}>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            {arrived ? <p className="font-display text-[22px] font-extrabold text-success">{t("nav.arrived")}</p>
              : minutesLeft != null && where ? <p className="font-display text-[22px] font-extrabold leading-tight text-ink"><span className="text-success">{t("nav.minutes", { n: minutesLeft })}</span> <span className="text-[17px] font-bold text-ink-3">· {fmtDist(where.left)}{arriveAt ? ` · ${arriveAt}` : ""}</span></p>
              : failed && rider ? <p className="text-[16px] font-bold text-ink">{t("nav.straight", { d: fmtDist(haversineKm(rider.lat, rider.lng, dest.lat, dest.lng) * 1000) })}</p>
              : <p className="text-[16px] font-semibold text-ink-3">{rider ? t("nav.finding") : t("map.waitingGps")}</p>}
            <p className="mt-0.5 truncate text-[15px] font-semibold text-ink-2">{destKind === "store" ? t("addr.shop") : t("req.deliverTo")} · {destName}</p>
          </div>
          <button type="button" onClick={onClose} className={cn("flex h-14 shrink-0 items-center gap-2 rounded-2xl px-5 text-[17px] font-bold", arrived ? "bg-success text-white" : "bg-surface-2 text-ink active:bg-line")}>
            <X className="h-5 w-5" aria-hidden />{arrived ? t("nav.done") : t("nav.exit")}
          </button>
        </div>
        {failed && !route && !refused ? <a href={navigateUrl(dest.lat, dest.lng)} target="_blank" rel="noreferrer" className="mt-3 block text-center text-[14px] font-semibold text-ink-3 underline underline-offset-4">{t("nav.openPhoneMap")}</a> : null}
      </div>
    </div>,
    document.body,
  );
}

/** Keeps the rider in view while following; a drag on the map stops it until Recenter. */
function Follow({ on, at }: { on: boolean; at: Point | null }) {
  const map = useMap();
  const zoomed = React.useRef(false);
  React.useEffect(() => {
    if (!map || !on || !at) return;
    map.panTo(at);
    if (!zoomed.current || (map.getZoom() ?? 17) < 15) { map.setZoom(17); zoomed.current = true; }
  }, [map, on, at?.lat, at?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** The road still ahead, from the rider's place on it to the stop; a dashed straight line only while there is no road route. */
function RouteLine({ route, where, rider, dest }: { route: NavRoute | null; where: ReturnType<typeof locate> | null; rider: Point | null; dest: Point }) {
  const map = useMap();
  const lines = React.useRef<{ casing: google.maps.Polyline; line: google.maps.Polyline; dash: google.maps.Polyline } | null>(null);
  React.useEffect(() => {
    if (!map) return;
    const casing = new google.maps.Polyline({ map, clickable: false, strokeColor: "#ffffff", strokeOpacity: 0.95, strokeWeight: 11, zIndex: 2 });
    const line = new google.maps.Polyline({ map, clickable: false, strokeColor: "#2563eb", strokeOpacity: 1, strokeWeight: 7, zIndex: 3 });
    const dash = new google.maps.Polyline({ map, clickable: false, strokeOpacity: 0, zIndex: 2, icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 0.8, strokeColor: "#6b7280", scale: 3 }, offset: "0", repeat: "14px" }] });
    lines.current = { casing, line, dash };
    return () => { casing.setMap(null); line.setMap(null); dash.setMap(null); lines.current = null; };
  }, [map]);
  React.useEffect(() => {
    const l = lines.current; if (!l) return;
    if (route) {
      const ahead = where && where.off <= OFF_ROUTE_M ? [where.snapped, ...route.path.slice(where.seg + 1)] : route.path;
      l.casing.setPath(ahead); l.line.setPath(ahead); l.dash.setPath([]);
    } else {
      l.casing.setPath([]); l.line.setPath([]); l.dash.setPath(rider ? [rider, dest] : []);
    }
  }, [route, where, rider, dest]);
  return null;
}
