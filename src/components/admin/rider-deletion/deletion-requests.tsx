"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlert, FileWarning, Link2, PhoneCall, Play, ShieldCheck, Trash2, UserX, XCircle } from "lucide-react";
import { Alert, Button, Input, Modal, Select, Textarea, toast } from "@/components/ui";
import { EmptyBlock, Panel, StatusPill, type Tone } from "@/components/admin/kit";
import { executeRiderDeletionAction, matchRiderDeletionAction, rejectRiderDeletionAction, retryRiderDeletionFilesAction, startRiderDeletionAction, verifyRiderDeletionAction } from "@/lib/actions/rider-deletion";
import type { RiderDeletionRead } from "@/lib/data/rider-deletion";
import type { RiderDeletionFile, RiderDeletionOverview, RiderDeletionRequest, RiderDeletionStatus, RiderDeletionVerifyMethod } from "@/types/app";
import { cn, formatDateTime, formatNumber, timeAgo } from "@/lib/utils";
import { site } from "@/config/site";

const TITLE = "Deletion requests";
const ABOUT = "Delivery partners who asked for their account to be deleted, from the app or from the public page. Confirm it is the rider, settle what is open, then delete. Delivery, cash, earning and payout records are always kept.";

const STATUS: Record<RiderDeletionStatus, { label: string; tone: Tone }> = {
  pending: { label: "To verify", tone: "amber" },
  verified: { label: "Verified", tone: "blue" },
  processing: { label: "In progress", tone: "violet" },
  completed: { label: "Deleted", tone: "green" },
  rejected: { label: "Rejected", tone: "red" },
  cancelled: { label: "Withdrawn", tone: "neutral" },
};
const VERIFIED_VIA: Record<RiderDeletionVerifyMethod, string> = { call_registered_number: "a call to the registered number", in_person: "meeting the rider in person", app_session: "the rider's own sign-in in the app" };
const FILTERS = [
  { value: "open", label: "Open" }, { value: "pending", label: "To verify" }, { value: "verified", label: "Verified" }, { value: "processing", label: "In progress" },
  { value: "completed", label: "Deleted" }, { value: "rejected", label: "Rejected" }, { value: "cancelled", label: "Withdrawn" }, { value: "all", label: "All" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];
const isOpen = (s: RiderDeletionStatus) => s === "pending" || s === "verified" || s === "processing";
const openCount = (c: RiderDeletionOverview["counts"]) => (c.pending ?? 0) + (c.verified ?? 0) + (c.processing ?? 0);

/**
 * Admin → Riders → Deletion requests (0084). One next step per request:
 *   to verify   → Match to a rider (when the form matched nobody) or Verify identity (how + a note)
 *   verified    → Start (the rider is set offline when nothing is in hand)
 *   in progress → Delete account (only when nothing blocks it; the rider's name is typed to confirm)
 * Reject is always there for an open request. `sample` is the development preview: nothing is sent.
 */
export function RiderDeletionPanel({ state, id, sample }: { state: RiderDeletionRead; id?: string; sample?: boolean }) {
  if (state.state === "not_migrated") {
    return (
      <Panel id={id} title={TITLE} description={ABOUT} className="mb-5">
        <Alert tone="info" title="Not switched on in the database yet (migration 0084)">
          Until it is applied, the public page and the rider app tell delivery partners that deletion requests are not switched on and ask them to email {site.supportEmail}. Requests that arrive by email have to be handled by hand.
        </Alert>
      </Panel>
    );
  }
  if (state.state !== "on") {
    return <Panel id={id} title={TITLE} description={ABOUT} className="mb-5"><Alert tone="warning" title="Couldn't load the deletion requests">Reload the page to try again. This does not mean there are none.</Alert></Panel>;
  }
  return <List data={state.data} id={id} sample={sample} />;
}

function List({ data, id, sample }: { data: RiderDeletionOverview; id?: string; sample?: boolean }) {
  const open = openCount(data.counts);
  const [filter, setFilter] = React.useState<Filter>("open");
  const rows = data.requests.filter((r) => (filter === "all" ? true : filter === "open" ? isOpen(r.status) : r.status === filter));
  const count = (f: Filter) => (f === "all" ? Object.values(data.counts).reduce((a, b) => a + (b ?? 0), 0) : f === "open" ? open : data.counts[f] ?? 0);
  return (
    <Panel id={id} title={open ? `${TITLE} (${formatNumber(open)})` : TITLE} description={ABOUT} className="mb-5 scroll-mt-20" flush>
      <div role="group" aria-label="Show requests" className="flex gap-1.5 overflow-x-auto border-b border-line px-4 py-2.5 sm:px-5">
        {FILTERS.map((f) => (
          <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}
            className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold pointer-coarse:h-10", filter === f.value ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-card text-ink-2 hover:bg-surface-2")}>
            {f.label}<span className="tabular text-ink-3">{formatNumber(count(f.value))}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <EmptyBlock icon={UserX} title={filter === "open" ? "No deletion request is waiting" : "Nothing here"}
          description={filter === "open" ? <>A request from the rider app or from <Link href="/rider-delete-account" target="_blank" className="font-semibold text-brand-700 hover:underline">the public page</Link> appears here.</> : "No request has this status."} />
      ) : (
        <ul className="divide-y divide-line">{rows.map((r) => <Row key={r.id} r={r} riders={data.riders} sample={sample} />)}</ul>
      )}
      {data.days > 0 ? <p className="border-t border-line px-4 py-2.5 text-xs text-ink-3 sm:px-5">The public page tells riders: completed within {formatNumber(data.days)} {data.days === 1 ? "day" : "days"} of confirming it is them (Settings, Riders).</p>
        : <p className="border-t border-line px-4 py-2.5 text-xs text-ink-3 sm:px-5">No completion time is promised to riders. To state one, set &ldquo;rider account deletion days&rdquo; in Settings (0 = say nothing).</p>}
    </Panel>
  );
}

type Dialog = "match" | "verify" | "reject" | "delete" | null;

function Row({ r, riders, sample }: { r: RiderDeletionRequest; riders: RiderDeletionOverview["riders"]; sample?: boolean }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<Dialog>(null);
  const [busy, setBusy] = React.useState(false);
  const blockers = r.plan?.blockers ?? [];
  const left = r.summary?.files?.left ?? [];
  const meta = STATUS[r.status];

  /** Runs one action; in the preview it only says so. */
  async function run<T>(fn: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>, done: (data: T) => void): Promise<string | null> {
    if (sample) { toast.info("Preview: nothing is sent."); setDialog(null); return null; }
    setBusy(true);
    try {
      const res = await fn();
      if (!res.ok) return res.error;
      done(res.data); setDialog(null); router.refresh();
      return null;
    } catch { return "That did not go through. Check your connection and try again."; }
    finally { setBusy(false); }
  }
  const start = async () => { const e = await run(() => startRiderDeletionAction(r.id), () => toast.success("Marked in progress")); if (e) toast.error(e); };
  const retryFiles = async () => {
    const e = await run(() => retryRiderDeletionFilesAction(r.id), (f) => (f.left.length ? toast.warning(`${f.left.length} file${f.left.length === 1 ? "" : "s"} could still not be removed. Remove by hand in Supabase Storage.`) : toast.success("Files removed")));
    if (e) toast.error(e);
  };

  return (
    <li className="grid gap-3 px-4 py-4 sm:px-5 lg:grid-cols-[1fr_auto]">
      <div className="min-w-0 space-y-1.5 text-sm">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-ink">{r.name ?? "No name"}</span>
          <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
          <span className="text-xs text-ink-3">{r.source === "app" ? "From the rider app" : "From the public page"} · <span title={formatDateTime(r.created_at)}>{timeAgo(r.created_at)}</span></span>
        </p>
        {r.contact_masked ? <p className="text-xs text-ink-3">Typed {r.contact_kind === "email" ? "email" : "mobile"}: <span className="tabular text-ink-2">{r.contact_masked}</span></p> : null}
        <Matched r={r} />
        {r.reason ? <p className="rounded-md bg-surface px-2 py-1.5 text-xs text-ink-2">&ldquo;{r.reason}&rdquo;</p> : null}
        {r.status !== "pending" && r.verified_via ? <p className="text-xs text-ink-3">Confirmed by {VERIFIED_VIA[r.verified_via] ?? r.verified_via}{r.verified_by_name ? ` (${r.verified_by_name})` : ""}{r.verified_at ? ` · ${formatDateTime(r.verified_at)}` : ""}{r.verification_note ? `: ${r.verification_note}` : ""}</p> : null}
        {isOpen(r.status) && r.partner && blockers.length ? (
          <div className="rounded-lg border border-warning/40 bg-warning-50 px-3 py-2 text-xs text-ink-2">
            <p className="flex items-center gap-1.5 font-semibold text-warning"><CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />Cannot be deleted yet</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{blockers.map((b) => <li key={b.code}>{b.message}</li>)}</ul>
            <p className="mt-1.5 flex flex-wrap gap-x-3"><Link href={`/admin/riders/${r.partner.id}`} className="font-semibold text-brand-700 hover:underline">Open rider</Link><Link href="/admin/payouts" className="font-semibold text-brand-700 hover:underline">Payouts</Link><Link href="/admin/payments" className="font-semibold text-brand-700 hover:underline">Payments</Link></p>
          </div>
        ) : null}
        {isOpen(r.status) && r.partner && r.status !== "pending" && !blockers.length ? <p className="text-xs font-medium text-success">Nothing is in the way: no delivery in hand, no cash to hand over, no earnings unpaid.</p> : null}
        {r.status === "completed" ? <Completed r={r} left={left} onRetry={retryFiles} busy={busy} /> : null}
        {r.status === "rejected" ? <p className="text-xs text-ink-3">Rejected{r.rejected_at ? ` ${formatDateTime(r.rejected_at)}` : ""}{r.reject_reason ? `: ${r.reject_reason}` : ""}</p> : null}
        {r.status === "cancelled" ? <p className="text-xs text-ink-3">Withdrawn by the rider{r.cancelled_at ? ` ${formatDateTime(r.cancelled_at)}` : ""}. Nothing was deleted.</p> : null}
      </div>

      {isOpen(r.status) ? (
        <div className="flex flex-wrap items-start gap-2 lg:w-56 lg:flex-col lg:items-stretch">
          {r.status === "pending" && !r.partner ? <Button size="sm" onClick={() => setDialog("match")}><Link2 className="h-4 w-4" aria-hidden /> Match to a rider</Button> : null}
          {r.status === "pending" && r.partner ? <Button size="sm" onClick={() => setDialog("verify")}><ShieldCheck className="h-4 w-4" aria-hidden /> Verify identity</Button> : null}
          {r.status === "verified" ? <Button size="sm" onClick={start} loading={busy}><Play className="h-4 w-4" aria-hidden /> Start</Button> : null}
          {r.status === "processing" ? <Button size="sm" variant="danger" disabled={blockers.length > 0} onClick={() => setDialog("delete")} title={blockers.length ? "Settle what is listed first" : undefined}><Trash2 className="h-4 w-4" aria-hidden /> Delete account</Button> : null}
          <Button size="sm" variant="ghost" onClick={() => setDialog("reject")}><XCircle className="h-4 w-4" aria-hidden /> Reject</Button>
        </div>
      ) : null}

      {dialog === "match" ? <MatchDialog r={r} riders={riders} busy={busy} onClose={() => setDialog(null)} onSubmit={(partnerId) => run(() => matchRiderDeletionAction(r.id, partnerId), () => toast.success("Matched to the rider"))} /> : null}
      {dialog === "verify" ? <VerifyDialog r={r} busy={busy} onClose={() => setDialog(null)} onSubmit={(method, note) => run(() => verifyRiderDeletionAction(r.id, method, note), () => toast.success("Marked as verified"))} /> : null}
      {dialog === "reject" ? <RejectDialog r={r} busy={busy} onClose={() => setDialog(null)} onSubmit={(reason) => run(() => rejectRiderDeletionAction(r.id, reason), () => toast.success("Request rejected. Nothing was deleted."))} /> : null}
      {dialog === "delete" ? <DeleteDialog r={r} busy={busy} onClose={() => setDialog(null)} onSubmit={() => run(() => executeRiderDeletionAction(r.id), (d) => {
        const n = d.files.left.length;
        if (n) toast.warning(`Account deleted. ${n} file${n === 1 ? "" : "s"} could not be removed: see the request for the path${n === 1 ? "" : "s"}.`);
        else toast.success("Account deleted. Delivery, cash, earning and payout records were kept.");
      })} /> : null}
    </li>
  );
}

/** The rider the request is about, with the number on the rider's own record (the one to call). */
function Matched({ r }: { r: RiderDeletionRequest }) {
  if (!r.partner) return isOpen(r.status) ? <p className="text-xs font-medium text-warning">No delivery partner matches what was typed. Match it to a rider by hand, or reject it.</p> : null;
  if (r.partner.deleted) return <p className="text-xs text-ink-3">Rider record: <Link href={`/admin/riders/${r.partner.id}`} className="font-semibold text-brand-700 hover:underline">{r.partner.name ?? "Deleted rider"}</Link></p>;
  return (
    <div className="text-xs text-ink-2">
      <p>Rider: <Link href={`/admin/riders/${r.partner.id}`} className="font-semibold text-brand-700 hover:underline">{r.partner.name ?? "Unnamed rider"}</Link>
        {r.partner.phone ? <> · <a href={`tel:${r.partner.phone}`} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"><PhoneCall className="h-3 w-3" aria-hidden />{r.partner.phone}</a> <span className="text-ink-3">(on the rider record)</span></> : <span className="text-ink-3"> · no mobile number on record</span>}
        {r.matched_by === "staff" ? <span className="text-ink-3"> · matched by staff</span> : null}
      </p>
      {r.typed_matches_registered === false ? <p className="font-medium text-warning">What was typed in the form is not the contact on this rider&rsquo;s record. Call the number on the record, not the typed one.</p> : null}
    </div>
  );
}

function Completed({ r, left, onRetry, busy }: { r: RiderDeletionRequest; left: RiderDeletionFile[]; onRetry: () => void; busy: boolean }) {
  const kept = r.summary?.kept ?? {};
  const facts = [
    kept.assignments ? `${formatNumber(kept.assignments)} delivery record${kept.assignments === 1 ? "" : "s"}` : null,
    kept.earnings ? `${formatNumber(kept.earnings)} earning${kept.earnings === 1 ? "" : "s"}` : null,
    kept.payouts ? `${formatNumber(kept.payouts)} payout${kept.payouts === 1 ? "" : "s"}` : null,
    kept.cash_collections ? `${formatNumber(kept.cash_collections)} cash collection${kept.cash_collections === 1 ? "" : "s"}` : null,
    kept.cash_handovers ? `${formatNumber(kept.cash_handovers)} cash hand-over${kept.cash_handovers === 1 ? "" : "s"}` : null,
    kept.delivery_photos ? `${formatNumber(kept.delivery_photos)} delivery photo${kept.delivery_photos === 1 ? "" : "s"}` : null,
    kept.ratings ? `${formatNumber(kept.ratings)} rating${kept.ratings === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  return (
    <div className="space-y-1.5 text-xs text-ink-3">
      <p>Sign-in and personal data erased{r.processed_at ? ` ${formatDateTime(r.processed_at)}` : ""}{r.processed_by_name ? ` by ${r.processed_by_name}` : ""}. Kept: {facts.length ? facts.join(", ") : "no delivery or money records existed"}.</p>
      {left.length ? (
        <div className="rounded-lg border border-warning/40 bg-warning-50 px-3 py-2 text-ink-2">
          <p className="flex items-center gap-1.5 font-semibold text-warning"><FileWarning className="h-3.5 w-3.5 shrink-0" aria-hidden />{left.length} file{left.length === 1 ? " was" : "s were"} not removed</p>
          <p className="mt-1">Remove by hand in Supabase Storage, or try again:</p>
          <ul className="mt-1 space-y-0.5">{left.map((f) => <li key={`${f.bucket}/${f.path}`} className="break-all font-mono text-[11px]">{f.bucket}/{f.path}</li>)}</ul>
          <Button size="xs" variant="outline" className="mt-2" onClick={onRetry} loading={busy}>Try again</Button>
        </div>
      ) : null}
    </div>
  );
}

function DialogError({ error }: { error: string | null }) { return error ? <Alert tone="danger">{error}</Alert> : null; }

function MatchDialog({ r, riders, busy, onClose, onSubmit }: { r: RiderDeletionRequest; riders: RiderDeletionOverview["riders"]; busy: boolean; onClose: () => void; onSubmit: (partnerId: string) => Promise<string | null> }) {
  const [partnerId, setPartnerId] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title="Match to a rider" description={`The form matched no delivery partner${r.contact_masked ? ` for ${r.contact_masked}` : ""}. Choose the rider only if you know the request is about them.`}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!partnerId} onClick={async () => setError(await onSubmit(partnerId))}>Match</Button></div>}>
      <div className="space-y-3">
        <DialogError error={error} />
        <Select label="Delivery partner" value={partnerId} onChange={(e) => setPartnerId(e.target.value)} placeholder="Choose a rider"
          options={riders.map((x) => ({ value: x.id, label: `${x.name ?? "Unnamed rider"}${x.phone ? ` · ${x.phone}` : ""}${x.status !== "active" ? ` · ${x.status}` : ""}` }))} />
        <p className="text-xs text-ink-3">Matching deletes nothing. The next step is to confirm with the rider on the number on their record.</p>
      </div>
    </Modal>
  );
}

const METHOD_OPTIONS: { value: RiderDeletionVerifyMethod; label: string }[] = [
  { value: "call_registered_number", label: "I called the number on the rider record" },
  { value: "in_person", label: "I met the rider in person" },
];

function VerifyDialog({ r, busy, onClose, onSubmit }: { r: RiderDeletionRequest; busy: boolean; onClose: () => void; onSubmit: (method: RiderDeletionVerifyMethod, note: string) => Promise<string | null> }) {
  const [method, setMethod] = React.useState<RiderDeletionVerifyMethod>(r.partner?.phone ? "call_registered_number" : "in_person");
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const short = note.trim().length < 10;
  return (
    <Modal open onClose={onClose} title="Verify identity" description="Confirm that the request really comes from this rider. Anyone can type a name and a number into the public form."
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={short} onClick={async () => setError(await onSubmit(method, note))}>Mark as verified</Button></div>}>
      <div className="space-y-3">
        <DialogError error={error} />
        <div className="rounded-lg border border-line bg-surface px-3 py-2 text-sm">
          <p className="font-semibold text-ink">{r.partner?.name ?? "Rider"}</p>
          {r.partner?.phone ? <p><a href={`tel:${r.partner.phone}`} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"><PhoneCall className="h-3.5 w-3.5" aria-hidden />{r.partner.phone}</a> <span className="text-xs text-ink-3">number on the rider record</span></p> : <p className="text-xs text-ink-3">No mobile number on record: confirm in person.</p>}
          {r.typed_matches_registered === false ? <p className="mt-1 text-xs font-medium text-warning">The contact typed in the form is different from the one on record. Do not use the typed one to confirm.</p> : null}
        </div>
        <Select label="How did you confirm it?" value={method} onChange={(e) => setMethod(e.target.value as RiderDeletionVerifyMethod)} options={METHOD_OPTIONS.filter((m) => m.value !== "call_registered_number" || Boolean(r.partner?.phone))} />
        <Textarea label="What was said" required rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} hint="At least 10 characters. For example: called at 4 pm, he confirmed he wants the account deleted. Kept until the deletion is done." />
        <p className="text-xs text-ink-3">Verifying deletes nothing.</p>
      </div>
    </Modal>
  );
}

function RejectDialog({ r, busy, onClose, onSubmit }: { r: RiderDeletionRequest; busy: boolean; onClose: () => void; onSubmit: (reason: string) => Promise<string | null> }) {
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title="Reject this request" description="The request is closed and nothing is deleted. The rider can ask again."
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} disabled={reason.trim().length < 10} onClick={async () => setError(await onSubmit(reason))}>Reject request</Button></div>}>
      <div className="space-y-3">
        <DialogError error={error} />
        <Textarea label="Reason" required rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} hint="At least 10 characters. For example: could not reach the rider on the registered number; not sent by the rider." />
        <p className="text-xs text-ink-3">{r.verified_via === "app_session" ? "This request was made from the rider's own sign-in, so the rider is told it was closed and sees this reason in the app." : "A request from the public page may not have been sent by the rider, so the rider is not messaged."}</p>
      </div>
    </Modal>
  );
}

function DeleteDialog({ r, busy, onClose, onSubmit }: { r: RiderDeletionRequest; busy: boolean; onClose: () => void; onSubmit: () => Promise<string | null> }) {
  const name = (r.partner?.name ?? "").trim();
  const [typed, setTyped] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const keep = r.plan?.keep ?? {};
  const remove = r.plan?.remove ?? {};
  const match = name ? typed.trim().toLowerCase() === name.toLowerCase() : typed.trim().toUpperCase() === "DELETE";
  const n = (v: number | undefined, one: string, many: string) => `${formatNumber(v ?? 0)} ${(v ?? 0) === 1 ? one : many}`;
  return (
    <Modal open onClose={onClose} size="lg" title={`Delete ${name || "this rider"}'s account`} description="This cannot be undone. The sign-in and the personal data are erased; the records the shop must keep stay, with no name on them."
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} disabled={!match} onClick={async () => setError(await onSubmit())}><Trash2 className="h-4 w-4" aria-hidden /> Delete account for good</Button></div>}>
      <div className="space-y-4 text-sm">
        <DialogError error={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <section aria-labelledby={`del-${r.id}`}>
            <h3 id={`del-${r.id}`} className="font-semibold text-ink">Deleted</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-ink-2">
              <li>The sign-in: email, password, every signed-in session. It can never be used again.</li>
              <li>Name, mobile number, email address, photo, app settings.</li>
              <li>Vehicle number, licence number, Aadhaar last four digits, emergency contact, last position.</li>
              <li>{n(remove.gps_points, "saved location point", "saved location points")}.</li>
              <li>{n(remove.notifications, "notification", "notifications")}, {n(remove.push_subscriptions, "alert registration", "alert registrations")}{remove.addresses ? `, ${n(remove.addresses, "saved address", "saved addresses")}` : ""}.</li>
              <li>{n(remove.applications, "application form", "application forms")}.</li>
            </ul>
          </section>
          <section aria-labelledby={`keep-${r.id}`}>
            <h3 id={`keep-${r.id}`} className="font-semibold text-ink">Kept, under &ldquo;Deleted rider&rdquo;</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-ink-2">
              <li>{n(keep.assignments, "delivery record", "delivery records")} with their times.</li>
              <li>{n(keep.earnings, "earning", "earnings")} and {n(keep.payouts, "payout", "payouts")}.</li>
              <li>{n(keep.cash_collections, "cash collection", "cash collections")} and {n(keep.cash_handovers, "hand-over", "hand-overs")}.</li>
              <li>{n(keep.delivery_photos, "delivery photo", "delivery photos")} and {n(keep.ratings, "customer rating", "customer ratings")}.</li>
              <li>The audit trail, with the personal details taken out.</li>
            </ul>
          </section>
        </div>
        <Input label={name ? `Type the rider's name to confirm: ${name}` : "Type DELETE to confirm"} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
      </div>
    </Modal>
  );
}
