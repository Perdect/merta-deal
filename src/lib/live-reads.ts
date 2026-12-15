"use client";
/**
 * Reads the staff apps repeat on a timer, made from the browser straight to Supabase (28 Nov 2026). Each was a
 * server action that only passed one RPC through: every poll from an open rider or admin screen woke a Vercel
 * function (and the proxy's session check), which is what used up the Hobby plan's CPU allowance and paused the
 * site on 27 Nov. Same RPCs, same RLS and role checks inside them; the browser client sends the staff session
 * (`src/lib/supabase/client.ts` picks the realm from the page). Only reads belong here: anything that changes
 * an order, payment or assignment stays a server action.
 */
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/utils";
import type { RiderAssignment, RiderStats } from "@/types/app";
import type { AlertFeed, AlertRequest, RequestAlertFeed } from "@/lib/alerts/types";
import type { Enums } from "@/types/database";

type Read<T> = { ok: true; data: T } | { ok: false; error: string };
type AssignmentStatus = Enums<"assignment_status">;

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<Read<T>> {
  try {
    const { data, error } = await (createClient().rpc as unknown as (f: string, a?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(fn, args);
    if (error) return { ok: false, error: friendlyError(error) };
    return { ok: true, data: data as T };
  } catch (e) { return { ok: false, error: friendlyError(e) }; }
}

/** The signed-in rider's assignments with these statuses (`rider_assignments` also expires stale offers). */
export async function readRiderAssignments(statuses: AssignmentStatus[]): Promise<Read<RiderAssignment[]>> {
  const r = await rpc<RiderAssignment[] | null>("rider_assignments", { p_status: statuses });
  return r.ok ? { ok: true, data: r.data ?? [] } : r;
}

/** What the rider home shows: today's numbers, open requests and the deliveries on hand. */
export async function readRiderHome(): Promise<Read<{ stats: RiderStats | null; offers: RiderAssignment[]; active: RiderAssignment[] }>> {
  const [stats, offers, active] = await Promise.all([
    rpc<RiderStats | null>("rider_dashboard_stats"),
    readRiderAssignments(["offered"]),
    readRiderAssignments(["accepted", "picked_up"]),
  ]);
  if (!offers.ok) return offers;
  if (!active.ok) return active;
  return { ok: true, data: { stats: stats.ok ? stats.data ?? null : null, offers: offers.data, active: active.data } };
}

/** The admin new-order alert feed (`admin_order_alerts` checks the admin role itself). */
export async function readOrderAlerts(): Promise<Read<AlertFeed>> {
  return rpc<AlertFeed>("admin_order_alerts");
}

/** The rider's numbers for today (`rider_dashboard_stats`); null when the account is not a rider. */
export async function readRiderStats(): Promise<Read<RiderStats | null>> {
  const r = await rpc<RiderStats | null>("rider_dashboard_stats");
  return r.ok ? { ok: true, data: r.data ?? null } : r;
}

/** How far back an unacknowledged request is still shown when the admin opens; the setting the order alerts use. */
let recoverMinutes: number | null = null;
type Rows = PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null; count?: number | null }>;
/** `service_requests` is not in the generated types (0039). */
type Loose = { from: (t: string) => { select: (c: string, o?: { count: "exact" }) => { order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => Rows }; in: (c: string, v: string[]) => { eq: (c: string, v: string) => { order: (c: string, o: { ascending: boolean }) => Rows } } } } };

/**
 * Service requests to ring for: this admin's own unread `service_request` notifications whose request is
 * still "new", newest first. Plain reads under RLS (own notifications; requests are admin-only). Being
 * acknowledged is the notification being read, so it survives a refresh and reaches the admin's other devices.
 */
export async function readRequestAlerts(userId: string): Promise<Read<RequestAlertFeed>> {
  try {
    const supabase = createClient();
    const loose = supabase as unknown as Loose;
    if (recoverMinutes === null) {
      const { data, error } = await supabase.from("settings").select("value").eq("key", "order_alert_recover_minutes").maybeSingle();
      if (error) return { ok: false, error: friendlyError(error) };
      recoverMinutes = Number(data?.value) > 0 ? Number(data?.value) : 180;
    }
    const since = new Date(Date.now() - recoverMinutes * 60_000).toISOString();
    const [notes, latest] = await Promise.all([
      supabase.from("notifications").select("id, data").eq("user_id", userId).eq("type", "service_request").eq("is_read", false).gte("created_at", since).order("created_at", { ascending: true }).limit(50),
      loose.from("service_requests").select("updated_at", { count: "exact" }).order("updated_at", { ascending: false }).limit(1),
    ]);
    const failed = notes.error ?? latest.error;
    if (failed) return { ok: false, error: friendlyError(failed) };
    const version = `${latest.count ?? 0}:${String(latest.data?.[0]?.updated_at ?? "")}`;
    const noteOf = new Map((notes.data ?? []).map((n) => [String((n.data as { request_id?: string } | null)?.request_id ?? ""), n.id]));
    noteOf.delete("");
    if (!noteOf.size) return { ok: true, data: { requests: [], version } };
    const { data, error } = await loose.from("service_requests").select("id, request_number, kind, customer_name, urgency, created_at").in("id", [...noteOf.keys()]).eq("status", "new").order("created_at", { ascending: false });
    if (error) return { ok: false, error: friendlyError(error) };
    return { ok: true, data: { version, requests: (data ?? []).map((r) => ({ ...(r as Omit<AlertRequest, "notification_id">), notification_id: noteOf.get(String(r.id))! })) } };
  } catch (e) { return { ok: false, error: friendlyError(e) }; }
}
