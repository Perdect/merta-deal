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
  no_rider: { kind: "no_rider", label: "No rider found", tone: "red", why: "No free rider could be offered it: every online rider is busy, or none is online or near the warehouse. Assign one yourself, or open a stuck order and unassign its rider." },
  unattended: { kind: "unattended", label: "Nobody accepted", tone: "red", why: "It has waited past the alert window without anyone accepting it." },
  item_exception: { kind: "item_exception", label: "Item unavailable", tone: "amber", why: "The customer has been asked to approve a change to an item. Open the order to see their answer or resolve it for them." },
  // 0079: set by the sweep while the rider holding the order sends no app check-in or GPS; it clears itself when the rider is heard from again.
  rider_unreachable: { kind: "rider_unreachable", label: "No contact from rider", tone: "red", why: "The rider holding this order has sent no app check-in or GPS fix for longer than the limit. Call the rider. If they do not answer, call the customer, then open the order to decide what happens to it." },
};

/**
 * "No contact from the rider for 14 min", from real timestamps only: the rider's own last contact when the
 * caller holds it, else the time the order was flagged (said as such), else no figure at all.
 */
export function riderQuietWords(now: number, lastContactAt?: string | null, flaggedAt?: string | null): string {
  if (lastContactAt) return `No contact from the rider for ${minutesWords(Math.max(0, minutesBetween(now, lastContactAt)))}`;
  if (flaggedAt) return `No contact from the rider · flagged ${minutesWords(Math.max(0, minutesBetween(now, flaggedAt)))} ago`;
  return "No contact from the rider";
}

export type ReasonTone = "red" | "amber" | "blue" | "neutral";
export type AttentionKind = "review" | "delivery_failed" | "rider_unreachable" | "no_rider" | "rider_wait" | "unattended" | "item_exception" | "upi_check" | "unpaid" | "late" | "old" | "new";
export type AttentionReason = { kind: AttentionKind; label: string; why: string; tone: ReasonTone; /** When this began, if a real timestamp says so. */ since: string | null; /** The situation in one line, where the rule worked one out from the row's own timestamps. */ headline?: string };

/** The one useful next step. `direct` steps call a server action from the row; the others open the order panel. */
export type NextStep =
  | { key: "accept"; label: string; direct: true }
  | { key: "ready"; label: string; direct: true }
  /** `confirm_upi` opens the UPI check, `assign` the rider picker, `review` and `open` the order panel. */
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
  /** The rider holding the order (accepted or picked up), when one does. `lastContactAt` = their last app check-in or GPS fix, when the caller read it. */
  rider?: { phone: string | null; lastContactAt?: string | null } | null;
  /** An offer is out to a rider and has not run out. Leave undefined when the offers could not be read. */
  offerOpen?: boolean;
  /** Offers for the current wait that ran out unanswered or were declined. Undefined = not known. */
  offersUnanswered?: number;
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
  /** Packed and waiting at the shop: no rider has accepted it. */
  waitingForRider: boolean;
  /** Sort key: lower comes first. */
  rank: number;
  /** The clock this was worked out against (the database's when 0062 answered, else the server's), in ms. Screens tick forward from it. */
  asOf: number;
};

/**
 * Reasons and the next step for one order. `sla` is the database's own working-out when 0062 is live;
 * with `null` the promise time stands in for lateness exactly as the list did before.
 */
export function orderAttention(o: AttentionOrder, sla: OrderSla | null, ctx: AttentionContext): OrderAttention {
  const empty: OrderAttention = { reasons: [], next: null, lateMinutes: null, lateSince: null, stage: null, targetMinutes: null, dueAt: null, onHold: false, waitingForRider: false, rank: 99, asOf: ctx.now };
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
  if (ex?.kind === "rider_unreachable") {
    const quiet = riderQuietWords(ctx.now, ctx.rider?.lastContactAt, o.exception_at);
    reasons.push({ kind: ex.kind, label: ex.label, tone: ex.tone, headline: quiet, why: `${quiet}. ${ex.why}`, since: ctx.rider?.lastContactAt ?? o.exception_at ?? null });
  } else if (ex) reasons.push({ kind: ex.kind, label: ex.label, tone: ex.tone, why: ex.why, since: o.exception_at ?? null });
  if (upiWaiting && upiClaimedAt) reasons.push({ kind: "upi_check", label: "UPI to confirm", tone: "amber", since: upiClaimedAt, why: ACTION_HINT.confirm_payment });
  // Packed and nobody has accepted it. With no offer out either, nobody is working on it at all.
  const waitingForRider = o.status === "ready_for_pickup" && !ctx.rider;
  const offerOut = ctx.offerOpen === true;
  if (lateMinutes != null) {
    // Past the stage's own target, or only past the time promised to the customer.
    const stageLate = Boolean(sla?.due_at && new Date(sla.due_at).getTime() < ctx.now && !sla.on_hold);
    // Red only when it is late and stuck (packed, nobody asked); late but moving is amber.
    reasons.push({ kind: "late", label: `${minutesWords(lateMinutes)} late`, tone: waitingForRider && !offerOut ? "red" : "amber", since: lateSince,
      why: sla ? `${stageLate ? `Late in ${STAGE_LABEL[sla.stage].toLowerCase()} (target ${sla.target_minutes} min)` : "Past the promised time"}. ${ACTION_HINT[sla.action]}` : "Past the time promised to the customer." });
  }
  // Waiting for a rider with nothing else said about it: no offer is out, or earlier offers went unanswered.
  // (A first offer still inside its window needs nobody; a late wait is the "late" reason above; `no_rider` is its own.)
  if (waitingForRider && !o.exception && lateMinutes == null && !onHold && ctx.offerOpen !== undefined && (!offerOut || (ctx.offersUnanswered ?? 0) > 0)) {
    reasons.push({ kind: "rider_wait", label: "Waiting for a rider", tone: "amber", since: null,
      why: offerOut ? "Earlier offers were not taken and a new one is out. If it runs out too, assign a rider yourself or call one." : "It is packed and no offer is out to any rider right now. Assign a rider, or call one." });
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
  if (upiWaiting) next = { key: "confirm_upi", label: "Check payment", direct: false };
  else if (toAccept) next = { key: "accept", label: "Accept", direct: true };
  else if (toPack) next = { key: "ready", label: "Packed · call rider", direct: true };
  else if (o.status === "ready_for_pickup" && !ctx.offerOpen) next = { key: "assign", label: "Assign rider", direct: false };
  // With a rider and running late, or the rider has gone quiet: the one step is to call them (without a saved number it falls through to opening the order).
  else if (["rider_assigned", "out_for_delivery"].includes(o.status) && (lateMinutes != null || o.exception === "rider_unreachable") && ctx.rider?.phone) next = { key: "call_rider", label: "Call rider", direct: false, phone: ctx.rider.phone };
  // A flagged order needs a decision, not a one-tap step from the list: the panel shows the facts and every action.
  if (sla?.review_at && next?.key !== "confirm_upi") next = { key: "review", label: "Review", direct: false };
  // An exception with no one-tap step (an item the customer must approve, a failed delivery already re-offered) is looked at in the panel.
  if (!next && ex) next = { key: "review", label: "Review", direct: false };
  if (!next && reasons.length) next = { key: "open", label: "Open order", direct: false };

  const rank = reasons.length ? Math.min(...reasons.map((r) => KIND_ORDER.indexOf(r.kind))) : 99;
  return { reasons, next, lateMinutes, lateSince, stage: sla?.stage ?? null, targetMinutes: sla && sla.target_minutes > 0 ? sla.target_minutes : null, dueAt: sla?.due_at ?? null, onHold, waitingForRider, rank, asOf: ctx.now };
}

/** Reasons from the most serious to the least, in step with `attentionGroup`: the first one an order has names its problem and its group. */
export const KIND_ORDER: AttentionKind[] = ["review", "delivery_failed", "rider_unreachable", "item_exception", "no_rider", "rider_wait", "upi_check", "unattended", "late", "old", "new", "unpaid"];

/** Does this order belong in the "Needs attention" queue? Waiting on a customer's payment inside its window does not. */
export function needsAttention(a: OrderAttention) {
  return a.reasons.some((r) => r.kind !== "unpaid");
}

export type AttentionGroup = "decide" | "delivery" | "rider" | "payment" | "late" | "new";
/** The order the groups are shown in: the most serious problem first. */
export const GROUP_ORDER: AttentionGroup[] = ["decide", "delivery", "rider", "payment", "late", "new"];
export const GROUP_LABEL: Record<AttentionGroup, string> = { decide: "Needs a decision", delivery: "Delivery problems", rider: "Waiting for a rider", payment: "Payments to check", late: "Running late", new: "New · to pack" };
/** One line per group, said once under its heading instead of on every order. */
export const GROUP_NOTE: Record<AttentionGroup, string> = {
  decide: "Late for too long. None of these is cancelled automatically: decide what happens to each.",
  delivery: "A delivery or an item went wrong, or a rider has gone quiet.",
  rider: "Packed, and no rider has accepted yet.",
  payment: "The customer says they paid by UPI. Check the bank before it is packed.",
  late: "Past a target, and still moving.",
  new: "Nothing is wrong. Accept or pack them.",
};
/** The single heading an order sits under: its most serious problem. */
export function attentionGroup(a: OrderAttention): AttentionGroup | null {
  const kinds = new Set(a.reasons.map((r) => r.kind));
  if (kinds.has("review")) return "decide";
  if (kinds.has("delivery_failed") || kinds.has("rider_unreachable") || kinds.has("item_exception")) return "delivery";
  if (kinds.has("no_rider") || kinds.has("rider_wait") || (a.waitingForRider && kinds.has("late"))) return "rider";
  if (kinds.has("upi_check")) return "payment";
  if (kinds.has("late") || kinds.has("old") || kinds.has("unattended")) return "late";
  if (kinds.has("new")) return "new";
  return null;
}

/**
 * The queue's order: by group (most serious first), then the most late first, then the more serious
 * reason, then the oldest order. Returns a new array.
 */
export function sortByUrgency<T extends { attention: OrderAttention; group: AttentionGroup | null; order: { created_at: string } }>(rows: T[]): T[] {
  const g = (r: T) => (r.group ? GROUP_ORDER.indexOf(r.group) : GROUP_ORDER.length);
  return [...rows].sort((a, b) =>
    g(a) - g(b)
    || (b.attention.lateMinutes ?? -1) - (a.attention.lateMinutes ?? -1)
    || a.attention.rank - b.attention.rank
    || new Date(a.order.created_at).getTime() - new Date(b.order.created_at).getTime());
}
