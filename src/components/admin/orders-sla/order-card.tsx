import * as React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/* ================================================================================================
 * The one order card of the Orders screen: every tab draws its orders with it on a phone, and the
 * "Needs attention" queue at every width. It only lays out what it is handed; which facts an order
 * shows, and every word in them, are decided by the caller from the order's own data.
 *
 *   1. order number · status (and the problem, when there is one)            how late / when
 *   2. customer                                                                         total
 *      area · items                                                       how it is paid
 *   3. the rider, where there is one to speak of
 *   4. one sentence of guidance, where it adds something
 *   [ the one next step ]   (no step: the card itself is the way in, marked with a chevron)
 *
 * On a phone it is a card on the grey canvas with the button across the bottom; from `sm` up the same
 * facts sit on fewer lines with the button on the right. The whole card opens the order (the order
 * number's link is stretched over it); the button and a call link sit above that and act on their own.
 * ============================================================================================== */

export type CardTone = "red" | "amber" | "neutral" | "none";
const EDGE: Record<CardTone, string> = { red: "before:bg-danger", amber: "before:bg-warning", neutral: "before:bg-line-2", none: "" };

export function OrderCard({ href, orderNumber, label, lead, tone, selected = false, pills, aside, who, where, quiet, money, pay, rider, note, action, hasStep }: {
  /** Where the order opens (its side panel). */
  href: string; orderNumber: string;
  /** The link's full name for screen readers. */
  label: string;
  /** Read before the order number by screen readers ("Urgent: "). */
  lead?: string;
  /** The coloured edge: how urgent. "none" = no edge (a finished order). */
  tone: CardTone; selected?: boolean;
  /** Status, and the problem in a word or two. */
  pills?: React.ReactNode;
  /** Top right: how late it is, or when it is due / was placed / was delivered. */
  aside?: React.ReactNode;
  who?: string | null; where?: string | null;
  /** A few quiet words after the place ("No rider yet"). */
  quiet?: React.ReactNode;
  money?: React.ReactNode; pay?: React.ReactNode;
  rider?: React.ReactNode; note?: React.ReactNode;
  /** The next-step button. */
  action: React.ReactNode;
  /** False when `action` is only "View": a phone then shows a chevron instead, since the card itself opens the order. */
  hasStep: boolean;
}) {
  const edged = tone !== "none";
  return (
    <li className={cn(
      "group/card relative flex flex-col gap-3 rounded-2xl border border-line bg-card py-3.5 pr-3.5 shadow-card transition duration-150 motion-reduce:transition-none max-sm:active:scale-[0.99] motion-reduce:max-sm:active:scale-100 sm:flex-row sm:items-center sm:gap-4 sm:rounded-xl sm:pr-4",
      edged ? "pl-5 before:absolute before:inset-y-3 before:left-1.5 before:w-1 before:rounded-full" : "pl-3.5 sm:pl-4", EDGE[tone],
      !hasStep && "max-sm:pr-9",
      selected ? "bg-brand-50/70 ring-1 ring-inset ring-brand-200" : "sm:hover:bg-surface/70",
    )}>
      <div className="min-w-0 flex-1">
        {/* 1. Which order, where it is in its journey, and how late. */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Link href={href} scroll={false} aria-label={label}
              className="font-display text-[15px] font-bold tabular leading-6 text-ink after:absolute after:inset-0 after:rounded-[inherit] hover:text-brand-700 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-brand-600">
              {lead ? <span className="sr-only">{lead}</span> : null}{orderNumber}
            </Link>
            {pills}
          </div>
          {aside ? <div className="shrink-0 pl-1 text-right leading-6">{aside}</div> : null}
        </div>

        {/* 2. Who it is for and what it is worth. */}
        {/* Phone: two short rows (customer | total, then area · items | how it is paid), so a long payment pill never
            squeezes the customer's name. `sm` up: the rows dissolve (`contents`) into one line in reading order. */}
        <div className="mt-1.5 space-y-1 text-[13px] leading-snug text-ink-2 sm:mt-1 sm:flex sm:flex-wrap sm:items-center sm:gap-x-2 sm:gap-y-0.5 sm:space-y-0">
          {who || money ? (
            <div className="flex items-baseline gap-3 sm:contents">
              {who ? <span className="min-w-0 truncate font-medium text-ink sm:order-1 sm:font-normal sm:text-ink-2">{who}</span> : null}
              {money ? <span className="ml-auto shrink-0 font-display text-[15px] font-bold leading-5 tabular text-ink sm:order-4 sm:ml-0 sm:font-sans sm:text-[13px] sm:font-semibold sm:leading-snug">{money}</span> : null}
            </div>
          ) : null}
          {where || pay ? (
            <div className="flex items-center gap-3 sm:contents">
              {where ? <span className={cn("min-w-0 truncate text-xs text-ink-3 sm:order-2 sm:text-[13px] sm:text-ink-2", who && "sm:-ml-1 sm:before:mr-1 sm:before:content-['·']")}>{where}</span> : null}
              {pay ? <span className="ml-auto flex min-w-0 max-w-[80%] shrink-0 justify-end sm:order-5 sm:ml-0 sm:max-w-none">{pay}</span> : null}
            </div>
          ) : null}
          {quiet ? <p className="flex items-center gap-1 text-xs text-ink-3 sm:order-6 sm:text-[13px]">{quiet}</p> : null}
        </div>

        {/* 3. The rider. */}
        {rider}

        {/* 4. Why, and what to do. */}
        {note ? <p className="mt-2 max-w-prose text-[13px] leading-snug text-ink-2 max-sm:rounded-lg max-sm:bg-surface max-sm:px-2.5 max-sm:py-2 sm:mt-1.5">{note}</p> : null}
      </div>

      <div className={cn("relative z-[1] flex shrink-0 sm:justify-end [&>*]:w-full max-sm:[&>*]:h-11 max-sm:[&>*]:rounded-lg sm:[&>*]:w-auto", !hasStep && "max-sm:hidden")}>{action}</div>
      {!hasStep ? <ChevronRight className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-4 sm:hidden" aria-hidden /> : null}
    </li>
  );
}

/** A list of order cards, with the gap between them. */
export function OrderCards({ children, className, label }: { children: React.ReactNode; className?: string; label?: string }) {
  return <ul aria-label={label} className={cn("space-y-2.5 sm:space-y-2", className)}>{children}</ul>;
}
