/**
 * Who a notification type is meant for. One account can be a customer, an admin and a rider at once
 * (the inbox is per user), so each row is labelled with the role it belongs to.
 */
export type Audience = "customer" | "admin" | "rider";

const ADMIN = new Set(["new_order", "service_request", "payment_update", "rider_assigned", "order_delivered", "order_cancelled", "low_stock", "dispatch_no_rider", "order_unattended", "rider_registered", "store_registered", "rider_arrived", "exception_resolved", "exception_expired", "refund_due", "order_late", "order_review", "rider_unreachable"]);
const RIDER = new Set(["delivery_offer", "delivery_cancelled", "cash_received", "rider_payout", "rider_status", "delivery_late"]);

export function audienceOf(type: string, context: Audience = "customer"): Audience {
  if (ADMIN.has(type)) return "admin";
  if (RIDER.has(type)) return "rider";
  // delivery_failed is written for the customer, the admins and the store with different bodies.
  if (type === "delivery_failed") return context;
  return "customer";
}

export const AUDIENCE_LABEL: Record<Audience, string> = { customer: "Customer", admin: "Admin", rider: "Rider" };

/** Types that ring: the dashboard and the rider app treat these as alerts, not news. */
export const ALERT_TYPES = new Set(["new_order", "service_request", "delivery_offer", "order_unattended", "dispatch_no_rider", "order_exception", "delivery_cancelled"]);
