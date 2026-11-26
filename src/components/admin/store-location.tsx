"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { APIProvider, AdvancedMarker, Map } from "@vis.gl/react-google-maps";
import { Crosshair, Save, Store as StoreIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { Panel } from "@/components/admin/kit";
import { updateSettingAction } from "@/lib/actions/admin";
import { env, isMapsConfigured } from "@/lib/env";
import type { Json } from "@/types/database";

type Point = { lat: number; lng: number };
type Fix = Point & { accuracy: number | null };

/**
 * The store's spot on every delivery map and the point riders collect from (setting `pickup_point`).
 * Stand at the shop, tap "Use my current location": the phone's own GPS fills the pin, which can be dragged
 * to the exact door before saving. Only lat / lng change; the name, address and phone in the setting stay.
 * Nothing is saved until Save is pressed, and the GPS accuracy the phone reports is shown, never assumed.
 */
export function StoreLocationPanel({ value }: { value: Json | undefined }) {
  const router = useRouter();
  const pp = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, Json>;
  const saved: Point | null = typeof pp.lat === "number" && typeof pp.lng === "number" ? { lat: pp.lat, lng: pp.lng } : null;
  const [draft, setDraft] = React.useState<Fix | null>(null);
  const [locating, setLocating] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const shown = draft ?? (saved ? { ...saved, accuracy: null } : null);
  const changed = Boolean(draft && (!saved || draft.lat !== saved.lat || draft.lng !== saved.lng));

  const locate = () => {
    if (!("geolocation" in navigator)) { toast.error("This browser can't share its location"); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocating(false); setDraft({ lat: round(p.coords.latitude), lng: round(p.coords.longitude), accuracy: Math.round(p.coords.accuracy) }); },
      (e) => { setLocating(false); toast.error("Couldn't get your location", e.code === e.PERMISSION_DENIED ? "Allow location for this site in the browser, then try again." : "Move near a window or outdoors and try again."); },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };
  const save = async () => {
    if (!draft || saving) return;
    setSaving(true);
    const r = await updateSettingAction("pickup_point", { ...pp, lat: draft.lat, lng: draft.lng });
    setSaving(false);
    if (!r.ok) { toast.error("Couldn't save the store location", r.error); return; }
    toast.success("Store location saved", "New orders and the delivery maps use it from now on.");
    setDraft(null);
    router.refresh();
  };

  return (
    <Panel title="Store location" description="The shop's pin on the delivery maps and where riders collect orders. Stand at the shop and use your phone's location, then drag the pin to the door if needed.">
      {isMapsConfigured() && shown ? (
        <APIProvider apiKey={env.mapsKey}>
          <div className="overflow-hidden rounded-lg border border-line">
            <Map key={`${shown.lat},${shown.lng}-${draft ? "d" : "s"}`} defaultCenter={shown} defaultZoom={18} mapId={env.mapsMapId} gestureHandling="greedy" disableDefaultUI clickableIcons={false} className="h-56 w-full">
              <AdvancedMarker position={shown} draggable title="Drag to the shop's door"
                onDragEnd={(e) => { const ll = e.latLng; if (ll) setDraft({ lat: round(ll.lat()), lng: round(ll.lng()), accuracy: draft?.accuracy ?? null }); }}>
                <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-brand-600 text-white shadow-float"><StoreIcon className="h-4.5 w-4.5" aria-hidden /></span>
              </AdvancedMarker>
            </Map>
          </div>
        </APIProvider>
      ) : !shown ? <p className="rounded-lg bg-surface-2 p-3 text-sm text-ink-2">No store location is saved yet.</p> : null}

      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-surface-2 px-3 py-2"><dt className="text-ink-3">Saved</dt><dd className="mt-0.5 font-mono tabular text-ink">{saved ? `${saved.lat.toFixed(6)}, ${saved.lng.toFixed(6)}` : "—"}</dd></div>
        <div className={draft ? "rounded-lg bg-warning-50 px-3 py-2" : "rounded-lg bg-surface-2 px-3 py-2"}><dt className="text-ink-3">{draft ? "New (not saved)" : "New"}</dt><dd className="mt-0.5 font-mono tabular text-ink">{draft ? `${draft.lat.toFixed(6)}, ${draft.lng.toFixed(6)}` : "—"}</dd></div>
      </dl>
      {draft?.accuracy != null ? (
        <p className={draft.accuracy > 50 ? "mt-2 text-xs font-medium text-warning" : "mt-2 text-xs text-ink-3"}>
          Your phone says this is accurate to about {draft.accuracy} m.{draft.accuracy > 50 ? " That is rough: try again outdoors, or drag the pin to the shop." : ""}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" onClick={locate} loading={locating}><Crosshair className="h-4 w-4" aria-hidden />Use my current location</Button>
        <Button onClick={() => void save()} loading={saving} disabled={!changed}><Save className="h-4 w-4" aria-hidden />Save store location</Button>
        {draft ? <Button variant="ghost" onClick={() => setDraft(null)} disabled={saving}>Cancel</Button> : null}
      </div>
    </Panel>
  );
}

/** Six decimals ≈ 10 cm: more than any phone fix, and what the setting has always held. */
const round = (n: number) => Math.round(n * 1e6) / 1e6;
