import { formatINR } from "@/lib/utils";

/**
 * What cancelling or rejecting an order does to the money, in plain words. This mirrors
 * `_handle_refund_on_cancel` exactly: a wallet payment goes back at once; any other paid order is only
 * marked "refund due" (the customer is told a refund is coming) and a person has to send it; an unpaid
 * or cash order has nothing to return.
 */
export function refundWords(o: { payment_method: string; payment_status: string; total: number | string }): string {
  const paid = ["paid", "authorized"].includes(o.payment_status);
  const amount = formatINR(o.total, { precise: true });
  if (!paid) return o.payment_method === "cod" ? "Cash on delivery: nothing has been collected, so there is nothing to refund." : "No payment was received, so there is nothing to refund.";
  if (o.payment_method === "wallet") return `${amount} goes back to the customer's Merta Wallet at once.`;
  return `${amount} is already paid. It is not sent back automatically: the payment is marked “refund due”, the customer is told a refund is on its way, and you issue it from this order afterwards.`;
}

/** What happens to the stock and to a rider on the order (from `cancel_order` / `fulfil_order` reject). */
export function stockAndRiderWords(assignment: { status: string } | null | undefined): string {
  const rider = assignment?.status === "picked_up" ? " The rider already has the bag: they are told it is cancelled and asked to bring it back to the shop."
    : assignment?.status === "accepted" ? " The rider who accepted is told there is nothing to collect."
    : assignment?.status === "offered" ? " The open rider request is withdrawn." : "";
  return `The items held for this order go back on the shelf.${rider}`;
}
