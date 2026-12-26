"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, CirclePause, CirclePlay, Eraser, Info, MapPinned, Maximize2, PencilLine, Plus, Power, Shapes, TriangleAlert, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Switch } from "@/components/ui/input";
import { ConfirmDialog, Modal } from "@/components/ui/overlay";
import { toast } from "@/components/ui/toast";
import { Panel, StatusPill } from "@/components/admin/kit";
import { useNow } from "@/hooks/use-order-realtime";
import { createServiceAreaAction, pauseZoneAction, setZoneActiveAction, setZoneBoundaryAction } from "@/lib/actions/service-areas";
import { updateSettingAction } from "@/lib/actions/admin";
import {
  MAX_POINTS, MIN_POINTS, PAUSE_CHOICES, PAUSE_REASONS, boundaryAreaKm2, boundaryCrossesItself, circleBoundary, decidingArea, formatKm2,
  haversineKm, pauseUntilLabel, pointInBoundary, round6, shapeLabel, type AdminArea, type AreaOverview, type BoundaryPoint, type LatLng,
} from "@/lib/service-areas";
import { cn } from "@/lib/utils";
import { AreaMap, extentOf, type MapArea, type MapDot } from "./area-map";

type Draft = { target: string | "new"; name: string; points: BoundaryPoint[]; history: BoundaryPoint[][]; start: BoundaryPoint[] };
type StopAsk = { zoneId: string | null; name: string };

/**
 * Admin → Delivery → Service areas (0083): where the shop delivers, on a map.
 *
 *   - Each area is a drawn boundary or, without one, the circle it has always been. A customer can
 *     order when the map pin of their address is inside an area that is switched on and taking orders.
 *   - Stop orders / Start orders is one tap per area, or for every area at once: placed orders are not
 *     touched, new ones are refused with "Delivery is paused in your area right now".
 *   - Draw boundary: tap the map to place points, drag a point to move it, tap a point to remove it.
 *     While drawing, the dots (saved customer addresses) recolour to show who the new line leaves out.
 *
 * Every change goes through an audited database function; this screen only draws and asks. `sample`
 * (the development preview) changes the copy on screen and sends nothing.
 */
export function ServiceAreasPanel({ overview, sample = false }: { overview: AreaOverview; sample?: boolean }) {
  const router = useRouter();
  const [local, setLocal] = React.useState<AreaOverview | null>(null);
  const data = sample ? local ?? overview : overview;
  const now = useNow(30_000);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [stopAsk, setStopAsk] = React.useState<StopAsk | null>(null);
  const [confirm, setConfirm] = React.useState<{ kind: "off" | "circle"; zone: AdminArea } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [fitKey, setFitKey] = React.useState(0);
  const [fitTo, setFitTo] = React.useState<string | null>(null);

  // A pause with an end time lifts by itself: re-read the clock, never trust the flag the page was drawn with.
  const zones = React.useMemo(() => data.zones.map((z) => ({ ...z, paused: now ? Boolean(z.paused_at) && (!z.paused_until || Date.parse(z.paused_until) > now) : z.paused })), [data.zones, now]);
  const active = zones.filter((z) => z.is_active);
  const pausedCount = active.filter((z) => z.paused).length;
  const shop: LatLng | null = typeof data.pickup?.lat === "number" && typeof data.pickup?.lng === "number" ? { lat: data.pickup.lat, lng: data.pickup.lng } : null;
  const drawing = draft !== null;

  /* The areas as they would be with the boundary on screen: what the dots are coloured by. */
  const effective = React.useMemo(() => {
    // Fewer than three points is not a shape yet: the areas stand as they are saved.
    if (!draft || draft.points.length < MIN_POINTS) return active;
    if (draft.target === "new") return [...active, { id: "new", boundary: draft.points, center_lat: 0, center_lng: 0, radius_km: 0, paused: false }];
    return active.map((z) => (z.id === draft.target ? { ...z, boundary: draft.points } : z));
  }, [active, draft]);
  const dots: MapDot[] = React.useMemo(() => data.points.map((p) => {
    const a = decidingArea(effective, p);
    return { lat: p.lat, lng: p.lng, state: !a ? "out" : a.paused ? "paused" : "in" };
  }), [data.points, effective]);
  const outside = dots.filter((d) => d.state === "out").length;
  const outsideSaved = React.useMemo(() => data.points.filter((p) => !decidingArea(active, p)).length, [data.points, active]);

  const mapAreas: MapArea[] = zones.map((z) => ({ id: z.id, name: z.name, boundary: z.boundary, center_lat: z.center_lat, center_lng: z.center_lng, radius_km: z.radius_km, state: !z.is_active ? "off" : z.paused ? "paused" : "on" }));
  const fitPoints = React.useMemo(() => {
    const one = fitTo ? zones.find((z) => z.id === fitTo) : null;
    const from = one ? [one] : active.length ? active : zones;
    const pts = from.flatMap((z) => extentOf(z));
    if (!one && shop) pts.push([shop.lat, shop.lng]);
    return pts;
    // Framed when asked (fitKey), from whatever the areas are at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, fitTo]);
  const frame = (id: string | null) => { setFitTo(id); setFitKey((k) => k + 1); };

  /* ---- changes ---------------------------------------------------------------------------------- */
  const done = (message: string) => { toast.success(sample ? `${message} (preview: nothing was saved)` : message); if (!sample) router.refresh(); };
  const patch = (id: string | null, change: (z: AdminArea) => AdminArea) =>
    setLocal((o) => { const base = o ?? overview; return { ...base, zones: base.zones.map((z) => (id === null ? (z.is_active ? change(z) : z) : z.id === id ? change(z) : z)) }; });

  const start = async (zoneId: string | null, name: string) => {
    setBusy(`start:${zoneId ?? "all"}`);
    if (sample) patch(zoneId, (z) => ({ ...z, paused: false, paused_at: null, paused_until: null, paused_reason: null }));
    else { const r = await pauseZoneAction(zoneId, false); if (!r.ok) { toast.error(r.error); setBusy(null); return; } }
    setBusy(null);
    done(zoneId ? `Orders are on again in ${name}` : "Orders are on again in every area");
  };
  const stop = async (ask: StopAsk, reason: string, minutes: number | null) => {
    setBusy("stop");
    if (sample) {
      const until = minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : null;
      patch(ask.zoneId, (z) => ({ ...z, paused: true, paused_at: new Date().toISOString(), paused_until: until, paused_reason: reason.trim() || null }));
    } else { const r = await pauseZoneAction(ask.zoneId, true, reason, minutes); if (!r.ok) { toast.error(r.error); setBusy(null); return; } }
    setBusy(null); setStopAsk(null);
    done(ask.zoneId ? `New orders are stopped in ${ask.name}` : "New orders are stopped in every area");
  };
  const setActive = async (z: AdminArea, on: boolean) => {
    setBusy(`active:${z.id}`);
    if (sample) patch(z.id, (x) => ({ ...x, is_active: on }));
    else { const r = await setZoneActiveAction(z.id, on); if (!r.ok) { toast.error(r.error); setBusy(null); return; } }
    setBusy(null); setConfirm(null);
    done(on ? `${z.name} is switched on` : `${z.name} is switched off`);
  };
  const backToCircle = async (z: AdminArea) => {
    setBusy(`circle:${z.id}`);
    if (sample) patch(z.id, (x) => ({ ...x, boundary: null, area_km2: Math.PI * x.radius_km * x.radius_km }));
    else { const r = await setZoneBoundaryAction(z.id, null); if (!r.ok) { toast.error(r.error); setBusy(null); return; } }
    setBusy(null); setConfirm(null);
    done(`${z.name} is a circle again`);
  };
  const setPinRequired = async (on: boolean) => {
    setBusy("pin");
    if (sample) setLocal((o) => ({ ...(o ?? overview), pin_required: on }));
    else { const r = await updateSettingAction("geofence_pin_required", on); if (!r.ok) { toast.error(r.error); setBusy(null); return; } }
    setBusy(null);
    done(on ? "Every address now needs a map pin" : "An address without a pin is accepted by its pincode");
  };

  /* ---- drawing ---------------------------------------------------------------------------------- */
  const beginEdit = (z: AdminArea) => { const pts = z.boundary ?? []; setDraft({ target: z.id, name: z.name, points: pts, history: [], start: pts }); setSelected(z.id); frame(z.id); };
  const beginNew = () => { setDraft({ target: "new", name: "", points: [], history: [], start: [] }); setSelected(null); };
  const change = (next: BoundaryPoint[]) => setDraft((d) => (d ? { ...d, points: next, history: [...d.history.slice(-60), d.points] } : d));
  const addPoint = (p: LatLng) => {
    if (!draft) return;
    if (draft.points.length >= MAX_POINTS) { toast.error(`A boundary can have at most ${MAX_POINTS} points.`); return; }
    const pt: BoundaryPoint = [round6(p.lat), round6(p.lng)];
    const b = draft.points;
    if (b.length < MIN_POINTS) { change([...b, pt]); return; }
    // Put the new point into the side where it adds the least length: following the outline in order
    // appends it, and a tap beside an existing side bends that side.
    let at = b.length, best = Infinity;
    for (let i = 0; i < b.length; i++) {
      const a = { lat: b[i][0], lng: b[i][1] }, c = { lat: b[(i + 1) % b.length][0], lng: b[(i + 1) % b.length][1] };
      const extra = haversineKm(a, p) + haversineKm(p, c) - haversineKm(a, c);
      if (extra < best) { best = extra; at = i + 1; }
    }
    change([...b.slice(0, at), pt, ...b.slice(at)]);
  };
  const movePoint = (i: number, p: LatLng) => { if (draft) change(draft.points.map((q, j) => (j === i ? [round6(p.lat), round6(p.lng)] : q))); };
  const removePoint = (i: number) => { if (draft) change(draft.points.filter((_, j) => j !== i)); };
  const undo = () => setDraft((d) => (d && d.history.length ? { ...d, points: d.history[d.history.length - 1], history: d.history.slice(0, -1) } : d));
  const editing = draft && draft.target !== "new" ? zones.find((z) => z.id === draft.target) ?? null : null;
  const fromCircle = () => { if (editing) change(circleBoundary({ lat: editing.center_lat, lng: editing.center_lng }, editing.radius_km)); };

  const crossed = draft ? boundaryCrossesItself(draft.points) : false;
  const tooFew = draft ? draft.points.length < MIN_POINTS : false;
  const unchanged = draft ? JSON.stringify(draft.points) === JSON.stringify(draft.start) : true;
  const nameBad = draft?.target === "new" && (draft.name.trim().length < 2 || draft.name.trim().length > 80);
  const farPoint = draft && shop ? draft.points.some((p) => haversineKm(shop, { lat: p[0], lng: p[1] }) > data.max_pin_km) : false;
  const shopOut = draft && shop && draft.points.length >= MIN_POINTS ? !pointInBoundary(shop, draft.points) && !decidingArea(effective, shop) : false;

  const save = async () => {
    if (!draft || tooFew || crossed || nameBad) return;
    setBusy("save");
    if (sample) {
      const size = boundaryAreaKm2(draft.points);
      const mid = { lat: draft.points.reduce((s, p) => s + p[0], 0) / draft.points.length, lng: draft.points.reduce((s, p) => s + p[1], 0) / draft.points.length };
      if (draft.target === "new") {
        const like = active[0] ?? zones[0];
        setLocal((o) => { const base = o ?? overview; return { ...base, zones: [...base.zones, { id: `sample-${base.zones.length + 1}`, name: draft.name.trim(), city_id: like?.city_id ?? "", is_active: true, boundary: draft.points, center_lat: mid.lat, center_lng: mid.lng, radius_km: 1, area_km2: size, paused: false, paused_at: null, paused_until: null, paused_reason: null, delivery_fee: like?.delivery_fee ?? 0, eta_min_minutes: like?.eta_min_minutes ?? 0, eta_max_minutes: like?.eta_max_minutes ?? 0 }] }; });
      } else patch(draft.target, (z) => ({ ...z, boundary: draft.points, area_km2: size, center_lat: mid.lat, center_lng: mid.lng }));
    } else {
      const r = draft.target === "new" ? await createServiceAreaAction(draft.name, draft.points) : await setZoneBoundaryAction(draft.target, draft.points);
      if (!r.ok) { toast.error(r.error); setBusy(null); return; }
    }
    setBusy(null);
    const name = draft.target === "new" ? draft.name.trim() : draft.name;
    setDraft(null);
    done(`Boundary saved for ${name}`);
  };

  const mixed = active.length > 1 && active.some((z) => z.boundary);

  return (
    <Panel id="service-areas" title="Service areas" flush
      description="A customer can order when the map pin of their address is inside an area that is switched on and taking orders."
      actions={drawing ? null : (
        <>
          {pausedCount > 0 ? <Button size="sm" variant="outline" loading={busy === "start:all"} onClick={() => start(null, "")}><CirclePlay className="h-4 w-4" aria-hidden /><span className="max-sm:sr-only">Start all</span></Button> : null}
          {active.length > pausedCount ? <Button size="sm" variant="outline" className="text-danger" onClick={() => setStopAsk({ zoneId: null, name: "every area" })}><CirclePause className="h-4 w-4" aria-hidden /><span className="max-sm:sr-only">Stop all orders</span></Button> : null}
          <Button size="sm" onClick={beginNew}><Plus className="h-4 w-4" aria-hidden /><span className="max-sm:sr-only">New area</span></Button>
        </>
      )}>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="relative min-w-0 border-b border-line lg:border-b-0 lg:border-r">
          <AreaMap className="h-[56vh] min-h-[340px] lg:h-[600px]" areas={mapAreas} dots={dots} shop={shop} selected={selected} drawing={drawing}
            draft={draft?.points ?? []} ghost={editing?.id ?? null} fit={{ key: fitKey, points: fitPoints }}
            onSelect={setSelected} onAdd={addPoint} onMove={movePoint} onRemove={removePoint} />

          {drawing ? (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-[1000] flex flex-wrap items-start justify-between gap-2 p-2.5 pl-14">
              <p className="pointer-events-auto max-w-[70%] rounded-lg bg-ink px-3 py-2 text-xs font-medium leading-snug text-white shadow-float">
                <span className="block text-[13px] font-semibold">{draft.target === "new" ? "New area" : `Boundary of ${draft.name}`}</span>
                Tap the map to add a point. Drag a point to move it. Tap a point to remove it.
              </p>
              <span className="pointer-events-auto flex gap-1.5">
                <button type="button" onClick={undo} disabled={!draft.history.length} className="tap flex h-10 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-sm font-semibold text-ink shadow-float disabled:opacity-50"><Undo2 className="h-4 w-4" aria-hidden />Undo</button>
                <button type="button" onClick={() => change([])} disabled={!draft.points.length} className="tap flex h-10 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-sm font-semibold text-ink shadow-float disabled:opacity-50"><Eraser className="h-4 w-4" aria-hidden /><span className="max-sm:sr-only">Clear</span></button>
              </span>
            </div>
          ) : (
            <button type="button" onClick={() => frame(null)} className="tap absolute right-2.5 top-2.5 z-[1000] flex h-10 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-sm font-semibold text-ink shadow-float"><Maximize2 className="h-4 w-4" aria-hidden />Show all</button>
          )}

          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 text-xs text-ink-3">
            <Legend className="bg-success" /> Address inside an area
            {dots.some((d) => d.state === "paused") ? <><Legend className="bg-warning" /> In a stopped area</> : null}
            <Legend className="bg-danger" /> Outside every area
            <span className="ml-auto tabular text-ink-2">{data.points.length} saved {data.points.length === 1 ? "address" : "addresses"} with a pin{drawing ? "" : `: ${data.points.length - outsideSaved} inside, ${outsideSaved} outside`}</span>
          </p>
        </div>

        <div className="min-w-0">
          {drawing ? (
            <div className="space-y-3 p-4">
              {draft.target === "new" ? (
                <Input label="Area name" required value={draft.name} maxLength={80} placeholder="Housing Board" onChange={(e) => setDraft((d) => (d ? { ...d, name: e.target.value } : d))} />
              ) : null}
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <Fact label="Points" value={String(draft.points.length)} />
                <Fact label="Size" value={draft.points.length >= MIN_POINTS ? formatKm2(boundaryAreaKm2(draft.points)) : "—"} />
                <Fact label="Addresses inside" value={draft.points.length >= MIN_POINTS ? String(dots.length - outside) : "—"} />
                <Fact label="Left outside" value={draft.points.length >= MIN_POINTS ? String(outside) : "—"} danger={draft.points.length >= MIN_POINTS && outside > 0} />
              </dl>
              {editing && !editing.boundary && !draft.points.length ? (
                <Button size="sm" variant="outline" fullWidth onClick={fromCircle}><Shapes className="h-4 w-4" aria-hidden />Start from today&rsquo;s circle ({editing.radius_km} km)</Button>
              ) : null}
              {tooFew ? <Note>Place at least {MIN_POINTS} points around the streets you deliver to.</Note> : null}
              {crossed ? <Note tone="danger">The outline crosses itself. Move or remove a point so the lines do not cross.</Note> : null}
              {!tooFew && !crossed && outside > outsideSaved ? <Note tone="warning">{outside - outsideSaved} saved {outside - outsideSaved === 1 ? "address" : "addresses"} that can be ordered to today would be left outside every area (red dots).</Note> : null}
              {shopOut ? <Note tone="warning">The shop itself is outside this boundary.</Note> : null}
              {farPoint ? <Note tone="warning">A point is more than {data.max_pin_km} km from the shop. Addresses that far are refused anyway.</Note> : null}
              <div className="flex gap-2 pt-1">
                <Button variant="outline" className="flex-1" disabled={busy === "save"} onClick={() => setDraft(null)}><X className="h-4 w-4" aria-hidden />Cancel</Button>
                <Button className="flex-1" loading={busy === "save"} disabled={tooFew || crossed || Boolean(nameBad) || (draft.target !== "new" && unchanged)} onClick={save}><Check className="h-4 w-4" aria-hidden />Save boundary</Button>
              </div>
              <p className="text-xs leading-relaxed text-ink-3">Nothing changes for customers until you press Save boundary.</p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-line">
                {zones.length === 0 ? <li className="p-5 text-sm text-ink-3">No areas yet. Press New area and draw where you deliver.</li> : null}
                {[...zones].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name)).map((z) => (
                  <li key={z.id} className={cn("relative px-4 py-3.5", selected === z.id && "bg-brand-50/60 before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-brand-600")}>
                    <button type="button" onClick={() => { setSelected(z.id); frame(z.id); }} className="flex w-full items-start justify-between gap-3 text-left">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-ink">{z.name}</span>
                        <span className="block text-xs text-ink-3">{shapeLabel(z)}</span>
                      </span>
                      <StatusPill tone={!z.is_active ? "neutral" : z.paused ? "amber" : "green"} className="shrink-0">{!z.is_active ? "Switched off" : z.paused ? "Orders stopped" : "Taking orders"}</StatusPill>
                    </button>
                    {z.is_active && z.paused ? (
                      <p className="mt-1.5 text-xs text-warning">{z.paused_reason ? `${z.paused_reason} · ` : ""}{z.paused_until ? `starts again by itself at ${pauseUntilLabel(z.paused_until)}` : "until someone starts it again"}</p>
                    ) : null}
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {!z.is_active ? (
                        <Button size="xs" variant="outline" loading={busy === `active:${z.id}`} onClick={() => setActive(z, true)}><Power className="h-3.5 w-3.5" aria-hidden />Switch on</Button>
                      ) : z.paused ? (
                        <Button size="xs" loading={busy === `start:${z.id}`} onClick={() => start(z.id, z.name)}><CirclePlay className="h-3.5 w-3.5" aria-hidden />Start orders</Button>
                      ) : (
                        <Button size="xs" variant="outline" className="text-danger" onClick={() => setStopAsk({ zoneId: z.id, name: z.name })}><CirclePause className="h-3.5 w-3.5" aria-hidden />Stop orders</Button>
                      )}
                      <Button size="xs" variant="outline" onClick={() => beginEdit(z)}><PencilLine className="h-3.5 w-3.5" aria-hidden />{z.boundary ? "Edit boundary" : "Draw boundary"}</Button>
                      {z.boundary ? <Button size="xs" variant="ghost" onClick={() => setConfirm({ kind: "circle", zone: z })}>Back to circle</Button> : null}
                      {z.is_active ? <Button size="xs" variant="ghost" onClick={() => setConfirm({ kind: "off", zone: z })}>Switch off</Button> : null}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="space-y-3 border-t border-line p-4">
                {outsideSaved > 0 ? <Note tone="warning">{outsideSaved} saved {outsideSaved === 1 ? "address is" : "addresses are"} outside every area (red dots) and cannot be ordered to.</Note> : null}
                {mixed ? <Note>An address is served when its pin is inside <b>any</b> area that is on. To make one boundary the only limit, switch the other areas off.</Note> : null}
                <Switch checked={data.pin_required} disabled={busy === "pin"} onChange={setPinRequired} label="Every address must have a map pin"
                  description={data.pin_required
                    ? `An address without a pin cannot be ordered to${data.no_pin_addresses ? ` (${data.no_pin_addresses} saved ${data.no_pin_addresses === 1 ? "address has" : "addresses have"} none: the customer is asked to add the exact location)` : ""}.`
                    : `Off: an address without a pin is accepted by its pincode, wherever it is${data.no_pin_addresses ? ` (${data.no_pin_addresses} saved ${data.no_pin_addresses === 1 ? "address has" : "addresses have"} no pin)` : ""}.`} />
                <p className="flex gap-1.5 text-xs leading-relaxed text-ink-3"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />Delivery fee, free-delivery amount and delivery time of each area are in Delivery zones below.</p>
              </div>
            </>
          )}
        </div>
      </div>

      {stopAsk ? <StopDialog key={stopAsk.zoneId ?? "all"} ask={stopAsk} busy={busy === "stop"} onClose={() => setStopAsk(null)} onStop={(reason, minutes) => stop(stopAsk, reason, minutes)} /> : null}
      <ConfirmDialog open={confirm?.kind === "off"} onClose={() => setConfirm(null)} loading={busy?.startsWith("active:")} tone="danger" confirmLabel="Switch off"
        title={`Switch off ${confirm?.zone.name ?? ""}?`}
        description="It stops being a delivery area: customers there are told we do not deliver to them, unless another area covers the same streets. Its boundary and settings are kept and you can switch it on again. To stop orders for a while (rain, no rider), use Stop orders instead."
        onConfirm={() => { if (confirm) void setActive(confirm.zone, false); }} />
      <ConfirmDialog open={confirm?.kind === "circle"} onClose={() => setConfirm(null)} loading={busy?.startsWith("circle:")} confirmLabel="Remove boundary"
        title={`Remove the boundary of ${confirm?.zone.name ?? ""}?`}
        description={confirm ? `The area goes back to a circle of ${confirm.zone.radius_km} km around the middle of the boundary. You can draw a new boundary at any time.` : undefined}
        onConfirm={() => { if (confirm) void backToCircle(confirm.zone); }} />
    </Panel>
  );
}

function StopDialog({ ask, busy, onClose, onStop }: { ask: StopAsk; busy: boolean; onClose: () => void; onStop: (reason: string, minutes: number | null) => void }) {
  const [reason, setReason] = React.useState("");
  const [minutes, setMinutes] = React.useState<number | null>(null);
  return (
    <Modal open onClose={onClose} title={ask.zoneId ? `Stop new orders in ${ask.name}?` : "Stop new orders in every area?"}
      description="Customers there see “Delivery is paused in your area right now” and cannot place an order. Orders already placed are not touched: pack and deliver them as usual."
      footer={<div className="flex gap-2"><Button variant="outline" className="flex-1" disabled={busy} onClick={onClose}>Cancel</Button><Button variant="danger" className="flex-1" loading={busy} onClick={() => onStop(reason, minutes)}><CirclePause className="h-4 w-4" aria-hidden />Stop orders</Button></div>}>
      <div className="space-y-4">
        <fieldset>
          <legend className="text-sm font-medium text-ink-2">For how long</legend>
          <div className="mt-2 grid gap-1.5">
            {PAUSE_CHOICES.map((c) => (
              <label key={c.label} className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 text-sm", minutes === c.minutes ? "border-brand-600 bg-brand-50 font-semibold text-ink" : "border-line text-ink-2")}>
                <input type="radio" name="pause-for" className="h-4 w-4 accent-[var(--color-brand-600)]" checked={minutes === c.minutes} onChange={() => setMinutes(c.minutes)} />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <Input label="Reason (shown to customers, optional)" value={reason} maxLength={80} placeholder="Heavy rain" onChange={(e) => setReason(e.target.value)} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PAUSE_REASONS.map((r) => (
              <button key={r} type="button" onClick={() => setReason(r)} className={cn("tap h-9 rounded-full border px-3 text-xs font-semibold", reason === r ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line text-ink-2")}>{r}</button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function Legend({ className }: { className: string }) { return <span aria-hidden className={cn("inline-block h-2.5 w-2.5 rounded-full ring-2 ring-white", className)} />; }
function Fact({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return <div className="rounded-lg bg-surface px-3 py-2"><dt className="text-[11px] font-medium uppercase tracking-wide text-ink-3">{label}</dt><dd className={cn("tabular text-base font-semibold", danger ? "text-danger" : "text-ink")}>{value}</dd></div>;
}
function Note({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "warning" | "danger" }) {
  const Icon = tone === "info" ? Info : TriangleAlert;
  return <p className={cn("flex gap-2 rounded-lg px-3 py-2 text-xs leading-relaxed", tone === "info" ? "bg-surface text-ink-2" : tone === "warning" ? "bg-warning-50 text-warning" : "bg-danger-50 text-danger")}><Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /><span>{children}</span></p>;
}

/** Before 0083 is in the database, or when the read failed: say so, never an empty map. */
export function ServiceAreasUnavailable({ state }: { state: "not_migrated" | "error" }) {
  return (
    <Panel title="Service areas" description="Draw where you deliver on a map, and stop or start orders in an area with one tap.">
      <p className="flex items-start gap-2.5 text-sm text-ink-2">
        <MapPinned className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
        {state === "not_migrated"
          ? "Boundaries are not switched on yet: the database update for them (0083) has not been applied. Until then delivery areas work as before, from the circles in Delivery zones below."
          : "Couldn't load the service areas just now. Reload the page to try again. Customers are not affected."}
      </p>
    </Panel>
  );
}
