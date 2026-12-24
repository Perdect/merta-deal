"use client";
import { usePathname } from "next/navigation";
import { Skeleton } from "@/components/ui/states";
import AdminLoading from "../loading";

/**
 * Placeholder for the Orders list while it streams (first open, and a change of tab or stage), in the
 * list's own shape: title line, pill tabs, search row, then order cards on a phone and table rows from
 * `sm` up. A loading file also covers the pages below it, so one order's own page (`/admin/orders/<id>`)
 * keeps the frame's general placeholder instead of a list it is not.
 */
export default function OrdersLoading() {
  const pathname = usePathname();
  if (!/\/orders\/?$/.test(pathname)) return <AdminLoading />;
  return (
    <div data-route-loading="" role="status" aria-live="polite" aria-label="Loading orders">
      <div className="mb-3 flex items-center justify-between gap-3 md:mb-6">
        <div className="space-y-2"><Skeleton className="h-7 w-28 rounded-lg" /><Skeleton className="hidden h-4 w-96 max-w-full rounded-lg md:block" /></div>
        <Skeleton className="h-6 w-20 rounded-full" />
      </div>
      <div className="-mx-3 mb-3 flex gap-2 overflow-hidden px-3 py-0.5 md:mx-0 md:mb-4 md:px-0">
        {["w-36", "w-28", "w-24", "w-24", "w-24"].map((w, i) => <Skeleton key={i} className={`h-10 shrink-0 rounded-full md:h-9 md:rounded-lg ${w}`} />)}
      </div>
      <div className="mb-3 flex gap-2"><Skeleton className="h-11 min-w-0 flex-1 rounded-xl sm:h-9 sm:max-w-sm sm:rounded-lg" /><Skeleton className="h-11 w-11 shrink-0 rounded-xl sm:h-9 sm:w-24 sm:rounded-lg" /></div>

      {/* Phone: order cards. */}
      <ul className="space-y-2.5 sm:hidden">
        {Array.from({ length: 5 }).map((_, i) => (
          <li key={i} className="space-y-3 rounded-2xl border border-line bg-card p-3.5 shadow-card">
            <div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2"><Skeleton className="h-5 w-28 rounded" /><Skeleton className="h-5 w-20 rounded-full" /></div><Skeleton className="h-4 w-16 rounded" /></div>
            <div className="flex items-start justify-between gap-3"><div className="space-y-1.5"><Skeleton className="h-4 w-40 rounded" /><Skeleton className="h-3 w-28 rounded" /></div><div className="flex flex-col items-end gap-1.5"><Skeleton className="h-4 w-16 rounded" /><Skeleton className="h-5 w-24 rounded-full" /></div></div>
            {i < 3 ? <Skeleton className="h-11 w-full rounded-lg" /> : null}
          </li>
        ))}
      </ul>

      {/* Tablet and desktop: table rows. */}
      <div className="hidden overflow-hidden rounded-xl border border-line bg-card shadow-card sm:block">
        <Skeleton className="h-10 w-full rounded-none" />
        <div className="divide-y divide-line">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="flex items-center gap-4 px-4 py-3"><Skeleton className="h-4 w-28 rounded" /><Skeleton className="h-4 flex-1 rounded" /><Skeleton className="h-5 w-20 rounded-full" /><Skeleton className="h-4 w-16 rounded" /></div>)}</div>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
