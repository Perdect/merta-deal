import { Skeleton } from "@/components/ui";

/** The home screen's shape while it loads: the "Today" heading, two stat tiles, the wallet row, then the one main card. */
export default function RiderLoading() {
  return (
    <div className="space-y-5" aria-busy>
      <div className="space-y-3">
        <div className="flex items-center justify-between pl-1"><Skeleton className="h-6 w-20 rounded-full bg-line!" /><Skeleton className="h-11 w-11 rounded-full bg-card!" /></div>
        <div className="grid grid-cols-2 gap-3"><Skeleton className="h-[132px] rounded-[22px] bg-card!" /><Skeleton className="h-[132px] rounded-[22px] bg-card!" /></div>
        <Skeleton className="h-[68px] w-full rounded-[22px] bg-card!" />
      </div>
      <Skeleton className="h-[300px] w-full rounded-[24px] bg-card!" />
    </div>
  );
}
