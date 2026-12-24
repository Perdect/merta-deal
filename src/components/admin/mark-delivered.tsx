"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea, Checkbox } from "@/components/ui/input";
import { Modal } from "@/components/ui/overlay";
import { Alert } from "@/components/ui/states";
import { toast } from "@/components/ui/toast";
import { adminMarkDeliveredAction } from "@/lib/actions/admin-delivery";
import { cn, formatINR } from "@/lib/utils";

/** Ways a packed order reaches the customer without a rider completing it in the app. The sentence goes into the audit log. */
const HOW = [
  { id: "self", label: "We delivered it ourselves", text: "Delivered by Merta Deal staff directly to the customer. " },
  { id: "pickup", label: "Customer collected it", text: "The customer collected the order from the shop. " },
  { id: "rider", label: "A rider handed it over", text: "A rider handed the order to the customer outside the app. " },
  { id: "other", label: "Other", text: "" },
] as const;
type HowId = (typeof HOW)[number]["id"];

/**
 * "Mark delivered" for a packed order that no rider holds (0080, `admin_mark_delivered`). Staff say how it
 * reached the customer and, for cash on delivery, confirm the shop has the money and how it came. The
 * database refuses everything else (not packed, a rider on it, an unpaid online order) and writes the audit row.
 * Shown only for a packed order with no accepted or collected delivery; a collected order keeps
 * "Complete without OTP".
 */
export function MarkDeliveredButton({ orderId, orderNumber, cod, total, disabled }: { orderId: string; orderNumber: string; /** Cash on delivery: the money has to be confirmed. */ cod: boolean; total: number; disabled?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [how, setHow] = React.useState<HowId | null>(null);
  const [reason, setReason] = React.useState("");
  const [paidBy, setPaidBy] = React.useState<"cash" | "upi">("cash");
  const [money, setMoney] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const sending = React.useRef(false);
  const needsMoney = cod && total > 0;

  const pick = (id: HowId) => {
    const prev = HOW.find((h) => h.id === how)?.text ?? "";
    const next = HOW.find((h) => h.id === id)!.text;
    setHow(id);
    // Swap the starter sentence; keep whatever was typed after it.
    setReason((cur) => next + (prev && cur.startsWith(prev) ? cur.slice(prev.length) : cur).trimStart());
  };
  const detail = reason.trim();
  const ready = detail.length >= 10 && (!needsMoney || money);
  const reset = () => { setHow(null); setReason(""); setPaidBy("cash"); setMoney(false); setError(null); };
  const close = () => { if (!busy) { setOpen(false); reset(); } };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending.current || !ready) return;
    sending.current = true; setBusy(true); setError(null);
    try {
      const r = await adminMarkDeliveredAction(orderId, detail, needsMoney && money, paidBy);
      if (!r.ok) { setError(r.error); return; }
      toast.success(r.data.already ? "Already delivered" : `Order ${orderNumber} marked delivered`, "Recorded in the audit log with your name.");
      setOpen(false); reset(); router.refresh();
    } catch {
      setError("That did not go through. Check your connection and try again.");
    } finally {
      sending.current = false; setBusy(false);
    }
  };

  return (
    <>
      <Button variant="outline" disabled={disabled} onClick={() => setOpen(true)}><PackageCheck className="h-4 w-4" /> Mark delivered</Button>
      <Modal open={open} onClose={close} title={`Mark ${orderNumber} delivered`} description="Use this only when the customer already has the order and no rider is completing it in the rider app.">
        <form onSubmit={submit} className="space-y-4">
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-ink">How did the order reach the customer?</legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {HOW.map((h) => (
                <label key={h.id} className={cn("flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm", how === h.id ? "border-brand-600 bg-brand-50 text-ink" : "border-line text-ink-2")}>
                  <input type="radio" name="delivered-how" value={h.id} checked={how === h.id} onChange={() => pick(h.id)} className="h-4 w-4 accent-brand-600" disabled={busy} />
                  {h.label}
                </label>
              ))}
            </div>
          </fieldset>

          <Textarea label="What happened (kept in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} disabled={busy}
            placeholder="e.g. Delivered by the owner at 6 pm, customer confirmed on the phone" hint={detail.length < 10 ? "At least 10 characters." : undefined} />

          {needsMoney ? (
            <fieldset className="rounded-lg border border-line p-3">
              <legend className="px-1 text-sm font-medium text-ink">Cash on delivery · {formatINR(total, { precise: true })}</legend>
              <div className="grid grid-cols-2 gap-1.5">
                {(["cash", "upi"] as const).map((m) => (
                  <label key={m} className={cn("flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm", paidBy === m ? "border-brand-600 bg-brand-50 text-ink" : "border-line text-ink-2")}>
                    <input type="radio" name="delivered-paid-by" value={m} checked={paidBy === m} onChange={() => setPaidBy(m)} className="h-4 w-4 accent-brand-600" disabled={busy} />
                    {m === "cash" ? "Paid in cash" : "Paid by UPI"}
                  </label>
                ))}
              </div>
              <Checkbox className="mt-3 items-start" checked={money} onChange={(e) => setMoney(e.target.checked)} disabled={busy}
                label={<span>The shop has received the full {formatINR(total, { precise: true })}{paidBy === "upi" ? " by UPI" : " in cash"}.</span>} />
              <p className="mt-1.5 text-xs text-ink-3">The money is recorded as received by the shop, not as cash a rider still has to hand over. If a rider is holding it, tick this only once it has reached you.</p>
            </fieldset>
          ) : cod ? null : (
            <p className="text-sm text-ink-2">This order was paid online. It can be marked delivered only if that payment is already confirmed.</p>
          )}

          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
            <li>The order closes as Delivered and the customer is told.</li>
            <li>The items leave stock for good.</li>
            <li>Any rider request still open for this order is closed.</li>
            <li>This cannot be undone from here.</li>
          </ul>

          {error ? <Alert tone="danger" title="Not marked delivered">{error}</Alert> : null}

          <div className="flex gap-2">
            <Button type="button" variant="outline" fullWidth disabled={busy} onClick={close}>Back</Button>
            <Button type="submit" fullWidth loading={busy} disabled={!ready || busy}>Mark delivered</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
