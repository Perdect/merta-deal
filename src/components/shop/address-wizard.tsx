"use client";
import * as React from "react";
import dynamic from "next/dynamic";
import { ChevronLeft, Loader2 } from "lucide-react";
import type { Address } from "@/types/app";
import { AddressForm, type AddressDraft } from "./address-form";
import type { PickedLocation } from "./map-picker";

/* The map (Leaflet + tiles + geocoder) is fetched when the step opens. */
const MapPicker = dynamic(() => import("./map-picker").then((m) => m.MapPicker), {
  ssr: false,
  loading: () => <div className="flex min-h-[520px] items-center justify-center text-sm text-ink-3" role="status"><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Opening the map…</div>,
});

/**
 * New address, the way delivery apps do it (26 Nov 2026, owner's request): the MAP comes first —
 * "Select a delivery location" (search or current location), place the pin, Confirm & Continue — then
 * "Add address details" with a card naming the pinned spot (Edit goes back to the map) above the form.
 * "Enter address manually" on the map skips the pin; the form then works as before (GPS / Choose on map
 * inside it) and the server still checks the delivery zone by pin or pincode.
 */
export function AddressWizard({ onSaved, onCancel, defaultName, defaultPhone, mapOpen: mapOpenProp, onMapOpenChange }: {
  onSaved: (a: Address) => void; onCancel?: () => void; defaultName?: string | null; defaultPhone?: string | null;
  /** Hosts that own the screen header (title + close) drive the step from outside; they start it at `true`. */
  mapOpen?: boolean; onMapOpenChange?: (open: boolean) => void;
}) {
  const [draft, setDraft] = React.useState<AddressDraft | null>(null);
  const [mapOpenOwn, setMapOpenOwn] = React.useState(true);
  const headed = mapOpenProp !== undefined;
  const mapOpen = mapOpenProp ?? mapOpenOwn;
  const setMapOpen = (open: boolean) => { setMapOpenOwn(open); onMapOpenChange?.(open); };
  const [picked, setPicked] = React.useState<PickedLocation | null>(null);

  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  if (mapOpen) {
    const dl = num(draft?.lat), dg = num(draft?.lng);
    const start = dl != null && dg != null ? { lat: dl, lng: dg } : picked ? { lat: picked.lat, lng: picked.lng } : null;
    return (
      <div className="flex h-full flex-col">
        {/* Only when returning from the details to change the pin, and only without a host header. */}
        {headed || !(picked || draft) ? null : <button type="button" onClick={() => setMapOpen(false)} className="tap mb-1 inline-flex min-h-11 items-center gap-1 self-start px-4 text-sm font-semibold text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:px-0"><ChevronLeft className="h-4 w-4" aria-hidden /> Back to address details</button>}
        <MapPicker initial={start} intro={!start} confirmLabel="Confirm & Continue" onConfirm={(p) => { setPicked(p); setMapOpen(false); }} onManual={() => setMapOpen(false)} />
      </div>
    );
  }

  const placeTitle = picked ? picked.area ?? picked.street ?? picked.formatted?.split(",")[0]?.trim() ?? picked.city ?? "Pinned location" : null;
  const placeLine = picked ? (picked.formatted ? picked.formatted.split(",").slice(0, 4).join(",").trim() : `${picked.lat.toFixed(5)}, ${picked.lng.toFixed(5)}`) : null;

  return (
    <div className="max-sm:px-4 max-sm:py-4">
      <AddressForm
        key={picked ? `${picked.lat},${picked.lng}` : "form"}
        initial={{
          ...(draft ? { type: draft.type, label: draft.label ?? null, full_name: draft.full_name, phone: draft.phone, house: draft.house, street: draft.street ?? "", area: draft.area, landmark: draft.landmark ?? null, city: draft.city, pincode: draft.pincode, lat: num(draft.lat), lng: num(draft.lng), is_default: Boolean(draft.is_default) } : {}),
          ...(picked ? { lat: picked.lat, lng: picked.lng, area: draft?.area || picked.area || "", street: draft?.street || picked.street || "" } : {}),
        } as Partial<Address>}
        pinLabel={placeTitle}
        pinSummary={picked ? { title: placeTitle ?? "Pinned location", line: placeLine ?? "" } : null}
        defaultName={defaultName} defaultPhone={defaultPhone} onSaved={onSaved} onCancel={onCancel}
        onChooseMap={(d) => { setDraft(d); setMapOpen(true); }} />
    </div>
  );
}
