import { cache } from "react";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import type { Enums } from "@/types/database";
import type { DeliveryPartner, Notification, RiderAssignment, RiderStats } from "@/types/app";

export type AssignmentStatus = Enums<"assignment_status">;

/** The signed-in user's delivery_partners row (RLS: own row), or null when they never registered. */
/**
 * The signed-in account's delivery partner record, with a failed read kept apart from "there is none":
 * the rider layout shows the apply / other-account gate only when there certainly is no record.
 */
export const getMyRiderProfileState = cache(async (): Promise<{ rider: DeliveryPartner | null; failed: boolean }> => {
  const supabase = await createClient();
  const user = await getAuthUser();
  if (!user) return { rider: null, failed: false };
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase.from("delivery_partners").select("*").eq("user_id", user.id).maybeSingle();
    if (!error) return { rider: (data as DeliveryPartner | null) ?? null, failed: false };
  }
  return { rider: null, failed: true };
});
export const getMyRiderProfile = cache(async (): Promise<DeliveryPartner | null> => (await getMyRiderProfileState()).rider);

/**
 * What is known about the signed-in account as a delivery partner (0060, `my_rider_standing`): its own
 * record, a partner record on another account with the mobile number this session proved by OTP, and an
 * application left with that number. Statuses only. Null when it cannot be told (the migration is not
 * applied yet, or the call failed): the caller then assumes nothing.
 */
export type RiderStanding = { partner: "pending" | "active" | "suspended" | null; otherAccount: "pending" | "active" | "suspended" | null; application: "new" | "created" | "declined" | null };
export const getRiderStanding = cache(async (): Promise<RiderStanding | null> => {
  const supabase = await createClient();
  // The generated types do not know this function until `pnpm gen:types` is run after the migration.
  const { data, error } = await (supabase.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: { message: string } | null }>)("my_rider_standing");
  if (error || !data || typeof data !== "object") return null;
  const d = data as { partner?: string | null; other_account?: string | null; application?: string | null };
  return { partner: (d.partner ?? null) as RiderStanding["partner"], otherAccount: (d.other_account ?? null) as RiderStanding["otherAccount"], application: (d.application ?? null) as RiderStanding["application"] };
});

/** Dashboard numbers from `rider_dashboard_stats()`; null when the user is not a rider. */
export const getRiderStats = cache(async (): Promise<RiderStats | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rider_dashboard_stats");
  if (error || !data) return null;
  return data as unknown as RiderStats;
});

/** Assignments for the signed-in rider filtered by status. Also expires stale offers server-side. */
export async function getRiderAssignments(statuses: AssignmentStatus[]): Promise<RiderAssignment[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rider_assignments", { p_status: statuses });
  if (error || !data) return [];
  return (data as unknown as RiderAssignment[]) ?? [];
}

/** True when the rider currently has an accepted / picked-up delivery (used to keep GPS streaming). */
export const hasActiveDelivery = cache(async (riderId: string): Promise<boolean> => {
  const supabase = await createClient();
  const { count } = await supabase.from("delivery_assignments").select("id", { count: "exact", head: true }).eq("rider_id", riderId).in("status", ["accepted", "picked_up"]);
  return (count ?? 0) > 0;
});

export const getRiderNotifications = cache(async (limit = 30): Promise<{ items: Notification[]; unread: number }> => {
  const supabase = await createClient();
  const user = await getAuthUser();
  if (!user) return { items: [], unread: 0 };
  const { data } = await supabase.from("notifications").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(limit);
  const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("is_read", false);
  return { items: (data ?? []) as Notification[], unread: count ?? 0 };
});
