"use client";
import { useSearchParams } from "next/navigation";
import { ListingSkeleton } from "@/components/shop/listing-skeleton";
import { Skeleton } from "@/components/ui/states";

/**
 * Categories while it loads, in the shape of what is coming: the tiles when the screen is opening on them,
 * the chips and a product grid when a line was picked (`?tab=`).
 */
export default function Loading() {
  const line = useSearchParams().get("tab");
  if (line) return <ListingSkeleton toolbar={false} />;
  return (
    <div data-route-loading="" role="status" aria-label="Loading categories" className="px-4 pt-1 sm:px-0">
      <div className="sticky top-0 z-30 -mx-4 -mt-1 flex min-h-14 items-center gap-2 border-b border-line bg-card px-3 lg:hidden sm:mx-0">
        <Skeleton className="h-9 w-9 rounded-full" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="ml-auto h-9 w-9 rounded-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 pt-3 sm:grid-cols-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-[5/6] w-full rounded-2xl" />)}
      </div>
    </div>
  );
}
