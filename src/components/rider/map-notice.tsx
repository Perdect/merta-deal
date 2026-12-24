import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * What a rider map says when it has nothing to draw: one icon, a short title, one plain sentence, and
 * whatever the caller adds under it (a real distance, "Open in maps app"). Shared by the delivery map and
 * the waiting screen's own-location map, so a missing key, a blocked location and no internet read the
 * same everywhere. It never stands in for a map: no pins, no picture.
 */
export function MapNotice({ icon, title, body, children, className, compact = false }: { icon: React.ReactNode; title: string; body?: string | null; children?: React.ReactNode; className?: string; /** One line of chrome less, for the short map. */ compact?: boolean }) {
  return (
    <div role="status" className={cn("flex w-full flex-col items-center text-center", className)}>
      <div className={cn("flex items-center gap-2.5", compact ? "flex-row" : "flex-col")}>
        <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-card text-ink-3 shadow-sm", compact ? "h-9 w-9" : "h-12 w-12")} aria-hidden>{icon}</span>
        <p className="font-display text-[17px] font-extrabold leading-tight text-ink">{title}</p>
      </div>
      {body ? <p className="mt-1 max-w-[300px] text-[14px] leading-snug text-ink-2">{body}</p> : null}
      {children}
    </div>
  );
}

/** The link a map notice offers when a real destination is known: the phone's own maps app, at those coordinates. */
export const mapNoticeLink = "mt-2.5 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-card px-4 text-[15px] font-bold text-brand-700 shadow-sm ring-1 ring-line select-none active:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600";
