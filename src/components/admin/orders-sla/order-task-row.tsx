import Link from "next/link";
import { Bike, Phone } from "lucide-react";
import { OrderStatusPill, StatusPill } from "@/components/admin/kit";
import type { AttentionGroup, AttentionKind } from "@/lib/orders/attention";
import type { OrderTask, TaskTone } from "@/lib/orders/task";
import { RIDER_STATE_WORDS, unansweredWords, type RiderFacts } from "@/lib/orders/rider";
import { LiveMinutes, OfferCountdown } from "./live-clock";
import { OrderCard } from "./order-card";
import { OrderRowAction } from "./row-action";
import { cn, formatINR } from "@/lib/utils";

/**
 * One order that needs a person, as one card. Read top to bottom:
 *   1. order number · stage · (the problem in two words, when the heading above does not say it) · how late
 *   2. customer · area · total · how it is paid (and the payment state only when it matters)
 *   3. the rider: who has it and what they are doing, who has been asked and for how long, or nobody yet
 *   4. one short sentence of guidance, only where it adds something
 * and ONE button with the next step. The coloured edge says how urgent it is (red = needs a decision or
 * is stuck, amber = late but moving or something to check, grey = new work); the words carry it too, so
 * colour is never the only signal. The whole card opens the order's panel; the button and the call link
 * act on their own. Lateness and the offer countdown keep counting between refreshes (`live-clock`).
 *
 * Used by the dashboard's "Do this now" and the Orders screen's "Needs attention" view, so an order
 * reads the same in both places.
 */
const EDGE: Record<TaskTone, string> = { red: "before:bg-danger", amber: "before:bg-warning", neutral: "before:bg-line-2" };
const URGENCY: Record<TaskTone, string> = { red: "Urgent", amber: "To check", neutral: "New work" };
const LATE: Record<TaskTone, string> = { red: "text-danger", amber: "text-warning", neutral: "text-ink-2" };
/** The problem a group's own heading already names: not repeated on its cards. */
const SAID_BY_GROUP: Partial<Record<AttentionGroup, AttentionKind[]>> = { decide: ["review"], rider: ["rider_wait"], payment: ["upi_check"] };
const PROBLEM_TONE: Partial<Record<AttentionKind, "red" | "amber">> = { review: "red", delivery_failed: "red", unattended: "red", no_rider: "red", rider_unreachable: "red" };

const callLink = "relative z-[1] inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-brand-700 hover:bg-brand-50 hover:underline focus-visible:outline-2 focus-visible:outline-brand-600 pointer-coarse:-my-2 pointer-coarse:min-h-11 pointer-coarse:px-2.5";

/** Who has the order, or who has been asked: from its assignment rows only. */
export function RiderLine({ rider, asOf, orderNumber, showCall }: { rider: RiderFacts; asOf: number; orderNumber: string; showCall: boolean }) {
  // The icon stays beside the first line of its words however they wrap; a call link may drop to the next line.
  const wrap = "mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] leading-snug";
  const words = "flex min-w-0 items-start gap-1.5";
  const icon = (cls: string) => <Bike className={cn("mt-px h-4 w-4 shrink-0", cls)} aria-hidden />;
  if (rider.kind === "held") {
    return (
      <p className={cn(wrap, "text-ink-2")}>
        <span className={words}>
          {icon("text-ink-3")}
          <span className="min-w-0"><span className="sr-only">Rider: </span><span className="font-semibold text-ink">{rider.name ?? "Rider"}</span> · {RIDER_STATE_WORDS[rider.state]}{rider.since ? <> · <LiveMinutes since={rider.since} asOf={asOf} prefix="for " /></> : null}{rider.phone ? null : <span className="text-ink-3"> · no phone number saved</span>}</span>
        </span>
        {rider.phone && showCall ? <a href={`tel:${rider.phone}`} aria-label={`Call ${rider.name ?? "the rider"} about order ${orderNumber}`} className={callLink}><Phone className="h-3.5 w-3.5" aria-hidden />Call</a> : null}
      </p>
    );
  }
  if (rider.kind === "offered") {
    const before = unansweredWords(rider);
    return (
      <p className={cn(wrap, "text-ink-2")}>
        <span className={words}>
          {icon("text-warning")}
          <span className="min-w-0">Offered to <span className="font-semibold text-ink">{rider.open} {rider.open === 1 ? "rider" : "riders"}</span> · <OfferCountdown expiresAt={rider.expiresAt} asOf={asOf} className="font-semibold text-ink" />{before ? <span className="text-ink-3"> · earlier: {before}</span> : null}</span>
        </span>
      </p>
    );
  }
  if (rider.kind === "none") {
    const before = unansweredWords(rider);
    return (
      <p className={cn(wrap, rider.packed ? "text-ink-2" : "text-ink-3")}>
        <span className={words}>
          {icon(rider.packed ? "text-danger" : "text-ink-4")}
          <span className="min-w-0"><span className={cn(rider.packed && "font-semibold text-ink")}>No rider yet</span>{before ? ` · ${before}` : ""}</span>
        </span>
      </p>
    );
  }
  return <p className={cn(wrap, "text-ink-3")} title="The rider for this order could not be read"><span className={words}>{icon("text-ink-4")}<span>Rider: — <span className="sr-only">(could not be read)</span></span></span></p>;
}

export function OrderTaskRow({ task, viewHref, group, showProblem = false, showGuidance = true, selected = false, variant = "row" }: {
  task: OrderTask;
  /** Where the order opens (its side panel on the Orders screen). */
  viewHref: string;
  /** The heading this card sits under, so the card does not repeat it. */
  group?: AttentionGroup;
  /** Always name the problem (the dashboard has no group headings). */
  showProblem?: boolean;
  /** The guidance sentence; the dashboard keeps its rows shorter. */
  showGuidance?: boolean;
  selected?: boolean;
  /** "card" stands on its own; "row" sits in a divided list. */
  variant?: "row" | "card";
}) {
  const asOf = task.asOf ?? 0;
  const place = [task.customer, task.area].filter(Boolean).join(" · ");
  const problem = task.problem && (showProblem || !(group && SAID_BY_GROUP[group]?.includes(task.problem.kind))) ? task.problem : null;
  const live = task.asOf != null;
  // Before it is packed no rider is asked (and none can have it): two quiet words beside the money instead of a line of their own.
  const noRiderYet = task.rider?.kind === "none" && !task.rider.packed && !unansweredWords(task.rider);

  // On its own (the Orders screen): the shared order card. Same facts, same words, same one button.
  if (variant === "card") {
    const paid = [task.payment, task.paymentNote?.text].filter(Boolean).join(" · ");
    return (
      <OrderCard href={viewHref} orderNumber={task.orderNumber} label={`Order ${task.orderNumber}: ${task.headline}. Open details`} lead={`${URGENCY[task.tone]}: `}
        tone={task.tone} selected={selected} hasStep={Boolean(task.step)}
        pills={<>
          {task.status ? <OrderStatusPill status={task.status} /> : <span className="text-sm font-semibold text-ink">{task.headline}</span>}
          {problem ? <StatusPill tone={PROBLEM_TONE[problem.kind] ?? "amber"}>{problem.label}</StatusPill> : null}
        </>}
        aside={task.late
          ? live ? <LiveMinutes since={task.late.since} base={task.late.minutes} asOf={asOf} suffix=" late" className={cn("text-[13px] font-bold tabular sm:font-display sm:text-[15px]", LATE[task.tone === "neutral" ? "amber" : task.tone])} /> : null
          : task.placedAt && live ? <LiveMinutes since={task.placedAt} asOf={asOf} prefix="placed " suffix=" ago" className="text-xs text-ink-3" />
          : task.when && !task.status ? <span className="text-xs text-ink-3">{task.when}</span> : null}
        who={task.customer} where={task.area}
        quiet={noRiderYet ? <><Bike className="h-3.5 w-3.5 shrink-0 text-ink-4" aria-hidden />No rider yet</> : null}
        money={task.total != null ? formatINR(task.total) : null}
        pay={paid ? <StatusPill tone={task.paymentNote?.tone ?? "neutral"}>{paid}</StatusPill> : null}
        rider={task.rider && !noRiderYet ? <RiderLine rider={task.rider} asOf={asOf} orderNumber={task.orderNumber} showCall={task.step?.key !== "call_rider"} /> : null}
        note={showGuidance ? task.guidance : null}
        action={<OrderRowAction orderId={task.id} orderNumber={task.orderNumber} step={task.step} viewHref={viewHref} />} />
    );
  }

  return (
    <li className={cn(
      "group/task relative flex flex-col gap-3 py-3.5 pl-5 pr-3.5 transition-colors duration-150 sm:flex-row sm:items-center sm:gap-4 sm:pr-4",
      "before:absolute before:inset-y-2.5 before:left-1.5 before:w-1 before:rounded-full", EDGE[task.tone],
      selected ? "bg-brand-50/70 ring-1 ring-inset ring-brand-200" : "hover:bg-surface/70",
    )}>
      <div className="min-w-0 flex-1">
        {/* 1. Which order, where it is in its journey, and how late. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={viewHref} scroll={false} aria-label={`Order ${task.orderNumber}: ${task.headline}. Open details`}
            className="font-display text-[15px] font-bold tabular leading-6 text-ink after:absolute after:inset-0 after:rounded-[inherit] hover:text-brand-700 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-brand-600">
            <span className="sr-only">{URGENCY[task.tone]}: </span>{task.orderNumber}
          </Link>
          {task.status ? <OrderStatusPill status={task.status} /> : <span className="text-sm font-semibold text-ink">{task.headline}</span>}
          {problem ? <StatusPill tone={PROBLEM_TONE[problem.kind] ?? "amber"}>{problem.label}</StatusPill> : null}
          <span className="ml-auto pl-1 text-right">
            {task.late
              ? live ? <LiveMinutes since={task.late.since} base={task.late.minutes} asOf={asOf} suffix=" late" className={cn("font-display text-[15px] font-bold leading-6 tabular", LATE[task.tone === "neutral" ? "amber" : task.tone])} /> : null
              : task.placedAt && live ? <LiveMinutes since={task.placedAt} asOf={asOf} prefix="placed " suffix=" ago" className="text-xs text-ink-3" />
              : task.when && !task.status ? <span className="text-xs text-ink-3">{task.when}</span> : null}
          </span>
        </div>

        {/* 2. Who it is for and what it is worth. */}
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] leading-snug text-ink-2">
          {place ? <span className="min-w-0 max-w-full truncate">{place}</span> : null}
          {task.total != null ? <span className="font-semibold tabular text-ink">{formatINR(task.total)}</span> : null}
          {task.payment ? <span>{task.payment}</span> : null}
          {task.paymentNote ? <StatusPill tone={task.paymentNote.tone}>{task.paymentNote.text}</StatusPill> : null}
          {noRiderYet ? <span className="inline-flex items-center gap-1 text-ink-3"><Bike className="h-3.5 w-3.5 shrink-0 text-ink-4" aria-hidden />No rider yet</span> : null}
        </p>

        {/* 3. The rider. */}
        {task.rider && !noRiderYet ? <RiderLine rider={task.rider} asOf={asOf} orderNumber={task.orderNumber} showCall={task.step?.key !== "call_rider"} /> : null}

        {/* 4. Why, and what to do: only when the lines above and the button do not already say it. */}
        {showGuidance && task.guidance ? <p className="mt-1.5 max-w-prose text-[13px] leading-snug text-ink-2">{task.guidance}</p> : null}
      </div>
      <div className="relative z-[1] flex shrink-0 sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
        <OrderRowAction orderId={task.id} orderNumber={task.orderNumber} step={task.step} viewHref={viewHref} />
      </div>
    </li>
  );
}
