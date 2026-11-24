"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { History, Info, Receipt } from "lucide-react";
import { CollapsibleSection } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/overlay";
import { toast } from "@/components/ui/toast";
import { resolveOrderReviewAction } from "@/lib/actions/admin";
import { confirmUpiOrderPaymentAction } from "@/lib/actions/upi";
import { formatINR, timeAgo } from "@/lib/utils";

const FOLD_ICON = { bill: Receipt, timeline: History, more: Info } as const;

/**
 * A section of the order panel that starts shut (bill breakdown, timeline, less-used details). The
 * icon is named, not passed: the panel is a Server Component and a component cannot cross to the client.
 */
export function Fold({ id, title, summary, icon, defaultOpen = false, children }: { id: string; title: string; summary?: React.ReactNode; icon?: keyof typeof FOLD_ICON; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(defaultOpen);
  return <CollapsibleSection id={id} title={title} summary={summary} icon={icon ? FOLD_ICON[icon] : undefined} open={open} onOpenChange={setOpen} className="shadow-none">{children}</CollapsibleSection>;
}

/**
 * The UPI check, inside the order panel: the same `admin_confirm_upi_payment` call as Admin → Payments.
 * Received (with the bank reference) marks it paid and confirms the order; Not received keeps it
 * waiting and tells the customer. Neither is offered unless a UPI payment is really waiting.
 */
export function UpiConfirmInline({ orderId, orderNumber, amount, claimedAt, reference, checkedAt }: { orderId: string; orderNumber: string; amount: number; claimedAt: string | null; reference: string | null; checkedAt: string | null }) {
  const router = useRouter();
  const [ref, setRef] = React.useState(reference ?? "");
  const [busy, setBusy] = React.useState<"yes" | "no" | null>(null);
  const act = async (received: boolean) => {
    if (busy) return;
    setBusy(received ? "yes" : "no");
    try {
      const r = await confirmUpiOrderPaymentAction(orderId, received, ref);
      if (!r.ok) { toast.error("Not saved", r.error); return; }
      toast.success(received ? `Order ${orderNumber} confirmed` : "Marked as not received", received ? "Pack it, then tap Packed to call a rider." : "The customer has been told to pay or switch to cash.");
      router.refresh();
    } finally { setBusy(null); }
  };
  return (
    <section aria-label="UPI payment to confirm" className="rounded-xl border border-warning/40 bg-warning-50 px-3 py-3">
      <p className="text-sm font-semibold text-ink">UPI payment of {formatINR(amount, { precise: true })} to confirm</p>
      <p className="mt-0.5 text-xs text-ink-2">
        {claimedAt ? <>The customer said they paid {timeAgo(claimedAt)}{reference ? ` · reference ${reference}` : ""}.</> : "The customer has not said they paid yet."}
        {checkedAt ? ` You checked ${timeAgo(checkedAt)} and did not find it.` : ""} Look for it in your bank before marking it received.
      </p>
      <div className="mt-2.5 flex flex-wrap items-end gap-2">
        <Input label="UPI reference from your bank" value={ref} onChange={(e) => setRef(e.target.value.slice(0, 40))} maxLength={40} wrapperClassName="min-w-0 flex-1 basis-48" inputMode="text" autoComplete="off" />
        <Button size="sm" className="pointer-coarse:h-11" loading={busy === "yes"} disabled={busy !== null || ref.trim().length < 4} onClick={() => act(true)}>Received · confirm order</Button>
        <Button size="sm" variant="outline" className="pointer-coarse:h-11" loading={busy === "no"} disabled={busy !== null} onClick={() => act(false)}>Not received</Button>
      </div>
    </section>
  );
}

/** "Keep it open": the admin has looked at a flagged order and decided it should carry on. Recorded with their note. */
export function KeepOpenButton({ orderId, orderNumber, compact }: { orderId: string; orderNumber: string; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    const r = await resolveOrderReviewAction(orderId, note);
    setBusy(false);
    if (!r.ok) { toast.error("Not saved", r.error); return; }
    toast.success(r.data.already ? "Already cleared" : `Order ${orderNumber} kept open`, r.data.already ? undefined : "The flag is cleared and your decision is recorded.");
    setOpen(false); router.refresh();
  };
  return (
    <>
      <Button variant="outline" size={compact ? "sm" : "md"} onClick={() => setOpen(true)}>Keep open · clear flag</Button>
      <Modal open={open} onClose={() => (busy ? undefined : setOpen(false))} title="Keep this order open?" size="sm"
        footer={<div className="flex gap-2"><Button variant="outline" fullWidth disabled={busy} onClick={() => setOpen(false)}>Back</Button><Button fullWidth loading={busy} onClick={save}>Keep open</Button></div>}>
        <p className="mb-3 text-sm text-ink-2">The &ldquo;needs a decision&rdquo; flag is removed and the order carries on as it is. Nothing is cancelled, refunded or sent to the customer. It is flagged again only if it passes another deadline.</p>
        <Textarea label="Why (optional, kept in the record)" value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} placeholder="e.g. Customer asked us to deliver in the evening" />
      </Modal>
    </>
  );
}
