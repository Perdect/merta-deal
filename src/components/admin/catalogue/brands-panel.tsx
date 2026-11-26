"use client";
import * as React from "react";
import Link from "next/link";
import { Check, ExternalLink, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { Modal } from "@/components/ui/overlay";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { saveBrandAction, deleteBrandAction } from "@/lib/actions/admin";
import { renameBrandAction, brandUsageAction } from "@/lib/actions/admin-catalogue";
import { cn } from "@/lib/utils";

export type BrandItem = { id: string; name: string };

const field = "h-11 w-full rounded-sm border border-line-2 bg-card px-3 text-base text-ink placeholder:text-ink-4 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100 sm:text-[15px]";
const iconBtn = "tap flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-600 pointer-coarse:h-11 pointer-coarse:w-11";
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Brands without leaving the product page: search, add, rename, delete. A rename changes the name only
 * (the brand's web address and logo stay); a delete first says how many products use the brand, because
 * those products become unbranded (they are never deleted). Logos stay on Catalogue → Brands.
 * Every change goes through the same admin actions as the Brands page and reports the server's answer.
 */
export function BrandsPanel({ open, onClose, brands, onChange }: {
  open: boolean; onClose: () => void; brands: BrandItem[];
  /** The list after a change, and what changed, so the product form can follow (select a new brand, drop a deleted one). */
  onChange: (next: BrandItem[], change: { kind: "add" | "rename" | "delete"; id: string }) => void;
}) {
  const [q, setQ] = React.useState("");
  const [adding, setAdding] = React.useState("");
  const [editing, setEditing] = React.useState<{ id: string; name: string } | null>(null);
  const [confirm, setConfirm] = React.useState<{ id: string; products: number | null } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const shown = React.useMemo(() => { const f = fold(q); return f ? brands.filter((b) => fold(b.name).includes(f)) : brands; }, [brands, q]);
  const exists = (name: string, except?: string) => brands.some((b) => b.id !== except && fold(b.name) === fold(name));

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = adding.trim();
    if (!name || busy) return;
    if (exists(name)) { toast.error("That brand already exists", "Search for it in the list."); return; }
    setBusy("add");
    const r = await saveBrandAction(null, { name, is_active: true });
    setBusy(null);
    if (!r.ok) { toast.error("Couldn't add the brand", r.error); return; }
    const next = [...brands, { id: r.data.id, name }].sort((a, b) => a.name.localeCompare(b.name));
    onChange(next, { kind: "add", id: r.data.id });
    setAdding(""); toast.success(`Added ${name}`);
  };

  const rename = async () => {
    if (!editing || busy) return;
    const name = editing.name.trim();
    const old = brands.find((b) => b.id === editing.id);
    if (!name || name === old?.name) { setEditing(null); return; }
    if (exists(name, editing.id)) { toast.error("Another brand already has that name"); return; }
    setBusy(editing.id);
    const r = await renameBrandAction(editing.id, name);
    setBusy(null);
    if (!r.ok) { toast.error("Couldn't rename the brand", r.error); return; }
    onChange(brands.map((b) => (b.id === r.data.id ? { ...b, name: r.data.name } : b)).sort((a, b) => a.name.localeCompare(b.name)), { kind: "rename", id: r.data.id });
    setEditing(null); toast.success(`Renamed to ${r.data.name}`);
  };

  const askDelete = async (id: string) => {
    setConfirm({ id, products: null });
    const r = await brandUsageAction(id);
    setConfirm((c) => (c?.id === id ? { id, products: r.ok ? r.data.products : -1 } : c));
  };
  const remove = async () => {
    if (!confirm || busy) return;
    const brand = brands.find((b) => b.id === confirm.id);
    setBusy(confirm.id);
    const r = await deleteBrandAction(confirm.id);
    setBusy(null);
    if (!r.ok) { toast.error("Couldn't delete the brand", r.error); return; }
    onChange(brands.filter((b) => b.id !== confirm.id), { kind: "delete", id: confirm.id });
    setConfirm(null); toast.success(`Deleted ${brand?.name ?? "the brand"}`);
  };

  return (
    <Modal open={open} onClose={() => (busy ? undefined : onClose())} title="Brands" description="Add, rename or delete brands. Changes apply to every product straight away." size="md"
      footer={<div className="flex items-center justify-between gap-2"><Link href="/admin/brands" target="_blank" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">Logos and more on the Brands page<ExternalLink className="h-3.5 w-3.5" aria-hidden /><span className="sr-only">(opens in a new tab)</span></Link><Button variant="outline" onClick={onClose} disabled={busy !== null}>Done</Button></div>}>
      <form onSubmit={add} className="flex gap-2">
        <label htmlFor="bp-new" className="sr-only">New brand name</label>
        <input id="bp-new" value={adding} onChange={(e) => setAdding(e.target.value)} maxLength={80} placeholder="New brand name" className={field} autoComplete="off" />
        <Button type="submit" loading={busy === "add"} disabled={!adding.trim()} className="h-11 shrink-0"><Plus className="h-4 w-4" aria-hidden />Add</Button>
      </form>

      <div className="relative mt-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-4" aria-hidden />
        <label htmlFor="bp-search" className="sr-only">Search brands</label>
        <input id="bp-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${brands.length} brands`} className={cn(field, "pl-9")} autoComplete="off" />
      </div>

      <ul className="mt-3 max-h-[46dvh] divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line" aria-label="Brands">
        {shown.length ? shown.map((b) => {
          const isEditing = editing?.id === b.id;
          const isConfirm = confirm?.id === b.id;
          return (
            <li key={b.id} className={cn("px-3 py-2", isConfirm && "bg-danger-50")}>
              {isEditing ? (
                <form onSubmit={(e) => { e.preventDefault(); void rename(); }} className="flex items-center gap-2">
                  <label htmlFor={`bp-edit-${b.id}`} className="sr-only">Brand name</label>
                  <input id={`bp-edit-${b.id}`} value={editing.name} onChange={(e) => setEditing({ id: b.id, name: e.target.value })} maxLength={80} autoFocus className={field}
                    onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setEditing(null); } }} />
                  <button type="submit" aria-label={`Save the new name for ${b.name}`} disabled={busy === b.id} className={cn(iconBtn, "text-brand-700")}><Check className="h-4 w-4" aria-hidden /></button>
                  <button type="button" aria-label="Cancel renaming" onClick={() => setEditing(null)} className={iconBtn}><X className="h-4 w-4" aria-hidden /></button>
                </form>
              ) : isConfirm ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 text-sm text-ink">
                    Delete <b>{b.name}</b>?{" "}
                    <span className="text-ink-2">{confirm.products == null ? "Checking its products…" : confirm.products < 0 ? "Its products could not be counted; any using it become unbranded." : confirm.products === 0 ? "No product uses it." : `${confirm.products} ${confirm.products === 1 ? "product uses" : "products use"} it and will become unbranded.`}</span>
                  </p>
                  <Button size="sm" variant="outline" onClick={() => setConfirm(null)} disabled={busy === b.id}>Keep</Button>
                  <Button size="sm" className="bg-danger hover:bg-danger/90" loading={busy === b.id} disabled={confirm.products == null} onClick={() => void remove()}>Delete</Button>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate text-[15px] text-ink">{b.name}</span>
                  <button type="button" aria-label={`Rename ${b.name}`} onClick={() => { setConfirm(null); setEditing({ id: b.id, name: b.name }); }} className={iconBtn}><Pencil className="h-4 w-4" aria-hidden /></button>
                  <button type="button" aria-label={`Delete ${b.name}`} onClick={() => { setEditing(null); void askDelete(b.id); }} className={cn(iconBtn, "hover:bg-danger-50 hover:text-danger")}><Trash2 className="h-4 w-4" aria-hidden /></button>
                </div>
              )}
            </li>
          );
        }) : <li className="px-3 py-4 text-sm text-ink-3">{q ? "No brand by that name. Add it above." : "No brands yet. Add one above."}</li>}
      </ul>
    </Modal>
  );
}
