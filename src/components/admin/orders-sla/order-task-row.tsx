import Link from "next/link";
import { CircleAlert, Clock, Sparkles } from "lucide-react";
import type { OrderTask } from "@/lib/orders/task";
import { OrderRowAction } from "./row-action";
import { cn, formatINR } from "@/lib/utils";

/**
 * One order that needs a person, as one row: a coloured edge and icon for how urgent it is (red =
 * overdue or blocked, amber = something to check, neutral = new work; the icon and the words carry it
 * too, colour is never the only signal), one sentence saying what is wrong, the order number, customer,
 * area and time, and ONE button with the next step. Used by the dashboard's "Do this now" and the
 * Orders screen's "Needs attention" view, so an order reads the same in both places.
 */
const EDGE = { red: "before:bg-danger", amber: "before:bg-warning", neutral: "before:bg-line-2" } as const;
const ICON = {
  red: { Icon: CircleAlert, cls: "bg-danger-50 text-danger", label: "Urgent" },
  amber: { Icon: Clock, cls: "bg-warning-50 text-warning", label: "To check" },
  neutral: { Icon: Sparkles, cls: "bg-surface-2 text-ink-3", label: "New work" },
} as const;

export function OrderTaskRow({ task, viewHref, showWhy = true, selected = false }: {
  task: OrderTask;
  /** Where the order opens (its side panel on the Orders screen). */
  viewHref: string;
  /** The explanation line under the facts; the dashboard keeps rows to two lines on a phone. */
  showWhy?: boolean;
  selected?: boolean;
}) {
  const { Icon, cls, label } = ICON[task.tone];
  const facts = [task.customer, task.area, task.when].filter(Boolean).join(" · ");
  return (
    <li className={cn(
      "relative flex flex-col gap-2.5 py-3 pl-4 pr-3 sm:flex-row sm:items-center sm:gap-4 sm:pr-4",
      "before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full", EDGE[task.tone],
      selected && "bg-brand-50/60",
    )}>
      <span className={cn("hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg sm:flex", cls)}><Icon className="h-4.5 w-4.5" aria-hidden /><span className="sr-only">{label}</span></span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold leading-snug text-ink"><span className="sr-only sm:hidden">{label}: </span>{task.headline}</p>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-ink-3">
          <Link href={viewHref} scroll={false} className="font-semibold text-ink-2 tabular hover:text-brand-700 hover:underline pointer-coarse:-my-3 pointer-coarse:py-3">{task.orderNumber}</Link>
          {facts ? <span className="min-w-0 truncate">{facts}</span> : null}
          {task.total != null ? <span className="tabular text-ink-2">{formatINR(task.total)}{task.payment ? ` · ${task.payment}` : ""}</span> : null}
        </p>
        {showWhy && task.why ? <p className="mt-1 max-w-prose text-xs leading-relaxed text-ink-2 sm:line-clamp-2">{task.why}</p> : null}
      </div>
      <div className="flex shrink-0 sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
        <OrderRowAction orderId={task.id} orderNumber={task.orderNumber} step={task.step} viewHref={viewHref} />
      </div>
    </li>
  );
}
