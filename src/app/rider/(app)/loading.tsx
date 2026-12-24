import { Skeleton } from "@/components/ui";

/** The home screen's shape while it loads: the one main card (the state the rider is in), then today's numbers as one compact card. */
export default function RiderLoading() {
  return (
    <div className="space-y-4" aria-busy>
      <Skeleton className="h-[320px] w-full rounded-[24px] bg-card!" />
      <Skeleton className="h-[124px] w-full rounded-[22px] bg-card!" />
    </div>
  );
}
