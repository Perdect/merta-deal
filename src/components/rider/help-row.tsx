"use client";
import * as React from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** A titled group of secondary actions: one soft card with a row per action, instead of loose text links. */
export function HelpGroup({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={className}>
      <p className="px-1 text-[13px] font-bold uppercase tracking-wide text-ink-3">{title}</p>
      <div className="mt-1.5 divide-y divide-line overflow-hidden rounded-[20px] bg-surface-2">{children}</div>
    </section>
  );
}

/** One action in a `HelpGroup`: icon, label, chevron; a full-width 56 px target. */
export function HelpRow({ icon: Icon, tone = "plain", children, className, ...rest }: { icon: LucideIcon; tone?: "plain" | "brand" | "danger" } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={cn("flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left select-none active:bg-line/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50", className)}>
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card shadow-sm", tone === "brand" ? "text-brand-700" : tone === "danger" ? "text-danger" : "text-ink-2")} aria-hidden><Icon className="h-[18px] w-[18px]" /></span>
      <span className="min-w-0 flex-1 text-[15px] font-bold leading-snug text-ink">{children}</span>
      <ChevronRight className="h-5 w-5 shrink-0 text-ink-4" aria-hidden />
    </button>
  );
}
