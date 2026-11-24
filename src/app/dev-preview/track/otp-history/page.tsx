import { notFound } from "next/navigation";
import { DeliveryOtpHistoryView } from "@/components/admin/delivery-otp-history";
import { SupportConfirmDelivery } from "@/components/admin/rider-payouts";
import type { DeliveryOtpRead } from "@/lib/data/delivery-otp";

/**
 * Development only: the admin's delivery OTP history panel (0063) with fixture events, and the
 * "Complete without OTP" dialog (do not submit it here: the action is real). `?state=` picks one:
 * full (default), locked, empty, off (before 0063), error.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { state = "full" } = await searchParams;
  const base = new Date("2026-11-24T13:05:00+05:30").getTime();
  const at = (min: number) => new Date(base + min * 60_000).toISOString();
  const full: DeliveryOtpRead = { state: "on", history: {
    summary: { sms_status: state === "locked" ? "unavailable" : "sent", sms_at: at(1), attempts_total: state === "locked" ? 10 : 3, attempts_left_total: state === "locked" ? 0 : 7, locked: state === "locked", requests: 2, resends_left: 1 },
    events: [
      { at: at(0), event: "requested", actor: "rider", detail: { kind: "arrival" } },
      { at: at(0.1), event: "claimed", actor: "server", detail: {} },
      { at: at(0.2), event: state === "locked" ? "sms_unavailable" : "sms_sent", actor: "server", detail: {} },
      { at: at(1.5), event: "requested", actor: "rider", detail: { kind: "resend" } },
      { at: at(1.6), event: "resend_refused", actor: "server", detail: { code: "RESEND_COOLDOWN" } },
      { at: at(2), event: "app_code_shown", actor: "customer", detail: {} },
      { at: at(3), event: "verify_wrong", actor: "rider", detail: { attempts_left: 4 } },
      { at: at(3.5), event: "verify_expired", actor: "rider", detail: {} },
      ...(state === "locked"
        ? [{ at: at(5), event: "code_spent", actor: "system", detail: {} }, { at: at(6), event: "locked", actor: "system", detail: {} }, { at: at(9), event: "support_completed", actor: "admin", detail: { reason: "Customer didn’t receive the OTP SMS. Called on registered number, all items received.", cash_collected: 1190 } }]
        : [{ at: at(4), event: "payment_pending", actor: "server", detail: {} }, { at: at(5), event: "completed", actor: "rider", detail: { via: "otp", which: "app", cash_collected: 1190, upi_collected: false } }]),
    ] } };
  const read: DeliveryOtpRead = state === "off" ? { state: "not_migrated" } : state === "error" ? { state: "error", message: "fixture" } : state === "empty" ? { state: "on", history: { events: [], summary: null } } : full;
  return (
    <div className="theme-admin contents">
      <main className="mx-auto max-w-2xl space-y-4 bg-surface p-4">
        <p className="text-xs text-ink-3">Dev preview · fixture data · ?state=full|locked|empty|off|error</p>
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-saffron-200 bg-saffron-50 px-3 py-2.5">
          <p className="min-w-0 flex-1 text-sm font-medium text-ink">Handover needs the customer&rsquo;s delivery OTP</p>
          <SupportConfirmDelivery orderId="00000000-0000-4000-8000-000000000001" cod total={1190} />
        </div>
        <DeliveryOtpHistoryView read={read} active defaultOpen />
      </main>
    </div>
  );
}
