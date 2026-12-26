import "server-only";
import { cache } from "react";
import { getPublicSettings } from "./catalog";
import { adminRpc } from "./admin";
import type { RiderDeletionOverview, RiderDeletionStatus } from "@/types/app";

/** PostgREST / Postgres wording for "this function is not in the database": migration 0084 is not applied. */
const MISSING = /could not find the function|PGRST202|function .* does not exist|schema cache/i;

/**
 * Deletion requests for Admin → Riders (0084).
 *   on            the list (possibly empty)
 *   not_migrated  the database has no deletion functions yet: the panel says the feature is not switched on
 *   error         the read failed: the panel says so, never "no requests"
 */
export type RiderDeletionRead =
  | { state: "on"; data: RiderDeletionOverview }
  | { state: "not_migrated" }
  | { state: "error"; message: string };

export const RIDER_DELETION_FILTERS = ["open", "pending", "verified", "processing", "completed", "rejected", "cancelled", "all"] as const;
export type RiderDeletionFilter = (typeof RIDER_DELETION_FILTERS)[number];

export const getRiderDeletionRequests = cache(async (filter: RiderDeletionFilter = "open"): Promise<RiderDeletionRead> => {
  const { data, error } = await adminRpc<RiderDeletionOverview>("admin_rider_deletion_requests", { p_status: filter === "all" ? null : filter });
  if (error) return MISSING.test(error.message ?? "") ? { state: "not_migrated" } : { state: "error", message: error.message };
  if (!data) return { state: "error", message: "The database gave no answer." };
  return {
    state: "on",
    data: {
      days: Number(data.days ?? 0) || 0,
      requests: Array.isArray(data.requests) ? data.requests : [],
      counts: (data.counts ?? {}) as Partial<Record<RiderDeletionStatus, number>>,
      riders: Array.isArray(data.riders) ? data.riders : [],
    },
  };
});

/**
 * What the public page needs, from the cached public settings (no cookies, no per-visit work):
 *   switchedOn  the setting `rider_account_deletion_days` exists, which is true only once 0084 is applied
 *   days        the owner's stated number of days; 0 means no time is stated anywhere
 * A settings read that failed counts as "not switched on": the page then gives the support email, and the
 * form's own submit still tells the truth, because the action reports a missing function.
 */
export async function getRiderDeletionPublic(): Promise<{ switchedOn: boolean; days: number }> {
  const settings = await getPublicSettings();
  const raw = settings.rider_account_deletion_days;
  if (raw === undefined || raw === null) return { switchedOn: false, days: 0 };
  const n = Math.floor(Number(raw));
  return { switchedOn: true, days: Number.isFinite(n) && n > 0 ? n : 0 };
}
