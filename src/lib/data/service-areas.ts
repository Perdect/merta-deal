import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";
import { adminRpc } from "@/lib/data/admin";
import type { AreaOverview, ServiceArea } from "@/lib/service-areas";

const MISSING = /could not find the function|PGRST202|function .* does not exist|schema cache/i;

/**
 * Everything the staff map draws (0083, `admin_service_area_overview`): `on` with the areas, the shop and
 * the saved-address points; `not_migrated` while the function is not in the database yet (the panel then
 * says boundaries are not switched on, never "no areas"); `error` when the read failed.
 */
export type AreaOverviewRead = { state: "on"; overview: AreaOverview } | { state: "not_migrated" } | { state: "error" };
export const getServiceAreaOverview = cache(async (): Promise<AreaOverviewRead> => {
  try {
    const { data, error } = await adminRpc<AreaOverview>("admin_service_area_overview");
    if (error) return MISSING.test(error.message) ? { state: "not_migrated" } : { state: "error" };
    return data && Array.isArray(data.zones) ? { state: "on", overview: data } : { state: "error" };
  } catch { return { state: "error" }; }
});

/**
 * The areas that are switched on, for the shop's own maps (`service_areas()`): shapes and whether each
 * is paused, nothing about fees or people. Public and cached like the settings (staff changes expire the
 * tag at once). An empty list also covers a database without 0083: the maps then draw no outline.
 */
const cachedAreas = unstable_cache(async (): Promise<ServiceArea[]> => {
  const supabase = createPublicClient();
  const rpc = supabase.rpc.bind(supabase) as unknown as (fn: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc("service_areas");
  if (error) {
    // A missing function is a settled answer (nothing to draw); any other failure must not be kept for an hour.
    if (MISSING.test(error.message)) return [];
    throw new Error(error.message);
  }
  return Array.isArray(data) ? (data as ServiceArea[]) : [];
  // An hour, like the other public reads (a shorter time here would make /delivery-area rebuild that often);
  // every staff change expires the tag at once, and a timed stop's end is worked out from the clock by the reader.
}, ["service-areas-1"], { tags: ["settings"], revalidate: 3600 });
export const getServiceAreas = cache(async (): Promise<ServiceArea[]> => { try { return await cachedAreas(); } catch { return []; } });
