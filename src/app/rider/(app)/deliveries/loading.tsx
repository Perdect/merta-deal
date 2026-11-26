import { Skeleton } from "@/components/ui";

/** Deliveries while they load: the title, the segmented tabs, a day heading and a few row cards. */
export default function DeliveriesLoading() {
  return (
    <div className="space-y-5" aria-busy>
      <Skeleton className="h-7 w-36 rounded-full bg-line!" />
      <Skeleton className="h-14 w-full rounded-full bg-card!" />
      <div className="space-y-2.5">
        <Skeleton className="h-6 w-24 rounded-full bg-line!" />
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[76px] w-full rounded-[20px] bg-card!" />)}
      </div>
    </div>
  );
}
