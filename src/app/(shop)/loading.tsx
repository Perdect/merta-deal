import { ProductGridSkeleton, Skeleton } from "@/components/ui/states";
import { BandSkeleton } from "@/components/shop/listing-skeleton";

/** Mirrors the top of the homepage (category chips, banner, the Deal Zone heading and tiles, products) so nothing jumps when it loads. */
export default function Loading() {
  return (
    <div data-route-loading="" className="space-y-5 px-4 pt-1.5 sm:space-y-8 sm:px-0 sm:pt-5" role="status" aria-label="Loading">
      <BandSkeleton className="max-sm:mb-2.5!" />
      <Skeleton className="h-[166px] w-full rounded-[22px] sm:h-[202px]" />
      <div className="space-y-3">
        <Skeleton className="mx-auto h-11 w-48 rounded-xl" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className={`h-[236px] rounded-2xl sm:h-[262px] ${i > 1 ? "max-sm:hidden" : ""}`} />)}</div>
      </div>
      <ProductGridSkeleton count={4} />
    </div>
  );
}
