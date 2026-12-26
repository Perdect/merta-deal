/**
 * Service areas (0083): where Merta Deal delivers, as shapes on a map.
 *
 * An area is a drawn boundary (a list of [lat, lng] points) or, without one, a circle round a centre.
 * The database decides who can order (`find_zone` / `service_status`); the geometry here is the same
 * arithmetic, used only to draw, to preview a boundary while it is being drawn and to count the saved
 * addresses a new boundary would leave outside. No dependencies, so the admin map, the customer map
 * and the checks all share it.
 */
export type LatLng = { lat: number; lng: number };
/** One boundary point as the database stores it: [latitude, longitude]. */
export type BoundaryPoint = [number, number];

/** What the shop's maps draw (`service_areas()`): areas that are switched on. */
export type ServiceArea = {
  id: string; name: string; boundary: BoundaryPoint[] | null;
  center_lat: number; center_lng: number; radius_km: number;
  paused: boolean; paused_reason: string | null; paused_until: string | null;
};

/** One area as staff see it (`admin_service_area_overview()`). */
export type AdminArea = {
  id: string; name: string; city_id: string; is_active: boolean; boundary: BoundaryPoint[] | null;
  center_lat: number; center_lng: number; radius_km: number; area_km2: number | null;
  paused: boolean; paused_at: string | null; paused_until: string | null; paused_reason: string | null;
  delivery_fee: number; eta_min_minutes: number; eta_max_minutes: number;
};
/** A saved address on the staff map: where it is and which area decides for it today. Nothing else. */
export type AddressPoint = { lat: number; lng: number; zone_id: string | null };
export type AreaOverview = {
  zones: AdminArea[]; points: AddressPoint[];
  pickup: { lat?: number; lng?: number; name?: string } | null;
  max_pin_km: number; pin_required: boolean; no_pin_addresses: number;
};

/** The answer of `service_status` / `check_serviceability` for one place. */
export type ServiceStatus = "ok" | "paused" | "outside" | "pin_required";

export const MIN_POINTS = 3;
export const MAX_POINTS = 300;

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Ray casting, even-odd: the same rule as `_point_in_boundary` in SQL. */
export function pointInBoundary(p: LatLng, b: BoundaryPoint[] | null | undefined): boolean {
  if (!b || b.length < MIN_POINTS) return false;
  let inside = false;
  for (let i = 0, j = b.length - 1; i < b.length; j = i++) {
    const [yi, xi] = b[i], [yj, xj] = b[j];
    if ((yi > p.lat) !== (yj > p.lat) && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Shoelace on a local flat projection: the same figure as `_boundary_area_km2` in SQL. */
export function boundaryAreaKm2(b: BoundaryPoint[]): number {
  if (b.length < MIN_POINTS) return 0;
  const lat0 = b.reduce((s, p) => s + p[0], 0) / b.length;
  const kx = 111.32 * Math.cos(rad(lat0)), ky = 110.574;
  let s = 0;
  for (let i = 0; i < b.length; i++) {
    const j = (i + 1) % b.length;
    s += b[i][1] * kx * (b[j][0] * ky) - b[j][1] * kx * (b[i][0] * ky);
  }
  return Math.abs(s) / 2;
}

type Shape = Pick<ServiceArea, "boundary" | "center_lat" | "center_lng" | "radius_km">;

export function areaContains(a: Shape, p: LatLng): boolean {
  return a.boundary ? pointInBoundary(p, a.boundary) : haversineKm(p, { lat: a.center_lat, lng: a.center_lng }) <= a.radius_km;
}

export function areaSizeKm2(a: Shape): number {
  return a.boundary ? boundaryAreaKm2(a.boundary) : Math.PI * a.radius_km * a.radius_km;
}

/** A circle as boundary points, to start a drawing from the circle an area has today. */
export function circleBoundary(center: LatLng, radiusKm: number, points = 16): BoundaryPoint[] {
  const out: BoundaryPoint[] = [];
  const dLat = radiusKm / 110.574, dLng = radiusKm / (111.32 * Math.cos(rad(center.lat)));
  for (let i = 0; i < points; i++) {
    const t = (2 * Math.PI * i) / points;
    out.push([round6(center.lat + dLat * Math.cos(t)), round6(center.lng + dLng * Math.sin(t))]);
  }
  return out;
}

export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Do two sides of the boundary cross each other? (A figure of eight: the inside is then not what was meant.) */
export function boundaryCrossesItself(b: BoundaryPoint[]): boolean {
  const n = b.length;
  if (n < 4) return false;
  const side = (i: number): [BoundaryPoint, BoundaryPoint] => [b[i], b[(i + 1) % n]];
  const orient = (p: BoundaryPoint, q: BoundaryPoint, r: BoundaryPoint) => Math.sign((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue; // neighbours share a corner
      const [a1, a2] = side(i), [b1, b2] = side(j);
      if (orient(a1, a2, b1) * orient(a1, a2, b2) < 0 && orient(b1, b2, a1) * orient(b1, b2, a2) < 0) return true;
    }
  }
  return false;
}

/**
 * Which area decides for a place: of the switched-on areas that contain it, the smallest, then the
 * nearest centre: the order `_service_zone` uses. Null = outside every area.
 */
export function decidingArea<T extends Shape & { id: string }>(areas: T[], p: LatLng): T | null {
  let best: T | null = null, bestSize = Infinity, bestDist = Infinity;
  for (const a of areas) {
    if (!areaContains(a, p)) continue;
    const size = areaSizeKm2(a), dist = haversineKm(p, { lat: a.center_lat, lng: a.center_lng });
    if (size < bestSize - 1e-9 || (Math.abs(size - bestSize) <= 1e-9 && dist < bestDist)) { best = a; bestSize = size; bestDist = dist; }
  }
  return best;
}

export function formatKm2(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return n < 1 ? `${Math.round(n * 100) / 100} km²` : n < 100 ? `${Math.round(n * 10) / 10} km²` : `${Math.round(n)} km²`;
}

/** "Circle · 3 km" or "Drawn boundary · 4.2 km²". */
export function shapeLabel(a: Shape & { area_km2?: number | null }): string {
  return a.boundary ? `Drawn boundary · ${formatKm2(a.area_km2 ?? boundaryAreaKm2(a.boundary))}` : `Circle · ${a.radius_km} km`;
}

/** How long a stop lasts, as offered to staff. `null` = until someone starts it again. */
export const PAUSE_CHOICES: { minutes: number | null; label: string }[] = [
  { minutes: null, label: "Until I start it again" },
  { minutes: 30, label: "30 minutes" },
  { minutes: 60, label: "1 hour" },
  { minutes: 120, label: "2 hours" },
  { minutes: 240, label: "4 hours" },
];
export const PAUSE_REASONS = ["Heavy rain", "No rider available", "Too many orders", "Shop closed", "Road closed"];

/** "back at 4:30 pm" for a pause with an end, in India time. */
export function pauseUntilLabel(until: string | null): string | null {
  if (!until) return null;
  const d = new Date(until);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toLowerCase();
}

/** Is this value a usable boundary (what the database will accept)? */
export function isBoundary(v: unknown): v is BoundaryPoint[] {
  return Array.isArray(v) && v.length >= MIN_POINTS && v.length <= MAX_POINTS
    && v.every((p) => Array.isArray(p) && p.length === 2 && typeof p[0] === "number" && typeof p[1] === "number"
      && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180);
}
