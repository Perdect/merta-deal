import type { OrderStatus, PaymentMethod } from "@/types/app";
import type { RequestKind, RequestUrgency } from "@/lib/service-requests";

/** One row of admin_order_alerts(): an order nobody has accepted yet. Carries no customer name or phone. */
export type AlertOrder = {
  id: string; order_number: string; status: OrderStatus; item_count: number; total: number;
  payment_method: PaymentMethod; payment_status: string; delivery_type: string;
  area: string | null; city: string | null; created_at: string; promised_at: string | null;
  /** Direct UPI (0042): waiting for the admin to find the payment in the bank; accept = confirm the payment. */
  upi_pending?: boolean; upi_reference?: string | null; upi_claimed_at?: string | null;
};

export type AlertFeed = { now: string; ring_seconds: number; reminder_seconds: number; /** False = no-accept mode (0046): orders only ring, nothing waits. */ require_accept?: boolean; orders: AlertOrder[] };

/** The ring policy and the server's clock, as the order feed last reported them. Service requests ring by the same ones. */
export type AlertPolicy = Pick<AlertFeed, "ring_seconds" | "reminder_seconds"> & { /** Server time minus this device's, in ms. */ offset: number };

/** A service request this admin has not acknowledged and nobody has handled (status still "new"). */
export type AlertRequest = {
  id: string; request_number: string; kind: RequestKind; customer_name: string; urgency: RequestUrgency; created_at: string;
  /** This admin's own notification row for it: "Got it" marks it read, on every device of the account. */ notification_id: string;
};
export type RequestAlertFeed = { requests: AlertRequest[]; /** Changes whenever any request arrives or is updated. */ version: string };

export type AcceptResult = { ok: true; already: boolean; status: OrderStatus; accepted_at: string | null; accepted_by: string | null; accepted_by_name: string | null };

/** How long a reminder ring lasts once the first ring window has passed. */
export const REMINDER_RING_SECONDS = 15;

/** True while this order should be ringing under the configured policy (first window, then reminders). */
export function shouldRing(o: Pick<AlertOrder, "created_at">, feed: Pick<AlertFeed, "ring_seconds" | "reminder_seconds">, serverNowMs: number) {
  const age = (serverNowMs - new Date(o.created_at).getTime()) / 1000;
  if (age < 0) return true;
  if (age < feed.ring_seconds) return true;
  if (feed.reminder_seconds <= 0) return false;
  return ((age - feed.ring_seconds) % feed.reminder_seconds) < REMINDER_RING_SECONDS;
}

/**
 * What is really known about sound on this device, in one phrase, for the Sound row and the banner.
 * `sound` is this page's own AudioContext ("locked" = the browser wants a tap first), `leader` is
 * whether this tab holds the browser's ring lock, `elsewhere` whether another tab of this browser
 * holds it. Only "locked" means the next order would ring nowhere on this device: a page that cannot
 * play while another tab holds the ring is "other_tab", because that tab does ring.
 */
export type SoundStatus = "checking" | "unsupported" | "locked" | "muted" | "other_tab" | "on";
export function soundStatus(s: { sound: "unknown" | "unsupported" | "locked" | "ready"; leader: boolean; elsewhere: boolean; muted: boolean }): SoundStatus {
  if (s.sound === "unknown") return "checking";
  if (s.sound === "unsupported") return "unsupported";
  const otherTab = s.sound === "ready" ? !s.leader : s.elsewhere;
  if (s.sound === "locked" && !otherTab) return "locked";
  if (s.muted) return "muted";
  return otherTab ? "other_tab" : "on";
}
