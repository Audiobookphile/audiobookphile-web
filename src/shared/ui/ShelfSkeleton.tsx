import { mergeClasses } from '@/shared/lib/merge-classes'

/**
 * Self-contained shelf skeleton.
 *
 * Used as a route-level `loading.tsx` fallback and as the streamed fallback
 * for the library page. It deliberately uses plain CSS sizes and the shared
 * `.skeleton` shimmer so it renders before any provider, font or dataset has
 * loaded — a skeleton that has to wait for context is not a skeleton.
 *
 * Geometry is the real card geometry — a portrait cover (192px tall / 1.6
 * aspect = 120px wide at the default card size, mobile capped to 5/6) with
 * two text lines underneath, inside the same 0.5em horizontal margins the
 * shelf row uses. Matching the final box is what keeps CLS at zero when the
 * books land.
 */
interface ShelfSkeletonProps {
  rows?: number
  cardsPerRow?: number
  className?: string
}

function CardSkeleton() {
  return (
    <div className="mx-2e shrink-0">
      <div className="skeleton box-shadow-book h-[10rem] w-[6.25rem] rounded-sm sm:h-[12rem] sm:w-[7.5rem]" />
      <div className="skeleton mt-2.5 h-3 w-[78%] rounded-full" />
      <div className="skeleton mt-1.5 h-2.5 w-[52%] rounded-full" />
    </div>
  )
}

export default function ShelfSkeleton({ rows = 3, cardsPerRow = 8, className }: ShelfSkeletonProps) {
  return (
    <div className={mergeClasses('w-full pb-20', className)} aria-busy="true" aria-live="polite" role="status">
      <span className="sr-only">Loading books</span>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div key={rowIndex} className="mb-4">
          {/* Cards row: same padding + top offset as BookShelfRow */}
          <div className="flex w-full items-start overflow-hidden pt-6 pl-4 md:pl-8">
            {Array.from({ length: cardsPerRow }).map((_, cardIndex) => (
              <CardSkeleton key={cardIndex} />
            ))}
          </div>
          {/* Placard + shelf divider */}
          <div className="relative">
            <div className="relative top-0 left-4 z-30 inline-flex md:left-8">
              <div className="skeleton h-[1.5em] w-32 rounded-full" />
            </div>
            <div className="h-6e w-full bg-white/5" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Grid variant for the bookshelf entity pages (/items, /series, /authors, ...). */
export function BookshelfGridSkeleton({ cards = 24 }: { cards?: number }) {
  return (
    <div className="h-full w-full overflow-hidden px-4 py-6 md:px-8" aria-busy="true" aria-live="polite" role="status">
      <span className="sr-only">Loading books</span>
      <div className="flex flex-wrap gap-6">
        {Array.from({ length: cards }).map((_, index) => (
          <CardSkeleton key={index} />
        ))}
      </div>
    </div>
  )
}

/** Chrome-level fallback for the (main) layout's Suspense boundary. */
export function AppShellSkeleton() {
  return (
    <div className="page-wrapper relative flex overflow-hidden" aria-busy="true" aria-live="polite" role="status">
      <span className="sr-only">Loading</span>
      {/* Side rail */}
      <div className="hidden w-16 shrink-0 flex-col items-center gap-4 border-r border-white/5 py-6 sm:flex">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="skeleton h-8 w-8 rounded-full" />
        ))}
      </div>
      <div className="min-w-0 flex-1">
        {/* Toolbar */}
        <div className="flex h-10 items-center border-b border-white/5 px-4">
          <div className="skeleton h-4 w-24 rounded-full" />
        </div>
        <div className="p-4 md:p-8">
          <ShelfSkeleton rows={3} cardsPerRow={7} />
        </div>
      </div>
    </div>
  )
}
