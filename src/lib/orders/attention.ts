import type { Enums } from "@/types/database";

/* ================================================================================================
 * What an open order needs from the shop right now, and the one next step for it.
 *
 * Pure functions (no database, no clock of their own) shared by the Orders list, the order panel, the
 * dashboard and the development preview. When migration 0062 is live each order comes with its row from
 * `admin_order_sla()` (stage, due time, lateness worked out in the database). Until then `sla` is null
 * and the same questions are answered from what already exists: `orders.exception`, a pending UPI
 * payment, acceptance and the promised time. Nothing is estimated in either mode.
 * ============================================================================================== */

export type OrderStatus = Enums<"order_status">;
export type SlaStage = "payment" | "acceptance" | "packing" | "rider" | "delivery";
export type SlaAction = "await_payment" | "confirm_payment" | "accept" | "pack" | "customer_reply" | "find_rider" | "chase_pickup" | "chase_delivery";
export type ReviewReason = "wholesale" | "with_rider" | "packed" | "paid" | "payment_claimed" | "unpaid" | "confirmed" | "not_accepted";

/** One open order as `admin_order_sla()` returns it (0062). Times are ISO strings from the database clock. */
export type OrderSla = {
  id: string; order_number: string; status: OrderStatus; channel: string;
  stage: SlaStage; action: SlaAction; waiting_on: "customer" | "shop" | "rider";
  clock_start: string | null; target_minutes: number; due_at: string | null; stage_late_minutes: number;
  on_hold: boolean; promised_at: string | null; promise_late_minutes: number;
  is_late: boolean; late_since: string | null; late_minutes: number;
  age_minutes: number; is_stale: boolean; paid: boolean; upi_waiting: boolean; upi_claimed_at: string | null;
  has_rider: boolean; review_reason: ReviewReason | string | null; review_at: string | null; delayed_at: string | null;
};

export type SlaSnapshot = {
  now: string; enabled: boolean;
  last_run_at: string | null; last_result: Record<string, unknown> | null; last_error: string | null; last_error_at: string | null;
  targets: { payment_window: number; payment_check: number; accept: number; packing: number; rider_wait: number; delivery: number; review_after: number; stale_after: number; customer_delay: number };
  policy: { cancel_unpaid: boolean; cancel_unaccepted: boolean; cancel_unaccepted_minutes: number; auto_accept_orders: boolean };
  counts: { open: number; late: number; review: number; stale: number; on_hold: number; by_stage: Record<SlaStage, number> };
  orders: OrderSla[];
};

export const STAGE_LABEL: Record<SlaStage, string> = { payment: "Payment", acceptance: "Acceptance", packing: "Packing", rider: "Waiting for a rider", delivery: "Delivery" };

/** What to do about each stage, in the words the alert uses. */
export const ACTION_HINT: Record<SlaAction, string> = {
  await_payment: "The customer has not paid yet. Call them, or cancel the order to free the stock.",
  confirm_payment: "The customer says they paid by UPI. Find the payment in the bank and mark it received.",
  accept: "Accept the order, or mark it as can't fulfil.",
  pack: "Pack it and tap Packed to call a rider.",
  customer_reply: "An item is unavailable and the customer has not answered. Call them, or resolve it for them on the full order page.",
  find_rider: "No rider has accepted it. Assign a rider, or call one.",
  chase_pickup: "The rider accepted but has not collected the bag. Call the rider, or unassign them.",
  chase_delivery: "It is on the road past the target. Call the rider.",
};

export const REVIEW_LABEL: Record<string, string> = {
  wholesale: "A wholesale order is never cancelled automatically. Deliver it or agree a new time with the buyer.",
  with_rider: "It is with a rider, so it is never cancelled automatically. Call the rider, then the customer.",
  packed: "It is packed and no rider has taken it. Assign a rider, or cancel it yourself so the stock goes back.",
  paid: "It is already paid, so it is never cancelled automatically. Complete it, or cancel it yourself so the refund is recorded.",
  payment_claimed: "The customer says they paid by UPI and nobody has checked. Check the bank, then mark it received or not received.",
  unpaid: "It is unpaid and automatic cancellation of unpaid orders is off. Call the customer or cancel it.",
  confirmed: "The customer was told it is confirmed, so it is never cancelled automatically. Pack it, or cancel it yourself.",
  not_accepted: "Nobody has confirmed it. Accept it, or cancel it yourself.",
};

const EXCEPTION: Record<string, { label: string; why: string; tone: ReasonTone; kind: AttentionKind }> = {
  delivery_failed: { kind: "delivery_failed", label: "Delivery failed", tone: "red", why: "The rider could not complete the delivery and the bag is back at the shop. Call the customer, then send a rider again or cancel." },
  no_rider: { kind: "no_rider", label: "No rider found", tone: "red", why: "No free rider: every online rider is busy, or none is online or near the warehouse. Assign one yourself, or open a stuck order and unassign its rider." },
  unattended: { kind: "unattended", label: "Nobody accepted", tone: "red", why: "It has waited past the alert window without anyone accepting it." },
  item_exception: { kind: "item_exception", label: "Item unavailable", tone: "amber", why: "The customer has been asked to approve a change to an item. Open the order to see their answer or resolve it for them." },
};

export type ReasonTone = "red" | "amber" | "blue" | "neutral";
export type AttentionKind = "review" | "delivery_failed" | "no_rider" | "unattended" | "item_exception" | "upi_check" | "unpaid" | "late" | "old" | "new";
export type AttentionReason = { kind: AttentionKind; label: string; why: string; tone: ReasonTone; /** When this began, if a real timestamp says so. */ since: string | null };

/** The one useful next step. `direct` steps call a server action from the row; the others open the order panel. */
export type NextStep =
  | { key: "accept"; label: string; direct: true }
  | { key: "ready"; label: string; direct: true }
  | { key: "confirm_upi" | "assign" | "review" | "open"; label: string; direct: false }
  | { key: "call_rider"; label: string; direct: false; phone: string };

/** The few order columns the rules read. Both the list row and the tracking order satisfy it. */
export type AttentionOrder = {
  id: string; status: OrderStatus; payment_method: Enums<"payment_method">; payment_status: Enums<"payment_status">;
  promised_at: string | null; created_at: string; accepted_at?: string | null; exception?: string | null; exception_at?: string | null;
  delivery_type?: string | null; scheduled_slot_start?: string | null;
};
export type AttentionContext = {
  now: number;
  /** A direct UPI payment is waiting on this order; `claimed` once the customer said they paid. Null = not known (the read failed). */
  upi?: { waiting: boolean; claimed_at: string | null } | null;
  /** The rider holding the order, when one does. */
  rider?: { phone: string | null } | null;
  /** An offer is out to a rider and has not run out. */
  offerOpen?: boolean;
};

export const ACTIVE: OrderStatus[] = ["placed", "confirmed", "preparing", "ready_for_pickup", "rider_assigned", "out_for_delivery"];
const minutesBetween = (a: number, b: string) => Math.floor((a - new Date(b).getTime()) / 60000);

/** "12 min", "2 hr 5 min", "3 d": the same wording the database uses in its alerts. */
export function minutesWords(minutes: number) {
  const m = Math.abs(Math.round(minutes));
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${Math.floor(m / 1440)} d`;
}

export type OrderAttention = {
  /** Why this order needs a person, most serious first. Empty = nothing to do right now. */
  reasons: AttentionReason[];
  next: NextStep | null;
  /** Minutes past the earliest crossed deadline (stage target or promise); null when on time or not known. */
  lateMinutes: number | null; lateSince: string | null;
  /** The stage and its target, when the database worked it out (0062). */
  stage: SlaStage | null; targetMinutes: number | null; dueAt: string | null;
  /** A scheduled order whose slot has not begun: nothing is expected of it yet. */
  onHold: boolean;
  /** Sort key: lower comes first. */
  rank: number;
};

/**
 * Reasons and the next step for one order. `sla` is the database's own working-out when 0062 is live;
 * with `null` the promise time stands in for lateness exactly as the list did before.
 */
export function orderAttention(o: AttentionOrder, sla: OrderSla | null, ctx: AttentionContext): OrderAttention {
  const empty: OrderAttention = { reasons: [], next: null, lateMinutes: null, lateSince: null, stage: null, targetMinutes: null, dueAt: null, onHold: false, rank: 99 };
  if (!ACTIVE.includes(o.status)) return empty;

  const reasons: AttentionReason[] = [];
  const unpaid = o.payment_method !== "cod" && !["paid", "authorized"].includes(o.payment_status);
  const upiWaiting = sla ? sla.upi_waiting : Boolean(ctx.upi?.waiting);
  const upiClaimedAt = sla ? sla.upi_claimed_at : ctx.upi?.claimed_at ?? null;
  const scheduledAhead = Boolean(o.delivery_type === "scheduled" && o.scheduled_slot_start && new Date(o.scheduled_slot_start).getTime() > ctx.now);
  const onHold = sla ? sla.on_hold : scheduledAhead;

  // Lateness: the database's figure when it gave one; otherwise the promised time, as before.
  const promiseLate = o.promised_at && !onHold ? minutesBetween(ctx.now, o.promised_at) : null;
  const lateMinutes = sla ? (sla.is_late ? sla.late_minutes : null) : promiseLate != null && promiseLate > 0 ? promiseLate : null;
  const lateSince = sla ? (sla.is_late ? sla.late_since : null) : lateMinutes != null ? o.promised_at : null;

  if (sla?.review_at) reasons.push({ kind: "review", label: "Needs a decision", tone: "red", since: sla.review_at, why: REVIEW_LABEL[sla.review_reason ?? ""] ?? "It has been late for too long and is not safe to cancel automatically. Decide what happens to it." });
  const ex = o.exception ? EXCEPTION[o.exception] ?? { kind: "item_exception" as const, label: o.exception.replace(/_/g, " "), tone: "amber" as const, why: "Open the order to see what happened." } : null;
  if (ex) reasons.push({ kind: ex.kind, label: ex.label, tone: ex.tone, why: ex.why, since: o.exception_at ?? null });
  if (upiWaiting && upiClaimedAt) reasons.push({ kind: "upi_check", label: "UPI to confirm", tone: "amber", since: upiClaimedAt, why: ACTION_HINT.confirm_payment });
  if (lateMinutes != null) {
    // Past the stage's own target, or only past the time promised to the customer.
    const stageLate = Boolean(sla?.due_at && new Date(sla.due_at).getTime() < ctx.now && !sla.on_hold);
    reasons.push({ kind: "late", label: `${minutesWords(lateMinutes)} late`, tone: "red", since: lateSince,
      why: sla ? `${stageLate ? `Late in ${STAGE_LABEL[sla.stage].toLowerCase()} (target ${sla.target_minutes} min)` : "Past the promised time"}. ${ACTION_HINT[sla.action]}` : "Past the time promised to the customer." });
  }
  if (sla?.is_stale) reasons.push({ kind: "old", label: `Open ${minutesWords(sla.age_minutes)}`, tone: "amber", since: null, why: "It has been open far longer than an order should be. Finish it or cancel it so it does not sit here." });
  if (unpaid && o.status === "placed" && !(upiWaiting && upiClaimedAt)) reasons.push({ kind: "unpaid", label: "Waiting for payment", tone: "neutral", since: o.created_at, why: upiWaiting ? "The customer has not said they paid yet. It is confirmed when you mark the UPI payment received." : "The online payment has not arrived. It is confirmed automatically once it does." });

  // New work: nothing is wrong, it simply has to be accepted or packed.
  const toPack = ["confirmed", "preparing"].includes(o.status) && o.exception !== "item_exception";
  const toAccept = o.status === "placed" && !unpaid;
  if ((toPack || toAccept) && !onHold && !reasons.some((r) => r.kind === "late" || r.kind === "review" || r.kind === "unattended")) {
    reasons.push({ kind: "new", label: toAccept ? "To accept" : "To pack", tone: "blue", since: o.created_at, why: toAccept ? "Accept it to confirm it to the customer." : "Pack it and tap Packed; a rider is requested automatically." });
  }

  let next: NextStep | null = null;
  if (upiWaiting) next = { key: "confirm_upi", label: "Confirm UPI", direct: false };
  else if (toAccept) next = { key: "accept", label: "Accept", direct: true };
  else if (toPack) next = { key: "ready", label: "Packed · call rider", direct: true };
  else if (o.status === "ready_for_pickup" && !ctx.offerOpen) next = { key: "assign", label: "Assign rider", direct: false };
  else if (["rider_assigned", "out_for_delivery"].includes(o.status) && lateMinutes != null && ctx.rider?.phone) next = { key: "call_rider", label: "Call rider", direct: false, phone: ctx.rider.phone };
  // A flagged order needs a decision, not a one-tap step from the list: the panel shows the facts and every action.
  if (sla?.review_at && next?.key !== "confirm_upi") next = { key: "review", label: "Review", direct: false };
  if (!next && reasons.length) next = { key: "open", label: "Open", direct: false };

  const order: AttentionKind[] = ["review", "delivery_failed", "unattended", "no_rider", "upi_check", "late", "item_exception", "old", "new", "unpaid"];
  const rank = reasons.length ? Math.min(...reasons.map((r) => order.indexOf(r.kind))) : 99;
  return { reasons, next, lateMinutes, lateSince, stage: sla?.stage ?? null, targetMinutes: sla && sla.target_minutes > 0 ? sla.target_minutes : null, dueAt: sla?.due_at ?? null, onHold, rank };
}

/** Does this order belong in the "Needs attention" queue? Waiting on a customer's payment inside its window does not. */
export function needsAttention(a: OrderAttention) {
  return a.reasons.some((r) => r.kind !== "unpaid");
}

export type AttentionGroup = "decide" | "delivery" | "payment" | "late" | "new";
export const GROUP_LABEL: Record<AttentionGroup, string> = { decide: "Needs a decision", delivery: "Delivery problems", payment: "Payments to check", late: "Running late", new: "New · to pack" };
/** The single heading an order sits under: its most serious reason. */
export function attentionGroup(a: OrderAttention): AttentionGroup | null {
  const kinds = new Set(a.reasons.map((r) => r.kind));
  if (kinds.has("review")) return "decide";
  if (kinds.has("delivery_failed") || kinds.has("no_rider") || kinds.has("item_exception")) return "delivery";
  if (kinds.has("upi_check")) return "payment";
  if (kinds.has("late") || kinds.has("old") || kinds.has("unattended")) return "late";
  if (kinds.has("new")) return "new";
  return null;
}
