"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { APIProvider, AdvancedMarker, Map } from "@vis.gl/react-google-maps";
import { Crosshair, MapPin, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { Panel } from "@/components/admin/kit";
import { saveLocalitiesAction } from "@/lib/actions/admin";
import { env, isMapsConfigured } from "@/lib/env";
import { parseLocalities, type Locality } from "@/lib/localities";
import type { Json } from "@/types/database";

type Point = { lat: number; lng: number };

/**
 * Areas of Merta (setting `service_localities`, src/lib/localities.ts). Each area is a name and a pin; a
 * customer who shares their location sees the nearest area's name ("Civil Lines, Merta City") when it is
 * within 800 m. The easiest way to add one is to stand there and tap "Use my current location"; the pin can
 * be dragged before adding. Nothing is saved until "Save areas".
 */
export function LocalitiesPanel({ value, center }: { value: Json | undefined; center: Point | null }) {
  const router = useRouter();
  const [list, setList] = React.useState<Locality[]>(() => parseLocalities(value));
  const [name, setName] = React.useState("");
  const [pin, setPin] = React.useState<(Point & { accuracy?: number | null }) | null>(null);
  const [locating, setLocating] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const start = pin ?? center ?? { lat: 26.6478, lng: 74.0322 };

  const locate = () => {
    if (!("geolocation" in navigator)) { toast.error("This browser has no GPS"); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocating(false); setPin({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); },
      (e) => { setLocating(false); toast.error(e.code === e.PERMISSION_DENIED ? "Location permission is blocked for this site" : "Could not get a GPS fix. Try again outside."); },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  };
  const add = () => {
    const n = name.trim();
    if (n.length < 2) { toast.error("Type the area's name first"); return; }
    if (!pin) { toast.error("Set the pin first: use your location or drag the pin on the map"); return; }
    if (list.some((l) => l.name.toLowerCase() === n.toLowerCase())) { toast.error(`${n} is already in the list`); return; }
    setList((cur) => [...cur, { name: n, lat: pin.lat, lng: pin.lng }]); setName(""); setPin(null); setDirty(true);
  };
  const save = async () => {
    setSaving(true);
    const r = await saveLocalitiesAction(list);
    setSaving(false);
    if (!r.ok) { toast.error(r.error); return; }
    setDirty(false); toast.success(`Areas saved (${r.data.count})`, "Customers near one of them now see its name."); router.refresh();
  };

  return (
    <Panel title="Areas of Merta" description="Name the areas you deliver to. A customer who shares their location sees the nearest area's name (within 800 m), e.g. Civil Lines, Gandhi Chowk.">
      <div className="space-y-3">
        {list.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {list.map((l) => (
              <li key={l.name} className="flex items-center gap-2 px-3 py-2 text-sm">
                <MapPin className="h-4 w-4 shrink-0 text-brand-700" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium text-ink">{l.name}</span>
                <span className="hidden text-xs tabular text-ink-3 sm:inline">{l.lat.toFixed(4)}, {l.lng.toFixed(4)}</span>
                <button type="button" aria-label={`Remove ${l.name}`} onClick={() => { setList((cur) => cur.filter((x) => x !== l)); setDirty(true); }} className="tap flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 hover:bg-danger-50 hover:text-danger"><Trash2 className="h-4 w-4" aria-hidden /></button>
              </li>
            ))}
          </ul>
        ) : <p className="rounded-xl bg-surface-2 px-3 py-3 text-sm text-ink-3">No areas yet. Customers see only the city name until you add some.</p>}

        <div className="rounded-xl border border-dashed border-line-2 p-3">
          <p className="text-sm font-semibold text-ink">Add an area</p>
          <Input className="mt-2" placeholder="Area name, e.g. Civil Lines" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Area name" />
          <Button type="button" variant="outline" size="sm" className="mt-2" loading={locating} onClick={locate}><Crosshair className="h-4 w-4" aria-hidden /> Use my current location</Button>
          {pin?.accuracy ? <p className="mt-1 text-xs text-ink-3">GPS accuracy about {Math.round(pin.accuracy)} m{pin.accuracy > 100 ? " — drag the pin to the right spot" : ""}.</p> : null}
          {isMapsConfigured() ? (
            <div className="mt-2 overflow-hidden rounded-xl border border-line">
              <APIProvider apiKey={env.mapsKey}>
                <Map key={`${start.lat.toFixed(5)},${start.lng.toFixed(5)}`} defaultCenter={start} defaultZoom={16} mapId={env.mapsMapId} gestureHandling="greedy" disableDefaultUI clickableIcons={false} className="h-48 w-full"
                  onClick={(e) => { const ll = e.detail.latLng; if (ll) setPin({ lat: ll.lat, lng: ll.lng }); }}>
                  {pin ? <AdvancedMarker position={pin} draggable onDragEnd={(e) => { const ll = e.latLng; if (ll) setPin({ lat: ll.lat(), lng: ll.lng() }); }} /> : null}
                </Map>
              </APIProvider>
            </div>
          ) : null}
          <p className="mt-1 text-xs text-ink-3">Tap the map to drop the pin, or use your location while standing in the area.</p>
          <Button type="button" size="sm" className="mt-2" onClick={add}><Plus className="h-4 w-4" aria-hidden /> Add to list</Button>
        </div>

        <Button type="button" fullWidth loading={saving} disabled={!dirty} onClick={save}><Save className="h-4 w-4" aria-hidden /> Save areas</Button>
      </div>
    </Panel>
  );
}
