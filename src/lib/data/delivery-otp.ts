import "server-only";
import { cache } from "react";
import { adminRpc } from "./admin";

/* ================================================================================================
 * The delivery OTP record for one order (0063, `admin_delivery_otp_events`, admins only). The function
 * exists only once that migration is applied, so the read answers in one of three ways, as the order
 * timing reads do (src/lib/data/order-sla.ts):
 *   on            the record as the database keeps it (never a code, never a phone number);
 *   not_migrated  the function is not there yet: the panel says the history appears after the update;
 *   error         the read failed: the panel says so instead of showing an empty record.
 * ============================================================================================== */

export type DeliveryOtpActor = "rider" | "customer" | "server" | "admin" | "system";

export type DeliveryOtpEventName =
  | "requested" | "resend_refused" | "claimed" | "sms_sent" | "sms_failed" | "sms_unavailable" | "no_recipient" | "recipient_limited"
  | "app_code_shown" | "verify_wrong" | "verify_expired" | "verify_not_issued" | "rate_limited" | "code_spent" | "locked"
  | "payment_pending" | "completed" | "support_completed" | "withdrawn";

export type DeliveryOtpEvent = {
  at: string;
  /** Known names are listed; an unknown one from a newer database is still shown, in its own words. */ event: DeliveryOtpEventName | (string & {});
  actor: DeliveryOtpActor | (string & {});
  detail: Record<string, unknown> | null;
};

export type DeliveryOtpSummary = {
  sms_status: string | null; sms_at: string | null;
  attempts_total: number | null; attempts_left_total: number | null;
  locked: boolean | null; requests: number | null; resends_left: number | null;
};

export type DeliveryOtpHistory = { events: DeliveryOtpEvent[]; summary: DeliveryOtpSummary | null };

export type DeliveryOtpRead = { state: "on"; history: DeliveryOtpHistory } | { state: "not_migrated" } | { state: "error"; message: string };

/** PostgREST's answer for a function that is not in the schema (PGRST202), or Postgres' own for a missing one (42883). */
const missingFunction = (message: string) => /could not find the function|PGRST202|42883|function .* does not exist|schema cache/i.test(message);

/** The order's delivery OTP events, oldest first, and the summary. One read per order per request. */
export const getDeliveryOtpHistory = cache(async (orderId: string): Promise<DeliveryOtpRead> => {
  try {
    const { data, error } = await adminRpc<DeliveryOtpHistory>("admin_delivery_otp_events", { p_order_id: orderId });
    if (error) return missingFunction(`${(error as { code?: string }).code ?? ""} ${error.message}`) ? { state: "not_migrated" } : { state: "error", message: error.message };
    if (!data || !Array.isArray(data.events)) return { state: "error", message: "empty answer" };
    const events = data.events
      .filter((e): e is DeliveryOtpEvent => Boolean(e && typeof e.at === "string" && typeof e.event === "string"))
      .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    return { state: "on", history: { events, summary: data.summary ?? null } };
  } catch (e) {
    return { state: "error", message: e instanceof Error ? e.message : "read failed" };
  }
});
