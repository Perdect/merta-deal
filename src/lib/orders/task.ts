import type { AttentionGroup, AttentionKind, NextStep, OrderAttention, OrderSla, OrderStatus, ReasonTone } from "@/lib/orders/attention";
import { ACTION_HINT, KIND_ORDER, minutesWords, STAGE_LABEL } from "@/lib/orders/attention";
import type { RiderFacts } from "@/lib/orders/rider";

/* ================================================================================================
 * One open order as a task: the facts that identify it (number, stage, how late, customer, money,
 * rider), one short sentence of guidance where it adds something, and the one next step. Pure (no
 * database, no clock of its own), so the dashboard's "Do this now", the Orders screen's "Needs
 * attention" view and the development previews draw the same thing from the same data.
 * Every word comes from the order's real state (`orderAttention`, the assignment rows, and the 0062
 * timing row when it exists).
 * ============================================================================================== */

export type TaskTone = "red" | "amber" | "neutral";

export type OrderTask = {
  id: string;
  orderNumber: string;
  /** Red = needs a decision or is stuck; amber = late but moving, or something to check; neutral = new work. */
  tone: TaskTone;
  /** The situation in one sentence ("Packing 2 d late"). Read out to screen readers; drawn only when `status` is not given. */
  headline: string;
  /** Why, and what to do, at full length (the same words the order panel uses). */
  why: string | null;
  /** Who and where: customer name and their area, when the address has one. */
  customer: string | null;
  area: string | null;
  /** "placed 2 d ago" and similar, from a real timestamp, as text. */
  when: string | null;
  total: number | null;
  /** How it is paid, in a word: Cash / UPI / Online. */
  payment: string | null;
  step: NextStep | null;

  /* ---- The card's own hierarchy. Optional so a task built by hand (a fixture) still draws. ---- */
  /** The order's stage, as its status. */
  status?: OrderStatus;
  /** The heading it sits under on the Orders screen. */
  group?: AttentionGroup | null;
  /** How late it is. `since` is the deadline it crossed; the figure ticks forward from it. Null = on time or not known. */
  late?: { minutes: number; since: string | null } | null;
  /** When it was placed (ISO), shown in place of the lateness for an order that is on time. */
  placedAt?: string | null;
  /** The problem in two or three words ("No rider found"); null when the stage and lateness already say it. */
  problem?: { kind: AttentionKind; label: string } | null;
  /** The payment state, only when it matters: a UPI payment to check, not paid yet, already paid. */
  paymentNote?: { text: string; tone: "amber" | "green" } | null;
  /** Who has it, or who has been asked. Undefined = not part of this task. */
  rider?: RiderFacts;
  /** One short sentence: why it needs a person and what to do. Null when the card already says it. */
  guidance?: string | null;
  /** The clock the task was worked out against, in ms (see `OrderAttention.asOf`). */
  asOf?: number;
};

/** The address fields a task reads. Older orders may miss any of them. */
export type TaskAddress = { full_name?: string | null; area?: string | null; landmark?: string | null; pincode?: string | null } | null;

const TONE_RANK: Record<ReasonTone, number> = { red: 0, amber: 1, blue: 2, neutral: 3 };
const ranked = (a: OrderAttention) => [...a.reasons].sort((x, y) => KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind));

/** The sentence for an order's most serious reason. */
export function taskHeadline(a: OrderAttention, sla: OrderSla | null): string {
  const top = ranked(a)[0];
  if (!top) return "Open the order";
  const stage = a.stage ? STAGE_LABEL[a.stage] : null;
  const late = a.lateMinutes != null ? `${minutesWords(a.lateMinutes)} late` : null;
  const stageLate = Boolean(sla?.due_at && sla.is_late && sla.stage_late_minutes > 0);
  switch (top.kind) {
    case "review":
      return `Needs a decision${late ? ` · ${stage && stageLate ? `${stage.toLowerCase()} ` : ""}${late}` : sla?.is_stale ? ` · open ${minutesWords(sla.age_minutes)}` : ""}`;
    case "delivery_failed": return "Delivery failed · the bag is back at the shop";
    case "rider_unreachable": return top.headline ?? "No contact from the rider";
    case "unattended": return "Nobody has accepted this order";
    case "no_rider": return "Packed, but no rider was found";
    case "rider_wait": return "Packed · waiting for a rider";
    case "upi_check": return "Customer says they paid by UPI · check the bank";
    case "late": return stage && stageLate ? `${stage} ${late}` : `Past the promised time · ${late}`;
    case "item_exception": return "Item unavailable · waiting for the customer";
    case "old": return `Still open after ${minutesWords(sla?.age_minutes ?? 0)}`;
    case "new": return top.label === "To accept" ? "New order · accept it" : "Ready to pack";
    case "unpaid": return "Waiting for the customer's payment";
  }
}

/** What to do about a flagged order, per reason the database gave (0062), in one short sentence. */
const REVIEW_SHORT: Record<string, string> = {
  wholesale: "Wholesale order: deliver it, or agree a new time with the buyer.",
  with_rider: "Call the rider first, then the customer.",
  packed: "Packed and no rider took it. Assign one, or cancel it so the stock goes back.",
  paid: "Already paid. Deliver it, or cancel it yourself so the refund is recorded.",
  payment_claimed: "The customer says they paid by UPI and nobody has checked the bank.",
  unpaid: "Not paid, and unpaid orders are not being cancelled automatically. Call the customer, or cancel it.",
  confirmed: "Confirmed to the customer but never packed. Pack it now, or cancel it yourself.",
  not_accepted: "Nobody accepted it. Accept it, or cancel it yourself.",
};

/** For an order waiting at the shop: what the offers so far say, and what to do. */
function riderGuidance(rider: RiderFacts | undefined, exception: boolean): string | null {
  if (!rider || rider.kind === "held" || rider.kind === "unknown") return exception ? "No free rider could be offered it. Assign one yourself." : null;
  const unanswered = rider.timedOut + rider.declined > 0;
  if (rider.kind === "offered") return unanswered ? "Nobody took the earlier offers. If this one runs out too, assign a rider yourself." : "An offer is out. If it runs out, assign a rider yourself.";
  if (exception) return "No free rider could be offered it. Assign one yourself, or free a rider who is stuck on another order.";
  return unanswered ? "Nobody took the offers. Assign a rider yourself, or call one." : "No offer is out to any rider right now.";
}

/**
 * The one sentence on the card. Short and about this order; null where the stage, the lateness, the
 * rider line and the button already say everything (a new order, an order that is simply late in packing).
 */
export function taskGuidance(a: OrderAttention, sla: OrderSla | null, rider?: RiderFacts): string | null {
  const top = ranked(a)[0];
  if (!top) return null;
  switch (top.kind) {
    case "review": return REVIEW_SHORT[sla?.review_reason ?? ""] ?? "Late for too long. Finish it, or cancel it yourself.";
    case "delivery_failed": return "The rider could not hand it over and the bag is back at the shop. Call the customer, then send a rider again or cancel.";
    case "rider_unreachable": return `${rider?.kind === "held" && (rider.state === "to_shop" || rider.state === "at_shop") ? "The rider accepted it and their app and GPS have gone quiet before collecting." : "The rider has it and their app and GPS have gone quiet."} ${rider?.kind === "held" && !rider.phone ? "No phone number is saved for them: open the order." : "Call them; if they do not answer, call the customer and open the order."}`;
    case "unattended": return "Nobody accepted it inside the alert window.";
    case "no_rider": return riderGuidance(rider, true);
    case "rider_wait": return riderGuidance(rider, false);
    case "upi_check": return "Find the payment in the bank first, then mark it received or not received.";
    case "late":
      if (a.waitingForRider) return riderGuidance(rider, false);
      // A late order with a rider normally gets "Call rider"; it falls back to opening the order when no number is saved (the rider line says so).
      if (a.next?.key === "open" && rider?.kind === "held") return rider.phone ? null : rider.state === "to_shop" || rider.state === "at_shop" ? "Accepted, not collected yet. Open the order to unassign the rider and offer it again." : null;
      if (a.next?.key === "open") return sla ? ACTION_HINT[sla.action] : null;
      return null;
    case "item_exception": return "The customer was asked to approve a change to an item. See their answer, or decide for them.";
    case "old": return "Open far longer than an order should be. Finish it or cancel it.";
    case "new": case "unpaid": return null;
  }
}

/** Two or three words for the problem, when the stage chip and the lateness do not already say it. */
function taskProblem(a: OrderAttention): OrderTask["problem"] {
  const top = ranked(a)[0];
  if (!top || top.kind === "late" || top.kind === "new" || top.kind === "unpaid") return null;
  return { kind: top.kind, label: top.kind === "upi_check" ? "UPI to check" : top.label };
}

/** Builds the task for one order. `timeAgo` is passed in so this file stays free of the app's formatting helpers. */
export function orderTask(input: {
  id: string; orderNumber: string; attention: OrderAttention; sla: OrderSla | null;
  address: TaskAddress; customerName?: string | null; createdAt: string; total?: number | null; paymentLabel?: string | null;
  status?: OrderStatus; group?: AttentionGroup | null; rider?: RiderFacts; /** The order is paid (online or wallet). */ paid?: boolean;
  timeAgo: (iso: string) => string;
}): OrderTask {
  const { attention: a } = input;
  const top = ranked(a)[0];
  const worst = a.reasons.reduce<ReasonTone>((t, r) => (TONE_RANK[r.tone] < TONE_RANK[t] ? r.tone : t), "neutral");
  const tone: TaskTone = worst === "red" ? "red" : worst === "amber" ? "amber" : "neutral";
  const area = input.address?.area?.trim() || input.address?.landmark?.trim() || (input.address?.pincode ? `PIN ${input.address.pincode}` : null);
  const kinds = new Set(a.reasons.map((r) => r.kind));
  return {
    id: input.id,
    orderNumber: input.orderNumber,
    tone,
    headline: taskHeadline(a, input.sla),
    why: top?.why ?? null,
    customer: input.address?.full_name?.trim() || input.customerName?.trim() || null,
    area: area || null,
    when: `placed ${input.timeAgo(input.createdAt)}`,
    total: input.total ?? null,
    payment: input.paymentLabel ?? null,
    step: a.next,
    status: input.status,
    group: input.group,
    late: a.lateMinutes != null ? { minutes: a.lateMinutes, since: a.lateSince } : null,
    placedAt: input.createdAt,
    problem: taskProblem(a),
    paymentNote: kinds.has("upi_check") ? { text: "says paid · to check", tone: "amber" } : kinds.has("unpaid") ? { text: "not paid yet", tone: "amber" } : input.paid ? { text: "paid", tone: "green" } : null,
    rider: input.rider,
    guidance: taskGuidance(a, input.sla, input.rider),
    asOf: a.asOf,
  };
}
