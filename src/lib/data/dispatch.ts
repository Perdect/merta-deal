import "server-only";
import { cache } from "react";
import { adminRpc } from "@/lib/data/admin";

/** One rider as the preferred-riders panel shows it (0073). `position` is 1-based, null when not on the list. */
export type PreferredRider = { id: string; name: string | null; phone: string | null; status: "pending" | "active" | "suspended"; is_online: boolean; active_count: number; can_take: boolean; preferred: boolean; position: number | null };
export type PreferredRidersData = { enabled: boolean; offer_seconds: number; normal_offer_seconds: number; max_active: number; riders: PreferredRider[] };
/** `not_migrated`: migration 0073 is not applied to this database yet. `error`: the read failed; nothing is assumed. */
export type PreferredRidersState = { state: "on"; data: PreferredRidersData } | { state: "not_migrated" } | { state: "error"; message: string };

/** The preferred riders for automatic assignment, in order, with every other active rider after them. Admins only (the function checks). */
export const getPreferredRiders = cache(async (): Promise<PreferredRidersState> => {
  const { data, error } = await adminRpc<PreferredRidersData>("admin_preferred_riders");
  if (error) {
    const e = error as { message: string; code?: string };
    if (e.code === "PGRST202" || e.code === "42883" || /admin_preferred_riders/.test(e.message) && /find|exist/i.test(e.message)) return { state: "not_migrated" };
    return { state: "error", message: e.message };
  }
  if (!data || !Array.isArray(data.riders)) return { state: "error", message: "No answer" };
  return { state: "on", data };
});
