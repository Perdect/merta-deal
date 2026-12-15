import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { pushProvider } from "./providers/push";
import { deliverRiderAlerts, RIDER_ALERT_TYPES, type RiderAlertSummary } from "./rider-alerts";

export type DeliverSummary = { ok: boolean; reason?: string; detail?: string; processed: number; sent: number; skipped_no_subscription: number; failed: number; failures: { id: string; detail?: string }[] };

/** Where a push should open, by who the notification is for. Customer order links are the default. */
export function pushUrlFor(type: string, data: Record<string, unknown>): string {
  if (typeof data.url === "string") return data.url;
  const orderId = typeof data.order_id === "string" ? data.order_id : null;
  if (["new_order", "order_unattended", "dispatch_no_rider", "rider_assigned", "payment_update", "order_delivered", "order_cancelled", "rider_arrived", "exception_resolved", "exception_expired", "refund_due", "delivery_failed"].includes(type)) return orderId ? `/admin/orders/${orderId}` : "/admin/notifications";
  if (type === "low_stock") return "/admin/products?stock=low_stock";
  if (type === "rider_registered") return "/admin/riders";
  if (["delivery_offer", "delivery_cancelled"].includes(type)) return typeof data.assignment_id === "string" ? `/rider?a=${data.assignment_id}` : "/rider";
  if (["cash_received", "rider_offline", "rider_payout", "rider_status"].includes(type)) return "/rider";
  return orderId ? `/orders/${orderId}` : "/account/notifications";
}

/**
 * Delivers rows in `notifications` with 'push' in channels and sent_push = false, from the last 30 minutes
 * (older ones are never pushed), oldest first. Marks a
 * row sent when the push went out or the user has no subscription; leaves it pending when push is not
 * configured or the push service errored, so the next run retries. Shared by the cron and the staff apps.
 */
/** Pushes are sent only for notifications younger than this. */
export const PUSH_MAX_AGE_MS = 30 * 60_000;

export async function deliverPendingPush(limit = 100, opts: { /** Types another sender owns (rider alerts once 0058 is applied): left alone here, so they are never sent without their own checks. */ excludeTypes?: readonly string[]; /** Send only these types (an alert flushed right after it was written). */ onlyTypes?: readonly string[] } = {}): Promise<DeliverSummary> {
  const empty = { processed: 0, sent: 0, skipped_no_subscription: 0, failed: 0, failures: [] };
  const admin = createAdminClient();
  if (!admin) return { ok: false, reason: "not_configured", detail: "SUPABASE_SERVICE_ROLE_KEY missing", ...empty };
  if (!pushProvider.isConfigured()) return { ok: false, reason: "not_configured", detail: "Web Push needs NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT. Rows stay pending.", ...empty };

  // A phone alert about something older than this is noise (an offer long gone, an order already moving):
  // such rows stay in the app's notification list and are simply never pushed. This also keeps a backlog
  // from the days before push was set up from reaching a phone in one burst.
  const freshSince = new Date(Date.now() - PUSH_MAX_AGE_MS).toISOString();
  let query = admin.from("notifications").select("id, user_id, type, title, body, data").contains("channels", ["push"]).eq("sent_push", false).gte("created_at", freshSince);
  if (opts.excludeTypes?.length) query = query.not("type", "in", `(${opts.excludeTypes.join(",")})`);
  if (opts.onlyTypes?.length) query = query.in("type", [...opts.onlyTypes]);
  const { data: rows, error } = await query.order("created_at", { ascending: true }).limit(limit);
  if (error) return { ok: false, reason: "error", detail: error.message, ...empty };

  let sent = 0, skipped = 0, failed = 0; const done: string[] = []; const failures: { id: string; detail?: string }[] = [];
  for (const n of rows ?? []) {
    const d = (n.data ?? {}) as Record<string, unknown>;
    // A request offered again (dispatch re-offers a waiting order every few minutes and refreshes the same
    // notification, counting data.offers) must not buzz the phone again each time: the first offer rang.
    if (n.type === "delivery_offer" && Number(d.offers ?? 1) > 1) { done.push(n.id); continue; }
    // Taken before it is sent: the every-minute sender, an open staff app and the action that wrote the row can
    // all run this at the same moment, and only one of them may buzz the phone. Given back if the send fails.
    const { data: mine, error: claimError } = await admin.from("notifications").update({ sent_push: true }).eq("id", n.id).eq("sent_push", false).select("id");
    if (claimError) { failed++; failures.push({ id: n.id, detail: claimError.message }); continue; }
    if (!mine?.length) continue;
    const res = await pushProvider.send({ userId: n.user_id, title: n.title, body: n.body, url: pushUrlFor(n.type, d), data: d, type: n.type });
    if (res.sent) sent++;
    else if (res.reason === "no_recipient") skipped++;
    else { await admin.from("notifications").update({ sent_push: false }).eq("id", n.id); failed++; failures.push({ id: n.id, detail: res.detail }); }
  }
  if (done.length) await admin.from("notifications").update({ sent_push: true }).in("id", done);
  return { ok: true, processed: rows?.length ?? 0, sent, skipped_no_subscription: skipped, failed, failures: failures.slice(0, 10) };
}

export type StaffPushSummary = DeliverSummary & { rider_alerts: RiderAlertSummary };

/**
 * Everything a scheduler or an open staff app should flush: rider alerts through their own gate first,
 * then every other pending push. Once migration 0058 is applied the older sweep no longer touches rider
 * alert rows (it never checked whether a request was still open); until then it keeps sending them as before.
 */
export async function deliverRiderAlertsAndPush(limit = 100): Promise<StaffPushSummary> {
  const rider_alerts = await deliverRiderAlerts({ limit }).catch((e): RiderAlertSummary => ({ ok: false, reason: "error", detail: e instanceof Error ? e.message : String(e), notifications: 0, channels: { push: { sent: 0, failed: 0, no_recipient: 0, unavailable: 0, skipped: 0, held: 0 }, sms: { sent: 0, failed: 0, no_recipient: 0, unavailable: 0, skipped: 0, held: 0 } }, refusals: {} }));
  const push = await deliverPendingPush(limit, { excludeTypes: rider_alerts.reason === "not_migrated" ? [] : RIDER_ALERT_TYPES });
  return { ...push, rider_alerts };
}
