import { notFound } from "next/navigation";
import { PortalTheme } from "@/components/shared/portal-theme";
import { ServiceAreasPanel, ServiceAreasUnavailable } from "@/components/admin/service-areas/service-areas-panel";
import type { AdminArea, AreaOverview, BoundaryPoint } from "@/lib/service-areas";

/**
 * Development only (404 in production): Admin → Delivery → Service areas with made-up areas and address
 * points, so the map, drawing a boundary and Stop / Start orders can be tried without a staff sign-in.
 * The panel runs in its `sample` mode: every button changes the copy on screen and sends nothing.
 *   ?state=circles (default: today's four circles) | drawn | paused | missing | error
 */
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const zone = (n: number, name: string, lat: number, lng: number, r: number, extra: Partial<AdminArea> = {}): AdminArea => ({
  id: uid(n), name, city_id: uid(900), is_active: true, boundary: null, center_lat: lat, center_lng: lng, radius_km: r, area_km2: Math.PI * r * r,
  paused: false, paused_at: null, paused_until: null, paused_reason: null, delivery_fee: 29, eta_min_minutes: 30, eta_max_minutes: 35, ...extra,
});
const TOWN: BoundaryPoint[] = [[26.6642, 74.0262], [26.6655, 74.0371], [26.6598, 74.0468], [26.6497, 74.0502], [26.6392, 74.0471], [26.6331, 74.0372], [26.6349, 74.0243], [26.6431, 74.0171], [26.6548, 74.0178]];
// Sample address points only: a spread round the middle of town, three of them out on the roads.
const POINTS = [[26.6489, 74.0331], [26.6471, 74.0352], [26.6502, 74.0309], [26.6455, 74.0298], [26.6521, 74.0366], [26.6436, 74.0341], [26.6478, 74.0262], [26.6512, 74.0412], [26.6549, 74.0321], [26.6418, 74.0289],
  [26.6463, 74.0388], [26.6494, 74.0277], [26.6532, 74.0251], [26.6402, 74.0362], [26.6576, 74.0349], [26.6449, 74.0421], [26.6385, 74.0318], [26.6601, 74.0291], [26.6712, 74.0188], [26.6294, 74.0525], [26.6858, 74.0052]];

export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { state } = await searchParams;
  if (state === "missing" || state === "error") {
    return <Frame><ServiceAreasUnavailable state={state === "missing" ? "not_migrated" : "error"} /></Frame>;
  }
  const circles = [zone(1, "Merta Central", 26.6486, 74.0334, 3), zone(2, "Station Road", 26.642, 74.025, 3), zone(3, "Nagaur Road", 26.66, 74.03, 3.5), zone(4, "Jodhpur Road", 26.64, 74.042, 3.5)];
  const drawn = [
    zone(1, "Merta City", 26.6494, 74.0338, 2.1, { boundary: TOWN, area_km2: 8.6 }),
    zone(2, "Station Road", 26.642, 74.025, 3, { is_active: false }),
    zone(5, "Merta Road", 26.69, 74.0, 2.5),
  ];
  const zones = state === "drawn" ? drawn
    : state === "paused" ? [{ ...drawn[0], paused: true, paused_at: "2026-12-26T06:00:00.000Z", paused_until: null, paused_reason: "Heavy rain" }, drawn[1], drawn[2]]
    : circles;
  const overview: AreaOverview = {
    zones, points: POINTS.map(([lat, lng]) => ({ lat, lng, zone_id: null })),
    pickup: { lat: 26.6478, lng: 74.0322, name: "Sample shop" }, max_pin_km: 25, pin_required: false, no_pin_addresses: 7,
  };
  return <Frame><ServiceAreasPanel overview={overview} sample /></Frame>;
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="theme-admin min-h-dvh bg-surface p-3 text-ink sm:p-6">
      <PortalTheme portal="admin" />
      <div className="mx-auto max-w-6xl">{children}</div>
    </div>
  );
}
