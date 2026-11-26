"use client";
import * as React from "react";
import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { describedBy, fieldBase, FieldNote, Req } from "./input";

/**
 * A picker you can type into: the same label, field and note as `Select`, but the list filters as you
 * type (any part of the name, ignoring case and accents), so a long list such as the brands is quick to
 * use. ARIA combobox pattern: the field is the combobox, the list a listbox; Up/Down move, Enter picks,
 * Escape closes (a second Escape clears what was typed), Tab leaves without changing the value.
 * `placeholder` is also the empty choice ("No brand / unbranded") when `allowEmpty` is on.
 */
export type ComboOption = { value: string; label: string };

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function Combobox({ id, label, hint, error, options, value, onChange, placeholder = "Select…", allowEmpty = false, required, disabled, emptyText = "No match", className, onCreate, createLabel = (q) => `Add “${q}”`, labelAction }: {
  id?: string; label?: string; hint?: string; error?: string;
  options: ComboOption[]; value: string | null; onChange: (value: string | null) => void;
  placeholder?: string; allowEmpty?: boolean; required?: boolean; disabled?: boolean; emptyText?: string; className?: string;
  /** Offer to create what was typed when nothing has exactly that name; resolve with the new value, or null if it failed. */
  onCreate?: (label: string) => Promise<string | null>;
  createLabel?: (typed: string) => string;
  /** A small control beside the label (e.g. "Manage brands"). */
  labelAction?: React.ReactNode;
}) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const listId = `${inputId}-list`;
  const selected = options.find((o) => o.value === value) ?? null;
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLUListElement>(null);

  const q = fold(query.trim());
  const matches = React.useMemo(() => {
    const list = q ? options.filter((o) => fold(o.label).includes(q)) : options;
    // Names that start with what was typed come first.
    return q ? [...list].sort((a, b) => Number(!fold(a.label).startsWith(q)) - Number(!fold(b.label).startsWith(q))) : list;
  }, [options, q]);
  const [creating, setCreating] = React.useState(false);
  const typed = query.trim();
  const canCreate = Boolean(onCreate && typed && !options.some((o) => fold(o.label) === q));
  const CREATE = "__create__";
  const rows: (ComboOption | { value: string; label: string; empty?: true; create?: true })[] = [
    ...(allowEmpty && !q ? [{ value: "", label: placeholder, empty: true as const }] : []),
    ...matches,
    ...(canCreate ? [{ value: CREATE, label: createLabel(typed), create: true as const }] : []),
  ];

  const close = React.useCallback(() => { setOpen(false); setQuery(""); }, []);
  /** Back to the field after a choice (by id, so click handlers stay free of refs). */
  const refocus = () => document.getElementById(inputId)?.focus();
  const pick = async (v: string) => {
    if (v === CREATE) {
      if (!onCreate || creating) return;
      setCreating(true);
      const made = await onCreate(typed);
      setCreating(false);
      if (made) { onChange(made); close(); refocus(); }
      return;
    }
    onChange(v || null); close(); refocus();
  };
  const openList = () => { if (disabled) return; setOpen(true); setActive(Math.max(0, rows.findIndex((r) => r.value === (value ?? "")))); };

  // Close on a tap or click outside.
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!wrapRef.current?.contains(e.target as Node)) close(); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close]);
  // Keep the highlighted row in view.
  React.useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (!open) openList(); else setActive((i) => Math.min(rows.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (!open) openList(); else setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { if (open && rows[active]) { e.preventDefault(); void pick(rows[active].value); } }
    else if (e.key === "Escape") { if (open) { e.preventDefault(); if (query) setQuery(""); else close(); } }
    else if (e.key === "Tab") close();
  };

  const activeId = open && rows[active] ? `${inputId}-opt-${active}` : undefined;
  return (
    <div ref={wrapRef} className={cn("relative space-y-1.5", className)}>
      {label || labelAction ? (
        <div className="flex items-baseline justify-between gap-2">
          {label ? <label htmlFor={inputId} className="block text-sm font-medium text-ink-2">{label}<Req on={required} /></label> : <span />}
          {labelAction}
        </div>
      ) : null}
      <div className="relative">
        <Search className={cn("pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-4 transition-opacity", open ? "opacity-100" : "opacity-0")} aria-hidden />
        <input ref={inputRef} id={inputId} type="text" role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={activeId}
          aria-invalid={Boolean(error)} aria-describedby={describedBy(inputId, error, hint)} autoComplete="off" spellCheck={false} disabled={disabled} required={required}
          value={open ? query : selected?.label ?? ""} placeholder={open ? (selected ? `Search… (now ${selected.label})` : "Type to search") : placeholder}
          onFocus={openList} onClick={() => { if (!open) openList(); }} onKeyDown={onKeyDown}
          onChange={(e) => { setQuery(e.target.value); setActive(0); if (!open) setOpen(true); }}
          className={cn(fieldBase, "h-11 pr-16", open ? "pl-9" : "", !open && !selected && "text-ink-4")} />
        <span className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
          {allowEmpty && selected && !disabled ? (
            <button type="button" aria-label={`Clear ${label ?? "choice"}`} onClick={() => pick("")} className="tap flex h-8 w-8 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink pointer-coarse:h-10 pointer-coarse:w-10"><X className="h-4 w-4" aria-hidden /></button>
          ) : null}
          <ChevronDown className={cn("mr-1.5 h-4 w-4 text-ink-3 transition-transform", open && "rotate-180")} aria-hidden />
        </span>
      </div>
      {open ? (
        <ul ref={listRef} id={listId} role="listbox" aria-label={label ?? "Options"}
          className="absolute inset-x-0 top-full z-40 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-line bg-card py-1 shadow-float">
          {rows.length ? rows.map((o, i) => {
            const isSel = (value ?? "") === o.value;
            return (
              <li key={o.value || "__empty"} id={`${inputId}-opt-${i}`} data-i={i} role="option" aria-selected={isSel}
                onPointerDown={(e) => e.preventDefault()} onClick={() => void pick(o.value)} onPointerMove={() => setActive(i)} aria-disabled={"create" in o && creating ? true : undefined}
                className={cn("flex min-h-10 cursor-pointer items-center gap-2 px-3 text-base sm:text-[15px] pointer-coarse:min-h-11", i === active ? "bg-brand-50 text-brand-800" : "text-ink", "empty" in o && "text-ink-3", "create" in o && "border-t border-line font-semibold text-brand-700")}>
                {"create" in o ? <Plus className="h-4 w-4 shrink-0" aria-hidden /> : <Check className={cn("h-4 w-4 shrink-0 text-brand-600", isSel ? "opacity-100" : "opacity-0")} aria-hidden />}
                <span className="min-w-0 flex-1 truncate">{"create" in o && creating ? "Adding…" : o.label}</span>
              </li>
            );
          }) : <li className="px-3 py-3 text-sm text-ink-3" role="presentation">{emptyText}</li>}
        </ul>
      ) : null}
      <span className="sr-only" aria-live="polite">{open ? `${matches.length} ${matches.length === 1 ? "match" : "matches"}` : ""}</span>
      <FieldNote id={inputId} error={error} hint={hint} />
    </div>
  );
}
