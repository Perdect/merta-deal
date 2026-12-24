"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { Panel } from "@/components/admin/kit";
import { DeliveryPhotoButton } from "@/components/shared/delivery-photo";
import { useDeliveryProof } from "@/lib/delivery-proof";
import { waiveDeliveryProofAction } from "@/lib/actions/admin";
import { formatDateTime } from "@/lib/utils";

/**
 * Photo proof of delivery on the admin order page (0074): the rider's photo (opened through a five-minute
 * signed link), earlier photos that were retaken, and any staff exception with its reason. While the order
 * is out for delivery with no photo yet, an admin can allow that one delivery without it; the customer's
 * code is still needed. Renders nothing before the migration, and nothing for an order that never reached
 * a rider unless there is something to show.
 */
export function DeliveryProofPanel({ orderId, status, required }: { orderId: string; status: string; required: boolean }) {
  const router = useRouter();
  const { read, reload, open } = useDeliveryProof(orderId);
  const [asking, setAsking] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  if (read.state !== "on") return null;
  const out = status === "out_for_delivery";
  const { photo, waiver, rows } = read;
  const older = rows.filter((r) => r.kind === "photo" && !r.current);
  if (!photo && !waiver && !older.length && !out) return null;

  const waive = async () => {
    setBusy(true); setProblem(null);
    const r = await waiveDeliveryProofAction(orderId, reason);
    setBusy(false);
    if (!r.ok) { setProblem(r.error); return; }
    toast.success("Allowed without a photo", "The rider can now complete this delivery with the customer's code.");
    setAsking(false); setReason("");
    await reload(); router.refresh();
  };

  return (
    <Panel title="Delivery photo" description={required ? "The rider must take a photo of the delivered order before completing it." : "Optional for riders right now (setting: delivery photo required)."}>
      {photo ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink"><span className="font-semibold">Photo taken</span> · {formatDateTime(photo.created_at)}</p>
          <DeliveryPhotoButton takenAt={photo.created_at} open={() => open(photo.id)} />
        </div>
      ) : waiver ? null : (
        <p className="text-sm text-ink-2">{out ? "No photo yet." : "No photo was taken for this order."}</p>
      )}
      {waiver ? (
        <p className="mt-2 rounded-lg bg-warning-50 px-3 py-2.5 text-sm text-ink"><span className="font-semibold">Allowed without a photo</span> · {formatDateTime(waiver.created_at)}<span className="mt-0.5 block text-ink-2">Reason: {waiver.reason}</span></p>
      ) : null}
      {older.length ? (
        <ul className="mt-3 space-y-1.5 border-t border-line pt-3">
          {older.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
              <span>Earlier photo, taken again · {formatDateTime(r.created_at)}</span>
              <DeliveryPhotoButton takenAt={r.created_at} open={() => open(r.id)} label="View" className="min-h-9 px-2.5 text-xs" />
            </li>
          ))}
        </ul>
      ) : null}
      {out && required && !photo && !waiver ? (
        asking ? (
          <div className="mt-3 border-t border-line pt-3">
            <Textarea label="Why can this delivery be completed without a photo?" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} error={problem ?? undefined} hint="Kept on the order's record with your name. The customer's code is still needed." />
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button size="sm" onClick={waive} loading={busy} disabled={busy || reason.trim().length < 10}>Allow without photo</Button>
              <Button size="sm" variant="ghost" onClick={() => { setAsking(false); setProblem(null); }} disabled={busy}>Cancel</Button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className="tap mt-3 min-h-11 text-sm font-semibold text-brand-700 underline underline-offset-4">The rider can&apos;t take a photo? Allow this delivery without one</button>
        )
      ) : null}
    </Panel>
  );
}
