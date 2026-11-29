/**
 * Areas of Merta City (owner, 29 Nov 2026: "show area name like Civil Line, Gandhi Chowk, Soni Chowk").
 * Neither Google (geocoding needs billing on this key) nor OpenStreetMap names Merta's neighbourhoods, so the
 * shop keeps its own list: the public setting `service_localities` = [{ name, lat, lng }], marked on the map
 * by an admin in Admin → Settings → Areas. A position is named after the nearest listed area within
 * `MAX_KM`; farther than that it is not named at all (never a guess).
 */
export type Locality = { name: string; lat: number; lng: number };
export const LOCALITIES_KEY = "service_localities";
export const MAX_KM = 0.8;

export function parseLocalities(value: unknown): Locality[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const o = v as Partial<Locality>;
    return o && typeof o.name === "string" && o.name.trim() && Number.isFinite(o.lat) && Number.isFinite(o.lng)
      ? [{ name: o.name.trim(), lat: Number(o.lat), lng: Number(o.lng) }] : [];
  });
}

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** The nearest listed area within `maxKm`, or null. */
export function nearestLocality(lat: number, lng: number, list: Locality[], maxKm = MAX_KM): (Locality & { km: number }) | null {
  let best: (Locality & { km: number }) | null = null;
  for (const l of list) {
    const d = km({ lat, lng }, l);
    if (d <= maxKm && (!best || d < best.km)) best = { ...l, km: d };
  }
  return best;
}
