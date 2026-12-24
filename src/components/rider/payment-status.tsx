"use client";
import * as React from "react";
import { Banknote, BadgeCheck, CircleAlert, Loader2, RefreshCw, Wallet } from "lucide-react";
import { useT, type TKey } from "@/lib/rider-i18n";
import { riderPayment, type RiderPayment, type RiderPaymentKind } from "@/lib/rider-payment";
import { cn, formatINR } from "@/lib/utils";
import type { RiderAssignment } from "@/types/app";

type Look = { tone: "paid" | "due" | "problem" | "plain"; title: TKey; note?: TKey; short: TKey };
/** How each money state reads. "Paid online" appears for `paid_online` only: the database's own confirmation. */
const LOOK: Record<Exclude<RiderPaymentKind, "cod_due">, Look> = {
  nothing_due: { tone: "paid", title: "pay.nothingDue", short: "pay.nothingDue" },
  paid_online: { tone: "paid", title: "pay.paid", note: "pay.paidNote", short: "pay.paidShort" },
  online_pending: { tone: "problem", title: "pay.pending", note: "pay.pendingNote", short: "pay.pending" },
  online_failed: { tone: "problem", title: "pay.failed", note: "pay.failedNote", short: "pay.failed" },
  online_refunded: { tone: "problem", title: "pay.refunded", note: "pay.refundedNote", short: "pay.refunded" },
  online_unknown: { tone: "plain", title: "pay.unknown", note: "pay.unknownNote", short: "pay.unknownShort" },
};
const TONE = {
  paid: { box: "bg-success-50", text: "text-success", icon: BadgeCheck },
  due: { box: "bg-saffron-50", text: "text-saffron-700", icon: Banknote },
  problem: { box: "bg-danger-50", text: "text-danger", icon: CircleAlert },
  plain: { box: "bg-surface-2", text: "text-ink", icon: Wallet },
} as const;

/**
 * One line about the money, used on the request card and on every delivery step: the cash to collect, or
 * the online payment as the server holds it. Never "paid" for a payment the database has not confirmed.
 */
export function PaymentLine({ a, later, size = "md", className, children }: {
  a: RiderAssignment; /** At the shop: the money is taken from the customer, not here. */ later?: boolean; size?: "sm" | "md"; className?: string; children?: React.ReactNode;
}) {
  const { t } = useT();
  const pay = riderPayment(a);
  const tone = pay.kind === "cod_due" ? TONE.due : TONE[LOOK[pay.kind].tone];
  const Icon = tone.icon;
  const text = pay.kind === "cod_due" ? t(later ? "collect.cashLater" : "req.collectCash", { amount: formatINR(pay.amount) }) : t(LOOK[pay.kind].short);
  return (
    <p className={cn("flex items-center gap-2.5 rounded-2xl px-3.5 font-bold", size === "sm" ? "py-2.5 text-[14px]" : "py-3 text-[17px]", tone.box, tone.text, className)}>
      <Icon className={cn("shrink-0", size === "sm" ? "h-4 w-4" : "h-6 w-6")} aria-hidden />
      <span className="min-w-0">{text}</span>
      {children}
    </p>
  );
}

/**
 * The money part of the last step for every order that is NOT cash to collect: a clear "Paid online" with
 * the amount when the payment is confirmed, or the real state with what to do when it is not. It has no
 * collection controls and no QR on purpose: the rider cannot mark an online payment as received.
 * `onRecheck` re-reads the delivery from the server (an admin may have confirmed the payment meanwhile).
 */
export function PaymentPanel({ pay, onRecheck, support, className }: { pay: RiderPayment; onRecheck?: () => Promise<unknown> | void; support?: React.ReactNode; className?: string }) {
  const { t } = useT();
  const [busy, setBusy] = React.useState(false);
  if (pay.kind === "cod_due") return null;
  const look = LOOK[pay.kind];
  const tone = TONE[look.tone];
  const Icon = tone.icon;
  const recheck = async () => { if (busy || !onRecheck) return; setBusy(true); try { await onRecheck(); } finally { setBusy(false); } };
  return (
    <section className={cn("rounded-[20px] p-3.5", tone.box, className)} aria-live="polite">
      <div className="flex items-center gap-3">
        <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-card shadow-sm", tone.text)} aria-hidden><Icon className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <p className={cn("text-[18px] font-extrabold leading-tight", tone.text)}>{t(look.title)}</p>
          {pay.amount > 0 ? <p className="mt-0.5 text-[15px] font-bold tabular text-ink">{pay.kind === "paid_online" ? formatINR(pay.amount) : t("pay.orderTotal", { amount: formatINR(pay.amount) })}</p> : null}
        </div>
      </div>
      {look.note ? <p className="mt-2.5 text-[15px] font-semibold leading-snug text-ink-2">{t(look.note)}</p> : null}
      {pay.blocked ? (
        <div className="mt-3 grid gap-2">
          {support}
          {onRecheck ? (
            <button type="button" onClick={recheck} disabled={busy} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-card px-3 text-[16px] font-bold text-ink shadow-sm ring-1 ring-line active:bg-surface-2 disabled:opacity-60">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <RefreshCw className="h-5 w-5 text-brand-700" aria-hidden />}{busy ? t("pay.checking") : t("pay.checkAgain")}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
