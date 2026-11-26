import type { NextStep, OrderAttention, OrderSla, ReasonTone } from "@/lib/orders/attention";
import { minutesWords, STAGE_LABEL } from "@/lib/orders/attention";

/* ================================================================================================
 * One open order as a task: one sentence for what is wrong, the facts that identify it, and the one
 * next step. Pure (no database, no clock of its own), so the dashboard's "Do this now", the Orders
 * screen's "Needs attention" view and the development previews draw the same thing from the same data.
 * Every word comes from the order's real state (`orderAttention`, and the 0062 timing row when it exists).
 * ============================================================================================== */

export type TaskTone = "red" | "amber" | "neutral";

export type OrderTask = {
  id: string;
  orderNumber: string;
  /** Red only for an order that is overdue or blocked; amber for something to check; neutral for new work. */
  tone: TaskTone;
  /** The one sentence: what is wrong, or what is next ("Packing 2 d late"). */
  headline: string;
  /** Why, and what to do, in a sentence (the same words the order panel uses). */
  why: string | null;
  /** Who and where: customer name and their area, when the address has one. */
  customer: string | null;
  area: string | null;
  /** "placed 2 d ago" and similar, from a real timestamp. */
  when: string | null;
  total: number | null;
  /** Cash / UPI / paid online, in a word. */
  payment: string | null;
  step: NextStep | null;
};

/** The address fields a task reads. Older orders may miss any of them. */
export type TaskAddress = { full_name?: string | null; area?: string | null; landmark?: string | null; pincode?: string | null } | null;

const TONE_RANK: Record<ReasonTone, number> = { red: 0, amber: 1, blue: 2, neutral: 3 };

/** The sentence for an order's most serious reason. */
export function taskHeadline(a: OrderAttention, sla: OrderSla | null): string {
  const top = [...a.reasons].sort((x, y) => KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind))[0];
  if (!top) return "Open the order";
  const stage = a.stage ? STAGE_LABEL[a.stage] : null;
  const late = a.lateMinutes != null ? `${minutesWords(a.lateMinutes)} late` : null;
  const stageLate = Boolean(sla?.due_at && sla.is_late && sla.stage_late_minutes > 0);
  switch (top.kind) {
    case "review":
      return `Needs a decision${late ? ` · ${stage && stageLate ? `${stage.toLowerCase()} ` : ""}${late}` : sla?.is_stale ? ` · open ${minutesWords(sla.age_minutes)}` : ""}`;
    case "delivery_failed": return "Delivery failed · the bag is back at the shop";
    case "unattended": return "Nobody has accepted this order";
    case "no_rider": return "Packed, but no rider was found";
    case "upi_check": return "Customer says they paid by UPI · check the bank";
    case "late": return stage && stageLate ? `${stage} ${late}` : `Past the promised time · ${late}`;
    case "item_exception": return "Item unavailable · waiting for the customer";
    case "old": return `Still open after ${minutesWords(sla?.age_minutes ?? 0)}`;
    case "new": return top.label === "To accept" ? "New order · accept it" : "Ready to pack";
    case "unpaid": return "Waiting for the customer's payment";
  }
}

const KIND_ORDER = ["review", "delivery_failed", "unattended", "no_rider", "upi_check", "late", "item_exception", "old", "new", "unpaid"] as const;

/** Builds the task for one order. `timeAgo` is passed in so this file stays free of the app's formatting helpers. */
export function orderTask(input: {
  id: string; orderNumber: string; attention: OrderAttention; sla: OrderSla | null;
  address: TaskAddress; customerName?: string | null; createdAt: string; total?: number | null; paymentLabel?: string | null;
  timeAgo: (iso: string) => string;
}): OrderTask {
  const { attention: a } = input;
  const ranked = [...a.reasons].sort((x, y) => KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind));
  const top = ranked[0];
  const worst = a.reasons.reduce<ReasonTone>((t, r) => (TONE_RANK[r.tone] < TONE_RANK[t] ? r.tone : t), "neutral");
  const tone: TaskTone = worst === "red" ? "red" : worst === "amber" ? "amber" : "neutral";
  const area = input.address?.area?.trim() || input.address?.landmark?.trim() || (input.address?.pincode ? `PIN ${input.address.pincode}` : null);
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
  };
}
