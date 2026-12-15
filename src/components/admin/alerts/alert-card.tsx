"use client";
import * as React from "react";
import Link from "next/link";
import { BellRing, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Volume2, VolumeX, type LucideIcon } from "lucide-react";
import { SoundChip } from "@/components/alerts/alert-setup";
import type { useRinger } from "@/lib/alerts/use-ringer";
import { cn } from "@/lib/utils";

export type RingerView = { sound: ReturnType<typeof useRinger>["sound"]; leader: boolean; muted: boolean; unlock: () => Promise<boolean>; claim: () => void };

/** Bottom corner of every admin screen: the order popup and the service request popup stack here and never cover each other. */
export function AlertDock({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-3 z-[65] mx-auto flex max-w-md flex-col items-end gap-2 *:pointer-events-auto sm:inset-x-auto sm:right-6 sm:w-[380px]" style={{ bottom: "calc(var(--admin-bottom-nav, 0px) + var(--safe-bottom) + 12px)" }}>
      {children}
    </div>
  );
}

/** The minimised popup. */
export function AlertPill({ live, icon: Icon = BellRing, label, ariaLabel, onOpen }: { live: boolean; icon?: LucideIcon; label: string; ariaLabel: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} aria-label={ariaLabel}
      className="flex h-12 items-center gap-2 rounded-full bg-brand-600 pl-3 pr-4 text-sm font-bold text-white shadow-float animate-pop focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
      <span className="relative flex h-6 w-6 items-center justify-center"><span className={cn("absolute inset-0 rounded-full bg-white/30", live && "animate-ping")} /><Icon className="relative h-4 w-4" aria-hidden /></span>
      {label}
    </button>
  );
}

const iconButton = "tap flex h-9 w-9 items-center justify-center rounded-lg";

/**
 * The frame every ringing alert shares: icon, title and facts, the small controls (open, sound, minimise),
 * the "sound is off" strip, the main action and, with several waiting, previous / next.
 */
export function AlertCard({ id, kind, icon: Icon = BellRing, title, children, ringing, ringer, muted, onMute, onMinimise, open, error, actions, pager }: {
  /** Unique prefix for the ids the dialog is labelled by. */ id: string; /** "order" | "request": used in the control labels. */ kind: string; icon?: LucideIcon;
  title: React.ReactNode; children: React.ReactNode; ringing: boolean; ringer: RingerView; muted: boolean; onMute: () => void; onMinimise: () => void;
  open?: { href: string; onClick: () => void } | null; error: string | null; actions: React.ReactNode;
  pager?: { href: string; label: string; step: (by: 1 | -1) => void } | null;
}) {
  return (
    <div role="alertdialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`} className="w-full">
      <div className={cn("overflow-hidden rounded-2xl border bg-card shadow-float animate-slide-up", ringing ? "border-brand-500 ring-4 ring-brand-500/15" : "border-line-2")}>
        <div className="flex items-start gap-3 p-3">
          <span className="relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white">
            {ringing ? <span className="absolute inset-0 rounded-xl bg-brand-500 animate-ping [animation-duration:1.6s]" aria-hidden /> : null}
            <Icon className="relative h-5 w-5" aria-hidden />
          </span>
          <div id={`${id}-body`} className="min-w-0 flex-1">
            <p id={`${id}-title`} className="truncate font-display text-[17px] font-extrabold tabular text-ink">{title}</p>
            {children}
          </div>
          <div className="flex shrink-0 items-center">
            {open ? <Link href={open.href} onClick={open.onClick} aria-label={`Open ${kind}`} title={`Open ${kind}`} className={cn(iconButton, "text-ink-3 hover:bg-surface-2")}><ExternalLink className="h-4.5 w-4.5" /></Link> : null}
            {ringer.sound === "ready" && !ringer.leader ? <SoundChip sound={ringer.sound} leader={ringer.leader} muted={ringer.muted || muted} onClaim={ringer.claim} /> : (
              <button type="button" onClick={onMute} aria-pressed={muted} aria-label={muted ? `Unmute this ${kind}` : `Mute this ${kind}`} title={muted ? "Unmute" : "Mute"}
                className={cn(iconButton, muted ? "bg-warning-50 text-warning" : ringing ? "text-brand-700 hover:bg-brand-50" : "text-ink-3 hover:bg-surface-2")}>
                {muted ? <VolumeX className="h-4.5 w-4.5" /> : <Volume2 className={cn("h-4.5 w-4.5", ringing && "animate-pulse-soft")} />}
              </button>
            )}
            <button type="button" onClick={onMinimise} aria-label="Minimise" className={cn(iconButton, "text-ink-3 hover:bg-surface-2")}><ChevronDown className="h-4.5 w-4.5" /></button>
          </div>
        </div>
        {ringer.sound === "locked" ? <button type="button" onClick={() => void ringer.unlock()} className="mx-3 mb-2 flex w-[calc(100%-1.5rem)] items-center gap-2 rounded-lg bg-warning-50 px-3 py-1.5 text-left text-xs font-semibold text-warning"><Volume2 className="h-4 w-4" aria-hidden />Sound is off on this device · tap to turn on</button> : null}
        {error ? <p className="px-3 pb-2 text-xs text-danger">{error}</p> : null}
        <div className="flex gap-2 px-3 pb-3">{actions}</div>
        {pager ? (
          <div className="flex items-center justify-between border-t border-line px-1.5 py-1">
            <button type="button" onClick={() => pager.step(-1)} aria-label={`Previous ${kind}`} className="tap flex h-8 w-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2"><ChevronLeft className="h-4 w-4" /></button>
            <Link href={pager.href} className="text-xs font-semibold text-brand-700" onClick={onMinimise}>{pager.label}</Link>
            <button type="button" onClick={() => pager.step(1)} aria-label={`Next ${kind}`} className="tap flex h-8 w-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2"><ChevronRight className="h-4 w-4" /></button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
