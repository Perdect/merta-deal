import type { Enums } from "@/types/database";
import type { AttentionContext } from "@/lib/orders/attention";

/* ================================================================================================
 * Who has an order, or who has been asked to take it: read from its `delivery_assignments` rows and
 * nothing else. Pure (no database, no clock of its own), so the Orders queue, the dashboard and the
 * development preview say the same thing. Nothing is guessed: with no rows there is "no rider yet",
 * and when the rows could not be read the answer is "unknown", never "no rider".
 *
 * What the rows mean (0046, 0050, 0051): an order is offered to riders only once it is packed
 * (`ready_for_pickup`); several offers can be open at once; the first accept wins and the other offers
 * are set to `expired`; `accepted` → the rider is coming to the shop, `picked_up` → the rider has the bag.
 * ============================================================================================== */

type OrderStatus = Enums<"order_status">;

/** One assignment row as the order lists read it. Only `status` and `expires_at` are always there. */
export type AssignmentRow = {
  id?: string; status: Enums<"assignment_status">; expires_at: string;
  offered_at?: string | null; responded_at?: string | null; picked_up_at?: string | null;
  arrived_pickup_at?: string | null; arrived_customer_at?: string | null;
  rider?: { user?: { full_name: string | null; phone: string | null } | null } | null;
};

export type RiderState = "to_shop" | "at_shop" | "has_order" | "at_door";

export type RiderFacts =
  /** A rider accepted (or has the bag). `since` is when that state began, when the row says so. */
  | { kind: "held"; name: string | null; phone: string | null; state: RiderState; since: string | null }
  /** Offers are out and have not run out. `expiresAt` is when the last of them does. */
  | { kind: "offered"; open: number; expiresAt: string; timedOut: number; declined: number }
  /** Nobody has it and nobody is being asked. `packed` = it is waiting at the shop for a rider. */
  | { kind: "none"; packed: boolean; timedOut: number; declined: number }
  /** The rows could not be read, or the status says a rider has it and no row shows who. */
  | { kind: "unknown" };

export const RIDER_STATE_WORDS: Record<RiderState, string> = {
  to_shop: "on the way to the shop",
  at_shop: "at the shop",
  has_order: "has the order",
  at_door: "at the customer's door",
};

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : NaN);

/**
 * The rider facts for one open order. `since` limits the count of unanswered offers to the current
 * wait (the time the order was last packed), when the caller knows it; without it every offer the
 * order ever had is counted.
 */
export function riderFacts(status: OrderStatus, rows: AssignmentRow[] | null | undefined, now: number, since?: string | null): RiderFacts {
  if (!Array.isArray(rows)) return { kind: "unknown" };
  const newest = (a: AssignmentRow, b: AssignmentRow) => (ms(b.responded_at) || 0) - (ms(a.responded_at) || 0);
  const held = rows.filter((a) => a.status === "picked_up").sort(newest)[0] ?? rows.filter((a) => a.status === "accepted").sort(newest)[0];
  if (held) {
    const state: RiderState = held.status === "picked_up" ? (held.arrived_customer_at ? "at_door" : "has_order") : held.arrived_pickup_at ? "at_shop" : "to_shop";
    const began = state === "at_door" ? held.arrived_customer_at : state === "has_order" ? held.picked_up_at : state === "at_shop" ? held.arrived_pickup_at : held.responded_at;
    return { kind: "held", name: held.rider?.user?.full_name?.trim() || null, phone: held.rider?.user?.phone?.trim() || null, state, since: began ?? null };
  }
  // The status says a rider has it, yet no row shows one: say so instead of "no rider".
  if (status === "rider_assigned" || status === "out_for_delivery") return { kind: "unknown" };

  const from = ms(since);
  const current = Number.isNaN(from) ? rows : rows.filter((a) => !a.offered_at || ms(a.offered_at) >= from);
  const open = rows.filter((a) => a.status === "offered" && ms(a.expires_at) > now);
  // Timed out: ran out unanswered. An offer withdrawn early (another rider accepted first, the rider went offline) is also stored as `expired` and is not counted.
  const timedOut = current.filter((a) => (a.status === "expired" && (!a.responded_at || ms(a.responded_at) >= ms(a.expires_at))) || (a.status === "offered" && ms(a.expires_at) <= now)).length;
  const declined = current.filter((a) => a.status === "rejected").length;
  if (open.length) return { kind: "offered", open: open.length, expiresAt: new Date(Math.max(...open.map((a) => ms(a.expires_at)))).toISOString(), timedOut, declined };
  return { kind: "none", packed: status === "ready_for_pickup", timedOut, declined };
}

/** "2 offers timed out · 1 declined", or null when every offer so far was answered. */
export function unansweredWords(f: { timedOut: number; declined: number }): string | null {
  const parts = [f.timedOut ? `${f.timedOut} ${f.timedOut === 1 ? "offer" : "offers"} timed out` : null, f.declined ? `${f.declined} declined` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** What the attention rules need to know about the riders, from the same facts the card shows. */
export function riderContext(rider: RiderFacts): Pick<AttentionContext, "rider" | "offerOpen" | "offersUnanswered"> {
  if (rider.kind === "unknown") return { rider: null };
  if (rider.kind === "held") return { rider: { phone: rider.phone }, offerOpen: false, offersUnanswered: 0 };
  return { rider: null, offerOpen: rider.kind === "offered", offersUnanswered: rider.timedOut + rider.declined };
}
