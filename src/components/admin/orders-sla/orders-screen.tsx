import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { ChipRail } from "./chip-rail";

/* ================================================================================================
 * The top of the Orders screen, shared with the development preview so both draw the same thing:
 * the heading, the list tabs and the stage chips. On a phone they read like an app (one compact title
 * line, pill tabs that scroll sideways inside their own row); from `md` up they are the admin's usual
 * page heading and underlined tabs. Counts and links are handed in: nothing here reads or decides.
 * ============================================================================================== */

/**
 * The page heading (the screen's only h1). A phone gets the title on one line with the count that
 * matters beside it and the live state on the right; the description shows from `md` up.
 * `attention` / `open` are the queue's own counts: null = could not be read, and then nothing is shown.
 */
export function OrdersHeader({ attention, open, description, actions }: {
  attention: number | null; open: number | null; description?: React.ReactNode; actions?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 md:mb-6 md:items-start">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="font-display text-[22px] font-bold leading-tight tracking-tight text-ink md:text-2xl">Orders</h1>
          {attention != null && attention > 0 ? (
            <span className="inline-flex h-6 items-center whitespace-nowrap rounded-full bg-danger-50 px-2 text-xs font-bold tabular text-danger ring-1 ring-inset ring-danger/25 md:hidden">{attention} {attention === 1 ? "needs" : "need"} attention</span>
          ) : open != null && open > 0 ? (
            <span className="inline-flex h-6 items-center whitespace-nowrap rounded-full bg-surface-2 px-2 text-xs font-semibold tabular text-ink-2 ring-1 ring-inset ring-line-2 md:hidden">{open} open</span>
          ) : null}
        </div>
        {description ? <p className="mt-1 hidden max-w-3xl text-sm leading-relaxed text-ink-3 md:block">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/* A chip row bleeds to the screen edges on a phone (the frame's own side padding) and scrolls inside itself. */
const RAIL = "relative -mx-3 flex overflow-x-auto px-3 no-scrollbar sm:-mx-5 sm:px-5 md:mx-0 md:px-0";
/* On a touch screen the admin frame already makes every link chip at least 44px tall (globals.css), so the
   heights below are what a mouse sees. */

export type OrderTab = { value: string; label: string; count: number | null; href: string; /** A count above zero is urgent (the queue). */ urgent?: boolean };

/**
 * The lists of the Orders screen as real links. Phone: a segmented row of pills, the chosen one filled
 * with the admin colour, counts inside, the queue's count in red while anything waits. `md` up: the
 * underlined tabs the admin uses elsewhere.
 */
export function OrderTabs({ items, value, className }: { items: OrderTab[]; value: string; className?: string }) {
  return (
    <ChipRail label="Order lists" current={value} className={cn(RAIL, "gap-2 py-0.5 md:gap-1 md:border-b md:border-line md:py-0", className)}>
      {items.map((t) => {
        const on = t.value === value; const n = t.count; const hot = Boolean(t.urgent && typeof n === "number" && n > 0);
        return (
          <Link key={t.value || "queue"} href={t.href} scroll={false} aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm transition duration-150 focus-visible:outline-2 focus-visible:outline-brand-600 motion-reduce:transition-none",
              // Phone: a pill.
              "max-md:h-10 max-md:rounded-full max-md:border max-md:pl-3.5 max-md:font-semibold max-md:focus-visible:outline-offset-2 max-md:active:scale-[0.97] motion-reduce:max-md:active:scale-100",
              typeof n === "number" ? "max-md:pr-2.5" : "max-md:pr-3.5",
              on ? "max-md:border-brand-600 max-md:bg-brand-600 max-md:text-white max-md:shadow-card" : "max-md:border-line max-md:bg-card max-md:text-ink-2",
              // md up: an underlined tab.
              "md:-mb-px md:border-b-2 md:px-3 md:py-2.5 md:focus-visible:outline-offset-[-2px] md:pointer-coarse:min-h-11",
              on ? "md:border-brand-600 md:font-semibold md:text-brand-800" : "md:border-transparent md:font-medium md:text-ink-3 md:hover:border-line-2 md:hover:text-ink",
            )}>
            {t.label}
            {typeof n === "number" ? (
              <span className={cn("min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-[18px] tabular",
                on ? (hot ? "max-md:bg-white max-md:text-danger md:bg-brand-600 md:text-white" : "max-md:bg-white/20 max-md:text-white md:bg-brand-600 md:text-white")
                  : hot ? "max-md:bg-danger max-md:text-white md:bg-danger-50 md:text-danger" : "bg-surface-2 text-ink-3")}>{n}</span>
            ) : null}
          </Link>
        );
      })}
    </ChipRail>
  );
}

export type StageChip = { value: string; label: string; count: number | null; href: string };

/** The stages of an open order, under "In progress": smaller, lighter chips than the tabs above them, in a row of their own. */
export function StageChips({ items, value, className }: { items: StageChip[]; value: string; className?: string }) {
  return (
    <ChipRail label="Stage" current={value} className={cn(RAIL, "gap-1.5 py-1 md:-mx-1 md:px-1 md:pt-0", className)}>
      {items.map((s) => {
        const on = s.value === value;
        return (
          <Link key={s.value} href={s.href} scroll={false} aria-current={on ? "page" : undefined}
            className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-brand-600 max-md:active:scale-[0.97] motion-reduce:max-md:active:scale-100",
              on ? "border-brand-600 bg-brand-50 text-brand-800" : "border-line-2 bg-card text-ink-2 hover:bg-surface-2")}>
            {s.label}{typeof s.count === "number" ? <span className={cn("tabular", on ? "text-brand-700" : "text-ink-3")}>{s.count}</span> : null}
          </Link>
        );
      })}
    </ChipRail>
  );
}
