"use server";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError } from "@/lib/utils";
import { isBoundary, round6, type BoundaryPoint } from "@/lib/service-areas";
import type { ActionResult } from "./cart";

/**
 * Staff changes to the service areas (0083). Every change goes through an audited database function that
 * checks the caller is an admin itself; nothing here writes `delivery_zones` except the on / off switch,
 * which is the same direct, admin-only write the zone form has always made.
 */
const uuid = z.string().uuid("Invalid area");
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

async function admin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("SESSION_EXPIRED");
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) throw new Error("FORBIDDEN");
  return { supabase, rpc: supabase.rpc.bind(supabase) as unknown as Rpc };
}
/** The staff page, and the shop's cached copy of the areas (the outline on the address map). */
function changed() { revalidatePath("/admin/delivery"); revalidateTag("settings", { expire: 0 }); }
const fail = (e: unknown): ActionResult<never> => ({ ok: false, error: friendlyError(e) });
const clean = (b: BoundaryPoint[]): BoundaryPoint[] => b.map(([lat, lng]) => [round6(lat), round6(lng)]);

/** Draw, redraw or (with null) remove an area's boundary. */
export async function setZoneBoundaryAction(zoneId: string, boundary: BoundaryPoint[] | null): Promise<ActionResult<{ area_km2: number | null; points: number }>> {
  if (!uuid.safeParse(zoneId).success) return { ok: false, error: "Invalid area" };
  if (boundary !== null && !isBoundary(boundary)) return { ok: false, error: "Draw at least 3 points around the area." };
  try {
    const { rpc } = await admin();
    const { data, error } = await rpc("admin_set_zone_boundary", { p_zone_id: zoneId, p_boundary: boundary ? clean(boundary) : null });
    if (error) return fail(error);
    changed();
    return { ok: true, data: data as { area_km2: number | null; points: number } };
  } catch (e) { return fail(e); }
}

/** A new area from a drawn boundary; fee and delivery time start from the shop's settings. */
export async function createServiceAreaAction(name: string, boundary: BoundaryPoint[]): Promise<ActionResult<{ id: string }>> {
  const n = name.trim();
  if (n.length < 2 || n.length > 80) return { ok: false, error: "Give the area a name of 2 to 80 letters." };
  if (!isBoundary(boundary)) return { ok: false, error: "Draw at least 3 points around the area." };
  try {
    const { rpc } = await admin();
    const { data, error } = await rpc("admin_create_service_area", { p_name: n, p_boundary: clean(boundary) });
    if (error) return fail(error);
    changed();
    return { ok: true, data: { id: (data as { id: string }).id } };
  } catch (e) { return fail(e); }
}

/**
 * Stop or start new orders: in one area, or (zoneId null) in every area that is switched on.
 * `minutes` null = until someone starts it again.
 */
export async function pauseZoneAction(zoneId: string | null, paused: boolean, reason?: string | null, minutes?: number | null): Promise<ActionResult<{ changed: number }>> {
  if (zoneId !== null && !uuid.safeParse(zoneId).success) return { ok: false, error: "Invalid area" };
  if (minutes != null && (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440)) return { ok: false, error: "Choose 5 minutes to 24 hours, or leave it open." };
  try {
    const { rpc } = await admin();
    const { data, error } = await rpc("admin_pause_zone", { p_zone_id: zoneId, p_paused: paused, p_reason: reason?.trim() || null, p_minutes: paused ? minutes ?? null : null });
    if (error) return fail(error);
    changed();
    return { ok: true, data: { changed: Number((data as { changed?: number })?.changed ?? 0) } };
  } catch (e) { return fail(e); }
}

/** Switch an area on or off (off = it is not a delivery area at all; its boundary and settings are kept). */
export async function setZoneActiveAction(zoneId: string, active: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(zoneId).success) return { ok: false, error: "Invalid area" };
  try {
    const { supabase } = await admin();
    const { data: before } = await supabase.from("delivery_zones").select("is_active, name").eq("id", zoneId).maybeSingle();
    if (!before) return { ok: false, error: "That area no longer exists. Refresh the page." };
    const { error } = await supabase.from("delivery_zones").update({ is_active: active }).eq("id", zoneId);
    if (error) return fail(error);
    await supabase.rpc("admin_audit", { p_action: active ? "zone.switched_on" : "zone.switched_off", p_entity: "delivery_zones", p_entity_id: zoneId, p_before: { is_active: before.is_active }, p_after: { is_active: active, name: before.name } });
    changed();
    return { ok: true, data: undefined };
  } catch (e) { return fail(e); }
}
