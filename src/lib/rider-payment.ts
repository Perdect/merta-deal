import type { RiderAssignment } from "@/types/app";

/**
 * What the rider has to do about the money on one order, from the server's own answer only
 * (`rider_assignments()`: `payment_method`, `payment_status`, `payment_confirmed`, `cod_amount`).
 *
 *  - `cod_due`         cash on delivery with an amount to collect: the cash / UPI tiles.
 *  - `nothing_due`     cash on delivery with nothing left to collect.
 *  - `paid_online`     an online order the database holds as paid or authorised. The only state worded "Paid online".
 *  - `online_pending`  an online order whose payment has not been confirmed (yet).
 *  - `online_failed`   an online order whose payment failed.
 *  - `online_refunded` an online order whose payment was refunded.
 *  - `online_unknown`  an online order on a database that does not send the payment state (before 0075):
 *                      nothing is claimed either way.
 *
 * Only `cod_due` shows collection controls, so a rider can never tick an online payment as received: the
 * ticks are sent for cash on delivery only, and `verify_delivery_otp` refuses an online order that is not
 * paid (`PAYMENT_PENDING`) whatever the phone sends.
 */
export type RiderPaymentKind = "cod_due" | "nothing_due" | "paid_online" | "online_pending" | "online_failed" | "online_refunded" | "online_unknown";
export type RiderPayment = { kind: RiderPaymentKind; /** Rupees: to collect for `cod_due`, the order total otherwise. */ amount: number; /** True when the rider must not hand the order over without Merta Deal's word. */ blocked: boolean };

export function riderPayment(a: Pick<RiderAssignment, "cod_amount"> & { order: Pick<RiderAssignment["order"], "payment_method" | "payment_status" | "payment_confirmed" | "total"> }): RiderPayment {
  const o = a.order;
  const total = Number(o.total) || 0;
  if (o.payment_method === "cod") {
    const due = Number(a.cod_amount) || 0;
    return due > 0 ? { kind: "cod_due", amount: due, blocked: false } : { kind: "nothing_due", amount: total, blocked: false };
  }
  if (o.payment_confirmed === true) return { kind: "paid_online", amount: total, blocked: false };
  switch (o.payment_status) {
    case undefined: return { kind: "online_unknown", amount: total, blocked: false };
    case "failed": return { kind: "online_failed", amount: total, blocked: true };
    case "refunded": case "partially_refunded": return { kind: "online_refunded", amount: total, blocked: true };
    // pending, and anything else an online order should not carry: not confirmed, so not "paid".
    default: return { kind: "online_pending", amount: total, blocked: true };
  }
}
