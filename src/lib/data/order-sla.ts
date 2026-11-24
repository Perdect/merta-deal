import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { adminRpc, applyOrderFilters, ORDER_LIST_SELECT, type OrderFilters, type OrderListRow } from "./admin";
import { getUpiWaiting } from "./admin-dashboard";
import type { OrderTracking } from "@/types/app";
import { orderAttention, needsAttention, attentionGroup, type AttentionContext, type OrderAttention, type OrderSla, type SlaSnapshot, type AttentionGroup } from "@/lib/orders/attention";

/* ================================================================================================
 * Order timing reads (0062). The functions and columns exist only once that migration is applied, so
 * every read here answers in one of three ways and the screens say which:
 *   on            the database worked the stages and lateness out;
 *   not_migrated  the function is not there yet: screens fall back to what exists (promised time,
 *                 exceptions, pending UPI) and say order timing is not switched on;
 *   error         the read failed: screens say so instead of showing zero.
 * ============================================================================================== */

export type SlaRead = { state: "on"; snapshot: SlaSnapshot; byId: Map<string, OrderSla> } | { state: "not_migrated" } | { state: "error"; message: string };

/** PostgREST's answer for a function that is not in the schema (PGRST202), or Postgres' own for a missing one. */
const missingFunction = (message: string) => /could not find the function|PGRST202|function .* does not exist|schema cache/i.test(message);

/** Every open order's stage, due time and lateness, plus targets, policy, counts and the last sweep. One fetch per request. */
export const getSlaSnapshot = cache(async (): Promise<SlaRead> => {
  try {
    const { data, error } = await adminRpc<SlaSnapshot>("admin_order_sla");
    if (error) return missingFunction(error.message) ? { state: "not_migrated" } : { state: "error", message: error.message };
    if (!data || !Array.isArray(data.orders)) return { state: "error", message: "empty answer" };
    return { state: "on", snapshot: data, byId: new Map(data.orders.map((o) => [o.id, o])) };
  } catch (e) {
    return { state: "error", message: e instanceof Error ? e.message : "read failed" };
  }
});

export type QueueRow = { order: OrderListRow; sla: OrderSla | null; attention: OrderAttention; group: AttentionGroup | null };

function contextFor(o: OrderListRow, now: number, upi: Map<string, { claimed_at: string | null }> | null): AttentionContext {
  const offers = o.delivery_assignments ?? [];
  const held = offers.find((a) => a.status === "accepted" || a.status === "picked_up");
  return {
    now,
    upi: upi ? (upi.has(o.id) ? { waiting: true, claimed_at: upi.get(o.id)!.claimed_at } : { waiting: false, claimed_at: null }) : null,
    rider: held ? { phone: held.rider?.user?.phone ?? null } : null,
    offerOpen: offers.some((a) => a.status === "offered" && new Date(a.expires_at).getTime() > now),
  };
}

/** Adds the reasons and the next step to a page of list rows (any tab). */
export async function withAttention(rows: OrderListRow[]): Promise<{ rows: QueueRow[]; sla: SlaRead }> {
  const [sla, upi] = await Promise.all([getSlaSnapshot(), getUpiWaiting()]);
  const now = sla.state === "on" ? new Date(sla.snapshot.now).getTime() : Date.now();
  const upiMap = upi.orders ? new Map(upi.orders.map((x) => [x.order_id, { claimed_at: x.claimed_at }])) : null;
  return {
    sla,
    rows: rows.map((order) => {
      const s = sla.state === "on" ? sla.byId.get(order.id) ?? null : null;
      const attention = orderAttention(order, s, contextFor(order, now, upiMap));
      return { order, sla: s, attention, group: attentionGroup(attention) };
    }),
  };
}

export type OrderQueue = {
  ok: boolean;
  /** Orders that need a person now, most serious first. */
  rows: QueueRow[];
  /** Open orders read (after the search and filters); the queue is a subset of these. */
  open: number;
  /** More open orders exist than one read holds; the queue may be missing some. */
  truncated: boolean;
  sla: SlaRead;
};

const QUEUE_LIMIT = 300;

/**
 * The "Needs attention" queue: every open order (honouring the search and filters) that has something
 * wrong or something to do, with why and the next step. Oldest problems first within the same kind.
 */
export async function getOrderQueue(filters: OrderFilters): Promise<OrderQueue> {
  const supabase = await createClient();
  const base = supabase.from("orders").select(ORDER_LIST_SELECT).order("created_at", { ascending: true }).limit(QUEUE_LIMIT);
  const { data, error } = await applyOrderFilters(base, { ...filters, status: "active" });
  if (error) console.error("getOrderQueue", error.message);
  const list = (data ?? []) as unknown as OrderListRow[];
  const { rows, sla } = await withAttention(list);
  const queue = rows.filter((r) => needsAttention(r.attention)).sort((a, b) =>
    a.attention.rank - b.attention.rank
    || (b.attention.lateMinutes ?? -1) - (a.attention.lateMinutes ?? -1)
    || new Date(a.order.created_at).getTime() - new Date(b.order.created_at).getTime());
  return { ok: !error, rows: queue, open: list.length, truncated: list.length >= QUEUE_LIMIT, sla };
}

export type SlaEvent = { id: number; order_id: string; order_number: string; event_key: string; rule: string; stage: string | null; decision: string; facts: Record<string, unknown>; actor: string; created_at: string };

/** The automated decisions recorded for one order (0062), oldest first. Empty before the migration or when none exist. */
export const getOrderSlaEvents = cache(async (orderId: string): Promise<SlaEvent[]> => {
  const supabase = await createClient();
  const loose = supabase as unknown as { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => PromiseLike<{ data: SlaEvent[] | null; error: { message: string } | null }> } } } } };
  try {
    const { data, error } = await loose.from("order_sla_events").select("id, order_id, order_number, event_key, rule, stage, decision, facts, actor, created_at").eq("order_id", orderId).order("created_at", { ascending: true }).limit(100);
    return error ? [] : data ?? [];
  } catch { return []; }
});

/** Ids for the tabs that only the database can answer (0062). Null = not available: the caller falls back or hides the tab. */
export async function slaIds(kind: "delayed" | "old" | "review"): Promise<string[] | null> {
  const sla = await getSlaSnapshot();
  if (sla.state !== "on") return null;
  return sla.snapshot.orders.filter((o) => (kind === "delayed" ? o.is_late : kind === "old" ? o.is_stale : Boolean(o.review_at))).map((o) => o.id);
}

/** What the order panel knows about timing and what is waiting on the order. */
export type OrderTiming = {
  attention: OrderAttention; sla: OrderSla | null; now: number;
  /** Automated timing decisions recorded for this order (0062); empty before that migration. */ events: SlaEvent[];
  /** A direct UPI payment waiting on this order, from the same read Admin → Payments uses. */ upi: { amount: number; claimed_at: string | null; reference: string | null; checked_at: string | null } | null;
  /** How the timing read itself went, so the page can say when it is not switched on. */ state: SlaRead["state"];
};

/** Timing for one order's panel or page: the database's stage row when there is one, the UPI wait, the recorded decisions. */
export async function getOrderTiming(t: OrderTracking): Promise<OrderTiming> {
  const o = t.order;
  const [sla, upi, events] = await Promise.all([getSlaSnapshot(), getUpiWaiting(), getOrderSlaEvents(o.id)]);
  const now = sla.state === "on" ? new Date(sla.snapshot.now).getTime() : Date.now();
  const row = sla.state === "on" ? sla.byId.get(o.id) ?? null : null;
  const pending = upi.orders?.find((x) => x.order_id === o.id) ?? null;
  const a = t.assignment;
  const attention = orderAttention(o, row, {
    now,
    upi: upi.orders ? { waiting: Boolean(pending), claimed_at: pending?.claimed_at ?? null } : null,
    rider: a && (a.status === "accepted" || a.status === "picked_up") ? { phone: a.rider.phone } : null,
    offerOpen: Boolean(a && a.status === "offered" && new Date(a.expires_at).getTime() > now),
  });
  return { attention, sla: row, now, events, state: sla.state,
    upi: pending ? { amount: Number(pending.amount), claimed_at: pending.claimed_at, reference: pending.reference ?? null, checked_at: pending.checked_at ?? null } : null };
}
