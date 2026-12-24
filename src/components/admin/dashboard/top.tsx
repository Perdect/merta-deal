import Link from "next/link";
import { ArrowRight, Bike, CheckCircle2, ChevronRight, CircleAlert, Inbox, LifeBuoy, PackageMinus, PackageX, RotateCcw, Smartphone, Star, TimerOff, UserX, type LucideIcon } from "lucide-react";
import type { OrderTask } from "@/lib/orders/task";
import { minutesWords } from "@/lib/orders/attention";
import { OrderTaskRow } from "@/components/admin/orders-sla/order-task-row";
import { cn, formatINR, formatNumber } from "@/lib/utils";

/* ================================================================================================
 * The top of the admin dashboard, drawn from one plain model so the live page and the development
 * preview show exactly the same thing:
 *   1. Do this now     each order that needs a person once, worst first, with one next step;
 *                      plus the few shop-wide blockers (no rider online with packed orders, refunds owed)
 *   2. Right now       the live pipeline as one line of stages, then riders / UPI / requests
 *   3. Today           three or four figures, compared with yesterday only when yesterday has data
 *   4. Also worth a look  stock, customer care, riders and payments: counts and links, quieter
 * A count that could not be read is `null` and says so; it is never shown as 0.
 * ============================================================================================== */

export type Counted = number | null;
export type ShopTask = { key: string; href: string; label: string; detail?: string; count: Counted; tone: "red" | "amber"; icon: IconKey };
export type WorthItem = { key: string; href: string; label: string; count: Counted; icon: IconKey; tone?: "red" | "amber" };
export type StageCount = { key: string; label: string; href: string; count: number };

export type DashboardTopModel = {
  doNow: { ok: boolean; tasks: OrderTask[]; total: number; truncated: boolean };
  shop: ShopTask[];
  live: { ok: boolean; stages: StageCount[]; ridersOnline: number; upiToConfirm: number; newRequests: number };
  today: {
    ok: boolean; orders: number; sales: number; ordersYesterday: number | null; salesYesterday: number | null;
    onTheWay: number;
    /** Orders placed today and delivered, and their average minutes from placing to the door (null when none). */
    deliveredToday: number; avgDeliveryMinutes: number | null;
  };
  worth: { label: string; items: WorthItem[] }[];
};

const ICONS = { rider: Bike, noRider: UserX, refund: RotateCcw, upi: Smartphone, out: PackageX, low: PackageMinus, ticket: LifeBuoy, review: Star, offers: TimerOff, request: Inbox, alert: CircleAlert } satisfies Record<string, LucideIcon>;
export type IconKey = keyof typeof ICONS;

const DO_NOW_SHOWN = 5;
const card = "rounded-xl border border-line bg-card shadow-card";

export function DashboardTop({ model, viewHref = (id) => `/admin/orders?view=${id}` }: { model: DashboardTopModel; viewHref?: (id: string) => string }) {
  return (
    <div className="space-y-4">
      <DoThisNow model={model} viewHref={viewHref} />
      <LiveStrip live={model.live} />
      <TodayFigures today={model.today} />
      <WorthALook groups={model.worth} />
    </div>
  );
}

/* ---- 1. Do this now ------------------------------------------------------------------------- */
function DoThisNow({ model, viewHref }: { model: DashboardTopModel; viewHref: (id: string) => string }) {
  const { doNow, shop } = model;
  const shown = doNow.tasks.slice(0, DO_NOW_SHOWN);
  const urgentShop = shop.filter((s) => s.count == null || s.count > 0);
  const nothing = doNow.ok && !doNow.tasks.length && !urgentShop.length;

  if (nothing) {
    return (
      <section id="attention" aria-labelledby="do-now-title" className="flex items-start gap-3 rounded-xl border border-success/25 bg-success-50 px-4 py-3.5">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
        <div>
          <h2 id="do-now-title" className="font-display text-base font-bold text-ink">Nothing needs you right now</h2>
          <p className="mt-0.5 text-sm text-ink-2">No late, flagged or waiting orders, and no refunds or rider gaps. New orders show up here the moment they need you.</p>
        </div>
      </section>
    );
  }

  const count = doNow.total + urgentShop.length;
  return (
    <section id="attention" aria-labelledby="do-now-title" className={cn(card, "overflow-hidden")}>
      <header className="flex flex-wrap items-end justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
        <div>
          <h2 id="do-now-title" className="font-display text-lg font-bold text-ink">Do this now</h2>
          <p className="text-sm text-ink-3">
            {doNow.ok ? `${formatNumber(count)} ${count === 1 ? "thing needs" : "things need"} you, the most urgent first` : "Some of the queue could not be loaded"}
          </p>
        </div>
        {doNow.total > 0 ? (
          <Link href="/admin/orders" className="tap inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-700 hover:underline sm:min-h-0">
            {doNow.total > shown.length ? `See all ${formatNumber(doNow.total)} orders` : "Open the order queue"}<ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        ) : null}
      </header>
      <ul className="divide-y divide-line">
        {!doNow.ok ? (
          <li className="flex items-start gap-3 px-4 py-3 text-sm sm:px-5" role="alert">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
            <span className="text-ink-2">Couldn&rsquo;t load the open orders, so this list may be missing some. <Link href="/admin/orders" className="font-semibold text-brand-700 hover:underline">Open Orders</Link> to check.</span>
          </li>
        ) : null}
        {urgentShop.map((s) => <ShopTaskRow key={s.key} task={s} />)}
        {shown.map((t) => <OrderTaskRow key={t.id} task={t} viewHref={viewHref(t.id)} showProblem showGuidance={false} />)}
      </ul>
      {doNow.truncated ? <p className="border-t border-line px-4 py-2 text-xs text-ink-3 sm:px-5">More orders are open than one read holds; the Orders screen has the full list.</p> : null}
    </section>
  );
}

function ShopTaskRow({ task }: { task: ShopTask }) {
  const Icon = ICONS[task.icon];
  const failed = task.count == null;
  return (
    <li className={cn("relative flex flex-col gap-2.5 py-3 pl-4 pr-3 sm:flex-row sm:items-center sm:gap-4 sm:pr-4 before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full", failed || task.tone === "amber" ? "before:bg-warning" : "before:bg-danger")}>
      <span className={cn("hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg sm:flex", task.tone === "red" && !failed ? "bg-danger-50 text-danger" : "bg-warning-50 text-warning")}><Icon className="h-4.5 w-4.5" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold leading-snug text-ink">{failed ? `Couldn't check: ${task.label.toLowerCase()}` : task.label}</p>
        {task.detail || failed ? <p className="mt-0.5 text-xs text-ink-3">{failed ? "Not counted. Open the screen to check." : task.detail}</p> : null}
      </div>
      <Link href={task.href} className="tap inline-flex h-9 w-full items-center justify-center gap-1 rounded-sm border border-line-2 bg-card px-3.5 text-sm font-semibold text-ink-2 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-brand-600 pointer-coarse:h-11 sm:w-auto">
        Open<span className="sr-only">: {task.label}</span><ChevronRight className="h-4 w-4" aria-hidden />
      </Link>
    </li>
  );
}

/* ---- 2. Right now --------------------------------------------------------------------------- */
function LiveStrip({ live }: { live: DashboardTopModel["live"] }) {
  const chip = "tap inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-sm focus-visible:outline-2 focus-visible:outline-brand-600";
  return (
    <section aria-labelledby="live-title" className={cn(card, "px-4 py-3.5 sm:px-5")}>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 id="live-title" className="font-display text-base font-bold text-ink">Right now</h2>
        <p className="text-xs text-ink-3">{live.ok ? "Open orders by stage · tap to open" : "Couldn't load the live counts"}</p>
      </div>
      {live.ok ? (
        <>
          <ol aria-label="Open orders by stage" className="grid grid-cols-3 gap-y-3 sm:flex sm:items-stretch">
            {live.stages.map((s, i) => (
              <li key={s.key} className="flex min-w-0 items-center sm:flex-1">
                <Link href={s.href} className={cn("tap flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-lg px-2 py-1 hover:bg-surface focus-visible:outline-2 focus-visible:outline-brand-600", !s.count && "text-ink-4")}>
                  <span className={cn("font-display tabular leading-none", s.count ? "text-2xl font-bold text-ink" : "text-base font-semibold")}>{s.count}</span>
                  <span className={cn("mt-1 truncate text-xs", s.count ? "font-semibold text-ink-2" : "text-ink-4")}>{s.label}</span>
                </Link>
                {i < live.stages.length - 1 ? <ChevronRight className="mx-0.5 hidden h-4 w-4 shrink-0 text-line-2 sm:block" aria-hidden /> : null}
              </li>
            ))}
          </ol>
          <ul aria-label="Riders, payments and requests" className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
            <li><Link href="/admin/riders" className={cn(chip, live.ridersOnline ? "border-line bg-card text-ink-2 hover:border-brand-300" : "border-danger/30 bg-danger-50 text-danger")}><Bike className="h-4 w-4" aria-hidden /><b className="tabular">{live.ridersOnline}</b> {live.ridersOnline === 1 ? "rider" : "riders"} online</Link></li>
            <li><Link href="/admin/payments" className={cn(chip, live.upiToConfirm ? "border-warning/40 bg-warning-50 text-warning" : "border-line bg-card text-ink-2 hover:border-brand-300")}><Smartphone className="h-4 w-4" aria-hidden /><b className="tabular">{live.upiToConfirm}</b> UPI to confirm</Link></li>
            <li><Link href="/admin/requests" className={cn(chip, live.newRequests ? "border-info/40 bg-info-50 text-info" : "border-line bg-card text-ink-2 hover:border-brand-300")}><Inbox className="h-4 w-4" aria-hidden /><b className="tabular">{live.newRequests}</b> new {live.newRequests === 1 ? "request" : "requests"}</Link></li>
          </ul>
        </>
      ) : (
        <p className="text-sm text-ink-2">Reload the page, or open <Link href="/admin/orders?status=active" className="font-semibold text-brand-700 hover:underline">In progress</Link>.</p>
      )}
    </section>
  );
}

/* ---- 3. Today ------------------------------------------------------------------------------- */
function TodayFigures({ today }: { today: DashboardTopModel["today"] }) {
  const vs = (now: number, prev: number | null) => {
    if (prev == null || prev === 0) return null;
    const pct = Math.round(((now - prev) / prev) * 100);
    return { pct, text: `${pct >= 0 ? "Up" : "Down"} ${Math.abs(pct)}% on yesterday by now` };
  };
  const figures = [
    { label: "Orders today", value: today.ok ? formatNumber(today.orders) : "—", change: today.ok ? vs(today.orders, today.ordersYesterday) : null, href: "/admin/orders?status=all" },
    { label: "Sales today", note: "excl. cancelled", value: today.ok ? formatINR(Math.round(today.sales)) : "—", change: today.ok ? vs(today.sales, today.salesYesterday) : null, href: undefined },
    { label: "On the way", value: today.ok ? formatNumber(today.onTheWay) : "—", change: null, href: "/admin/orders?status=on_the_way" },
    { label: "Average delivery time", note: today.ok && today.deliveredToday ? `${formatNumber(today.deliveredToday)} delivered today` : "none delivered yet today",
      value: today.ok && today.avgDeliveryMinutes != null ? minutesWords(today.avgDeliveryMinutes) : "—", change: null, href: "/admin/orders?status=done" },
  ];
  return (
    <section aria-labelledby="today-title">
      <h2 id="today-title" className="sr-only">Today</h2>
      {!today.ok ? <p className="mb-2 text-xs text-warning" role="alert">Couldn&rsquo;t load today&rsquo;s figures.</p> : null}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {figures.map((f) => {
          const body = (
            <>
              <span className="text-xs font-medium text-ink-3">{f.label}{f.note ? <span className="text-ink-4"> · {f.note}</span> : null}</span>
              <span className="mt-1 block font-display text-2xl font-bold tabular text-ink">{f.value}</span>
              {f.change ? <span className={cn("mt-0.5 block text-xs font-medium", f.change.pct >= 0 ? "text-success" : "text-danger")}>{f.change.text}</span> : null}
            </>
          );
          return (
            <li key={f.label} className={cn(card, "min-w-0")}>
              {f.href ? <Link href={f.href} className="block rounded-xl px-4 py-3 hover:bg-surface focus-visible:outline-2 focus-visible:outline-brand-600">{body}</Link> : <div className="px-4 py-3">{body}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---- 4. Also worth a look ------------------------------------------------------------------- */
function WorthALook({ groups }: { groups: DashboardTopModel["worth"] }) {
  const shown = groups.map((g) => ({ ...g, items: g.items.filter((i) => i.count == null || i.count > 0) })).filter((g) => g.items.length);
  if (!shown.length) return null;
  return (
    <section aria-labelledby="worth-title" className={cn(card, "px-4 py-3.5 sm:px-5")}>
      <h2 id="worth-title" className="font-display text-base font-bold text-ink">Also worth a look</h2>
      <div className="mt-2 grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
        {shown.map((g) => (
          <div key={g.label}>
            <h3 className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-3">{g.label}</h3>
            <ul className="mt-1">
              {g.items.map((i) => {
                const Icon = ICONS[i.icon];
                return (
                  <li key={i.key}>
                    <Link href={i.href} className="tap -mx-2 flex min-h-11 items-center gap-2.5 rounded-lg px-2 text-sm text-ink-2 hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-600">
                      <Icon className={cn("h-4 w-4 shrink-0", i.count == null || i.tone === "amber" ? "text-warning" : i.tone === "red" ? "text-danger" : "text-ink-3")} aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{i.count == null ? `Couldn't check ${i.label.toLowerCase()}` : i.label}</span>
                      <span className="font-display font-bold tabular text-ink">{i.count == null ? "—" : formatNumber(i.count)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
