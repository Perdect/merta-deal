"use client";
import * as React from "react";
import { Modal } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { MapPicker } from "@/components/shop/map-picker";
import type { ServiceArea } from "@/lib/service-areas";

const TOWN: ServiceArea["boundary"] = [[26.6642, 74.0262], [26.6655, 74.0371], [26.6598, 74.0468], [26.6497, 74.0502], [26.6392, 74.0471], [26.6331, 74.0372], [26.6349, 74.0243], [26.6431, 74.0171], [26.6548, 74.0178]];

/** The map step as the address sheet hosts it, fed a sample boundary. Confirm saves nothing. */
export function CustomerAreaPreview({ paused }: { paused: boolean }) {
  const [open, setOpen] = React.useState(true);
  const areas = React.useMemo<ServiceArea[]>(() => [{ id: "sample", name: "Sample town", boundary: TOWN, center_lat: 26.6494, center_lng: 74.0338, radius_km: 2.1, paused, paused_reason: paused ? "Heavy rain" : null, paused_until: null }], [paused]);
  return (
    <div className="p-6">
      <Button onClick={() => setOpen(true)}>Open the address map</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Location information" size="screen">
        <MapPicker sample={areas} onConfirm={() => toast.success("Preview: the pin is inside the area, the address form would open next. Nothing was saved.")} />
      </Modal>
    </div>
  );
}
