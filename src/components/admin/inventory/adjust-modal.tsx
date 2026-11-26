"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/overlay";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/states";
import { toast } from "@/components/ui/toast";
import { adjustStockAction } from "@/lib/actions/inventory";
import { STOCK_ADJUST_REASONS, type InventoryRow } from "@/lib/inventory";
import { formatNumber } from "@/lib/utils";

/**
 * Manual stock change: adjust_stock (through adjustStockAction) with a reason, so the passbook gets a
 * row with the balances before and after. Reserved stock is never changed here. `demo` (dev preview
 * only) keeps the dialog but never calls the action.
 */
export function AdjustModal({ row, onClose, demo }: { row: InventoryRow; onClose: () => void; demo?: boolean }) {
  const router = useRouter();
  const [dir, setDir] = React.useState<"add" | "remove">("add");
  const [qty, setQty] = React.useState("");
  const [reason, setReason] = React.useState<string>("restock");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const n = Math.floor(Number(qty) || 0);
  const after = dir === "add" ? row.available + n : row.available - n;
  const submit = async () => {
    if (demo) { setError("Preview only: nothing is saved here."); return; }
    if (n <= 0) { setError("Enter how many packs."); return; }
    if (after < 0) { setError(`Only ${row.available} available; you cannot remove ${n}.`); return; }
    setBusy(true); setError(null);
    const r = await adjustStockAction({ inventoryId: row.id, delta: dir === "add" ? n : -n, reason, note });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    toast.success("Stock updated", `${row.name}: ${r.data.available} available now. Recorded in the passbook.`);
    onClose(); router.refresh();
  };
  const reserved = row.reserved > 0 ? ` · ${formatNumber(row.reserved)} reserved for open orders · ${formatNumber(row.physical)} on the shelf` : "";
  return (
    <Modal open onClose={() => (busy ? undefined : onClose())} title={`Adjust stock · ${row.name}`}
      description={`${formatNumber(row.available)} available${reserved}. Reserved stock moves only with orders.`} size="md"
      footer={<div className="flex gap-2"><Button variant="outline" className="flex-1" disabled={busy} onClick={onClose}>Cancel</Button><Button className="flex-1" loading={busy} disabled={demo} onClick={submit}>Record change</Button></div>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Direction">
          {(["add", "remove"] as const).map((d) => (
            <button key={d} type="button" aria-pressed={dir === d} onClick={() => { setDir(d); setReason(d === "add" ? "restock" : "damage"); }} className={`h-11 rounded-lg border text-sm font-semibold ${dir === d ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-card text-ink-2"}`}>{d === "add" ? "Add stock" : "Remove stock"}</button>
          ))}
        </div>
        <Input label={dir === "add" ? "Packs received" : "Packs removed"} required inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, "").slice(0, 6))} hint={n > 0 ? `${row.available} → ${Math.max(after, 0)} available` : undefined} />
        <Select label="Reason" options={STOCK_ADJUST_REASONS.filter((r) => dir === "add" ? r.value !== "damage" : r.value !== "restock").map((r) => ({ value: r.value, label: r.label }))} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Textarea label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder="e.g. 2 tins dented in transit" />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {demo ? <Alert tone="info">Preview only: this dialog does not save anything.</Alert> : null}
        <p className="text-xs text-ink-3">Every change is written to the inventory passbook with who made it and the balances before and after. Nothing is overwritten.</p>
      </form>
    </Modal>
  );
}
