import { Skeleton } from "@/components/ui";

/** Earnings while they load: the title, today's card, the three period tiles, cash and the chart. */
export default function EarningsLoading() {
  return (
    <div className="space-y-4" aria-busy>
      <Skeleton className="h-7 w-32 rounded-full bg-line!" />
      <Skeleton className="h-[150px] w-full rounded-[24px] bg-card!" />
      <div className="grid grid-cols-3 gap-2.5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[118px] rounded-[20px] bg-card!" />)}</div>
      <Skeleton className="h-[200px] w-full rounded-[24px] bg-card!" />
      <Skeleton className="h-[220px] w-full rounded-[24px] bg-card!" />
    </div>
  );
}
