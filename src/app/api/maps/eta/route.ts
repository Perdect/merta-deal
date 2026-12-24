import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env";
import { site } from "@/config/site";
import { haversineKm } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * Route ETA between two points. Uses the Google Routes API (computeRoutes, two-wheeler, traffic-aware)
 * when a server key exists — Distance Matrix is a legacy API Google no longer enables for new projects.
 * Otherwise, or when Google declines, a straight-line estimate clearly flagged as `estimate: true`.
 * `path=1` also returns the road route as Google's encoded polyline (`polyline`), drawn on the delivery
 * maps; it is absent whenever the answer is a straight-line estimate, so no road is ever drawn at a guess.
 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const [olat, olng, dlat, dlng] = ["olat", "olng", "dlat", "dlng"].map((k) => Number(p.get(k)));
  if ([olat, olng, dlat, dlng].some((n) => Number.isNaN(n))) return NextResponse.json({ error: "olat, olng, dlat, dlng required" }, { status: 400 });
  // nav=1 (the rider's in-app navigation) also returns the turn-by-turn steps, in the rider's language.
  const withSteps = p.get("nav") === "1";
  const withPath = withSteps || p.get("path") === "1";
  const lang = p.get("lang") === "hi" ? "hi" : "en-IN";
  const { mapsServerKey: key, mapsServerKeyOwn } = serverEnv();
  // Why Google gave no route, in its own short status word (never the key): shown in the answer's note so a
  // missing or refused key can be told apart from "no road between these points" without the server's logs.
  let why = "";
  if (key) {
    try {
      const r = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": ["routes.duration", "routes.distanceMeters", ...(withPath ? ["routes.polyline.encodedPolyline"] : []), ...(withSteps ? ["routes.legs.steps.distanceMeters", "routes.legs.steps.polyline.encodedPolyline", "routes.legs.steps.navigationInstruction"] : [])].join(","), Referer: `${site.url}/` },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: olat, longitude: olng } } },
          destination: { location: { latLng: { latitude: dlat, longitude: dlng } } },
          travelMode: "TWO_WHEELER", routingPreference: "TRAFFIC_AWARE", regionCode: "IN", ...(withSteps ? { languageCode: lang } : {}),
        }),
        cache: "no-store",
      });
      const d = await r.json() as { routes?: { duration?: string; distanceMeters?: number; polyline?: { encodedPolyline?: string }; legs?: { steps?: { distanceMeters?: number; polyline?: { encodedPolyline?: string }; navigationInstruction?: { maneuver?: string; instructions?: string } }[] }[] }[]; error?: { status?: string; message?: string } };
      const route = d.routes?.[0];
      if (r.ok && route?.duration && route.distanceMeters != null) {
        return NextResponse.json({ estimate: false, distance_km: route.distanceMeters / 1000, duration_min: Math.max(1, Math.round(parseFloat(route.duration) / 60)), source: "google_routes", ...(withPath && route.polyline?.encodedPolyline ? { polyline: route.polyline.encodedPolyline } : {}),
          ...(withSteps ? { steps: (route.legs ?? []).flatMap((l) => l.steps ?? []).filter((st) => st.polyline?.encodedPolyline).map((st) => ({ m: st.distanceMeters ?? 0, p: st.polyline!.encodedPolyline!, i: st.navigationInstruction?.instructions ?? "", k: st.navigationInstruction?.maneuver ?? "" })) } : {}) });
      }
      why = r.ok ? "no road route between these points" : `Google answered ${r.status}${d.error?.status ? ` ${d.error.status}` : ""}`;
      console.warn("maps/eta: Google Routes returned", r.status, d.error?.status ?? "", (d.error?.message ?? "").slice(0, 200));
    } catch (e) { why = "Google could not be reached"; console.warn("maps/eta: Google Routes failed", (e as Error).message); }
  }
  const km = haversineKm(olat, olng, dlat, dlng);
  return NextResponse.json({ estimate: true, distance_km: Number(km.toFixed(2)), duration_min: Math.max(2, Math.round((km * 1.3 / 22) * 60)), source: "straight_line", note: !key ? "GOOGLE_MAPS_SERVER_API_KEY not configured" : `Google Routes returned no route (${why || "unknown"}${mapsServerKeyOwn ? "" : "; GOOGLE_MAPS_SERVER_API_KEY is not set, the website's key was tried"})` });
}
