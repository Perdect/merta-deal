"use client";
import * as React from "react";
import { Clock3, Mail } from "lucide-react";
import { Alert, BottomSheet, Button, Checkbox, Textarea, toast } from "@/components/ui";
import { riderCancelDeletionAction, riderDeletionStateAction, riderRequestDeletionAction } from "@/lib/actions/rider-deletion";
import { useT, type TKey } from "@/lib/rider-i18n";
import { formatDate } from "@/lib/utils";
import { site } from "@/config/site";
import type { RiderDeletionMine, RiderDeletionStatus } from "@/types/app";

const mailHref = `mailto:${site.supportEmail}?subject=${encodeURIComponent("Delete my MD Rider account")}`;

export type RiderDeletionView = { status: "loading" | "ready" | "failed"; mine: RiderDeletionMine | null };

/**
 * The signed-in rider's own deletion request, read once when the Profile opens (`rider_my_account_deletion`).
 * `sample` is the development preview: the state starts from it and nothing is read or sent.
 */
export function useRiderDeletion(sample?: RiderDeletionMine) {
  const [view, setView] = React.useState<RiderDeletionView>(sample ? { status: "ready", mine: sample } : { status: "loading", mine: null });
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    if (sample) return;
    let live = true;
    riderDeletionStateAction()
      .then((r) => { if (live) setView(r.ok ? { status: "ready", mine: r.data } : { status: "failed", mine: null }); })
      .catch(() => { if (live) setView({ status: "failed", mine: null }); });
    return () => { live = false; };
  }, [sample, attempt]);
  const retry = React.useCallback(() => { if (sample) return; setView({ status: "loading", mine: null }); setAttempt((n) => n + 1); }, [sample]);
  const set = React.useCallback((mine: RiderDeletionMine) => setView({ status: "ready", mine }), []);
  return { view, retry, set };
}

const OPEN_STATE: Partial<Record<RiderDeletionStatus, TKey>> = { pending: "del.statePending", verified: "del.stateVerified", processing: "del.stateProcessing" };

/**
 * "Delete account" in the rider app (Profile, Account settings). Three faces:
 *   no request open   what is deleted, what is kept, that it cannot be undone, an optional reason, a tick box
 *                     and the button; with a delivery in hand the button is off and the sheet says why
 *   request open      "Deletion requested", where it stands, and Cancel request
 *   not switched on   the database has no deletion functions yet (before migration 0084): says so, gives the email
 * Nothing is deleted from here: the request goes to Merta Deal staff, who settle cash and earnings first.
 */
export function RiderDeleteSheet({ open, onClose, view, onRetry, onChange, onDelivery, onRequested, sample }: {
  open: boolean; onClose: () => void; view: RiderDeletionView; onRetry: () => void; onChange: (mine: RiderDeletionMine) => void;
  /** The rider holds an accepted or collected delivery, as the app knows it. The server checks again. */ onDelivery: boolean;
  /** The request was recorded: the database has set the rider offline. */ onRequested?: () => void; sample?: boolean;
}) {
  const { t } = useT();
  const mine = view.mine;
  const request = mine?.request ?? null;
  const isOpen = Boolean(request?.open);
  return (
    <BottomSheet open={open} onClose={onClose} title={isOpen ? t("del.requestedTitle") : t("del.title")}>
      <div className="space-y-3 pb-2 pt-1">
        {view.status === "loading" ? <p role="status" className="py-6 text-center text-[15px] text-ink-3">{t("del.loading")}</p> : null}
        {view.status === "failed" ? (
          <>
            <Alert tone="danger" className="rounded-2xl text-[15px]">{t("del.loadFailed")}</Alert>
            <Button size="lg" variant="outline" fullWidth className="h-14 rounded-2xl text-[17px]" onClick={onRetry}>{t("del.retry")}</Button>
          </>
        ) : null}
        {view.status === "ready" && mine && !mine.supported ? (
          <>
            <Alert tone="warning" title={t("del.notOnTitle")} className="rounded-2xl text-[15px]">{t("del.notOnBody", { email: site.supportEmail })}</Alert>
            <Button href={mailHref} size="lg" variant="outline" fullWidth className="h-14 rounded-2xl text-[16px]"><Mail className="h-5 w-5" aria-hidden /> {t("del.email", { email: site.supportEmail })}</Button>
          </>
        ) : null}
        {view.status === "ready" && mine?.supported && isOpen && request ? <Requested mine={mine} onChange={onChange} onClose={onClose} sample={sample} /> : null}
        {view.status === "ready" && mine?.supported && !isOpen ? <Ask mine={mine} onDelivery={onDelivery} onChange={onChange} onRequested={onRequested} sample={sample} /> : null}
        <p className="text-center text-[14px]"><a href="/rider-delete-account" target="_blank" rel="noopener" className="font-semibold text-brand-700 underline underline-offset-2">{t("del.more")}</a></p>
      </div>
    </BottomSheet>
  );
}

function Days({ days }: { days: number }) {
  const { t } = useT();
  return days > 0 ? <p className="text-[15px] text-ink-2">{days === 1 ? t("del.daysOne") : t("del.daysMany", { n: days })}</p> : null;
}

function Requested({ mine, onChange, onClose, sample }: { mine: RiderDeletionMine; onChange: (mine: RiderDeletionMine) => void; onClose: () => void; sample?: boolean }) {
  const { t } = useT();
  const request = mine.request!;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const cancel = async () => {
    if (busy) return;
    if (sample) { onChange({ ...mine, request: null }); toast.success(t("del.cancelled")); onClose(); return; }
    setBusy(true); setError(null);
    try {
      const r = await riderCancelDeletionAction();
      if (!r.ok) { setError(r.error); return; }
      onChange(r.data); toast.success(t("del.cancelled")); onClose();
    } catch { setError(t("del.sendFailed")); }
    finally { setBusy(false); }
  };
  const stateKey = OPEN_STATE[request.status];
  return (
    <>
      <div className="flex items-start gap-3 rounded-2xl bg-warning-50 px-3.5 py-3">
        <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0">
          <p className="text-[16px] font-bold text-ink">{t("del.requestedTitle")}</p>
          {request.created_at ? <p className="text-[14px] text-ink-3">{t("del.requestedOn", { date: formatDate(request.created_at) })}</p> : null}
        </div>
      </div>
      {stateKey ? <p className="text-[16px] leading-snug text-ink">{t(stateKey)}</p> : null}
      <p className="text-[15px] text-ink-2">{t("del.nothingYet")}</p>
      <Days days={mine.days} />
      {error ? <Alert tone="danger" className="rounded-2xl text-[15px]">{error}</Alert> : null}
      <Button size="lg" variant="outline" fullWidth className="h-14 rounded-2xl text-[17px]" onClick={cancel} loading={busy}>{t("del.cancel")}</Button>
      <p className="text-center text-[14px] leading-snug text-ink-3">{t("del.cancelHint")}</p>
    </>
  );
}

function Ask({ mine, onDelivery, onChange, onRequested, sample }: { mine: RiderDeletionMine; onDelivery: boolean; onChange: (mine: RiderDeletionMine) => void; onRequested?: () => void; sample?: boolean }) {
  const { t } = useT();
  const [reason, setReason] = React.useState("");
  const [confirm, setConfirm] = React.useState(false);
  const [needTick, setNeedTick] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // The server's refusal is kept on screen even if this phone's own flag has not caught up yet.
  const [refused, setRefused] = React.useState(false);
  const blocked = onDelivery || mine.active > 0 || refused;
  const last = mine.request;

  const send = async () => {
    if (busy || blocked) return;
    if (!confirm) { setNeedTick(true); return; }
    if (sample) {
      onChange({ ...mine, request: { id: "00000000-0000-4000-8000-000000000000", status: "verified", source: "app", created_at: new Date().toISOString(), open: true, reject_reason: null } });
      toast.success(t("del.sent")); onRequested?.();
      return;
    }
    setBusy(true); setError(null);
    try {
      const r = await riderRequestDeletionAction(reason, confirm);
      if (!r.ok) { if (r.code === "ACTIVE_DELIVERIES") setRefused(true); else setError(r.code === "NOT_SUPPORTED" ? t("del.notOnBody", { email: site.supportEmail }) : r.error); return; }
      onChange(r.data); toast.success(t("del.sent")); onRequested?.();
    } catch { setError(t("del.sendFailed")); }
    finally { setBusy(false); }
  };

  return (
    <>
      <p className="text-[16px] leading-snug text-ink">{t("del.intro")}</p>
      {last && last.status === "rejected" ? <Alert tone="neutral" className="rounded-2xl text-[15px]">{last.reject_reason ? t("del.rejected", { reason: last.reject_reason }) : t("del.rejectedNoReason")}</Alert> : null}
      <section className="rounded-2xl bg-surface-2 px-3.5 py-3">
        <h3 className="text-[15px] font-bold text-ink">{t("del.deletedTitle")}</h3>
        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[15px] leading-snug text-ink-2">
          <li>{t("del.deleted1")}</li><li>{t("del.deleted2")}</li><li>{t("del.deleted3")}</li><li>{t("del.deleted4")}</li>
        </ul>
      </section>
      <section className="rounded-2xl bg-surface-2 px-3.5 py-3">
        <h3 className="text-[15px] font-bold text-ink">{t("del.keptTitle")}</h3>
        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[15px] leading-snug text-ink-2">
          <li>{t("del.kept1")}</li><li>{t("del.kept2")}</li><li>{t("del.kept3")}</li>
        </ul>
      </section>
      <p className="text-[15px] font-semibold leading-snug text-danger">{t("del.undo")}</p>
      <Days days={mine.days} />
      {blocked ? (
        <Alert tone="warning" title={t("del.blockedTitle")} className="rounded-2xl text-[15px]">{t("del.blockedBody")}</Alert>
      ) : (
        <>
          <Textarea label={t("del.reasonLabel")} hint={t("del.reasonHint")} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div>
            <Checkbox checked={confirm} onChange={(e) => { setConfirm(e.target.checked); if (e.target.checked) setNeedTick(false); }} aria-invalid={needTick} aria-describedby={needTick ? "rider-del-tick" : undefined}
              className="min-h-11 items-start text-[15px] leading-snug [&>input]:mt-0.5 [&>input]:h-5 [&>input]:w-5 [&>input]:shrink-0" label={<span>{t("del.confirm")}</span>} />
            {needTick ? <p id="rider-del-tick" className="mt-1 text-[14px] font-semibold text-danger">{t("del.confirmNeeded")}</p> : null}
          </div>
          <p className="text-[14px] leading-snug text-ink-3">{t("del.offlineNote")}</p>
        </>
      )}
      {error ? <Alert tone="danger" className="rounded-2xl text-[15px]">{error}</Alert> : null}
      <Button size="lg" variant="danger" fullWidth className="h-14 rounded-2xl text-[17px]" onClick={send} loading={busy} disabled={blocked}>{t("del.submit")}</Button>
    </>
  );
}
