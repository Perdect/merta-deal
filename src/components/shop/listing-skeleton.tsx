import { ProductGridSkeleton, Skeleton } from "@/components/ui/states";

/** Widths of the stand-in chips: a small picture and a name of ordinary length, like the shop's own lines. */
const CHIPS = [148, 162, 196, 150];

/** The category chips while they load: the same 40 px chips in the same 56 px row as `CategoryBand`, edge to edge on a phone. */
export function BandSkeleton({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`-mx-4 flex items-center gap-2 overflow-hidden px-4 py-2 sm:mx-0 sm:px-0 ${className}`}>
      {CHIPS.map((w) => <Skeleton key={w} className="h-10 shrink-0 rounded-xl" style={{ width: w }} />)}
    </div>
  );
}

/**
 * Shared skeleton for category and search listings. Mirrors the real layout (compact bar, the category
 * chips, the page heading, the Filters/Sort toolbar, count line, product grid) so the content replaces it
 * in place. It used to draw the old picture-over-name band (66 px against the chips' 56 px) and no heading
 * on a category page, so the grid moved down by about 40 px when the products arrived.
 */
export function ListingSkeleton({ chips, search, toolbar = true }: { /** A category page: it has a heading line under the chips. */ chips?: boolean; search?: boolean; /** The Categories screen has the chips but no Filters/Sort row. */ toolbar?: boolean }) {
  return (
    <div data-route-loading="" role="status" aria-label="Loading products" className="px-4 pt-1 sm:px-0">
      <div className="sticky top-0 z-30 -mx-4 -mt-1 flex min-h-14 items-center gap-2 border-b border-line bg-card px-3 lg:hidden sm:mx-0">
        <Skeleton className="h-9 w-9 rounded-full" />
        {search ? <Skeleton className="h-11 flex-1 rounded-md" /> : <Skeleton className="h-4 w-1/2" />}
        <Skeleton className="h-9 w-9 rounded-full" />
      </div>
      <BandSkeleton className="lg:mt-3" />
      {search || chips ? <Skeleton className="mb-1 mt-3 h-6 w-2/3" /> : null}
      {toolbar ? (
        <>
          <div className="mb-2 flex items-center gap-2 overflow-hidden py-2"><Skeleton className="h-10 w-24 shrink-0 rounded-full" /><Skeleton className="h-10 w-20 shrink-0 rounded-full" /><Skeleton className="h-10 w-24 shrink-0 rounded-full" /><Skeleton className="h-10 w-24 shrink-0 rounded-full" /></div>
          <Skeleton className="mb-2.5 h-4 w-20" />
        </>
      ) : <div className="flex h-[60px] items-center justify-between pb-1.5 pt-2.5"><Skeleton className="h-5 w-40" /><Skeleton className="h-4 w-16" /></div>}
      <ProductGridSkeleton count={6} />
    </div>
  );
}
