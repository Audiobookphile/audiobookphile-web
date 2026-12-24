'use client'

import { mergeClasses } from '@/shared/lib/merge-classes'

interface BookShelfGridProps {
  title: string
  children: React.ReactNode
  className?: string
}

export default function BookShelfGrid({ title, children, className }: BookShelfGridProps) {
  return (
    <div className={mergeClasses('content-visibility-auto relative mb-12 w-full', className)}>
      <div className="relative mb-6">
        <div className="categoryPlacard relative top-0 left-4 z-30 inline-flex max-w-sm transform md:left-8">
          <div className="flex h-full w-full items-center justify-center rounded-full border border-white/10 bg-background/80 px-4 py-1 shadow-md backdrop-blur-xl">
            <h2 className="text-[10px] font-black tracking-[0.2em] text-foreground/90 uppercase">{title}</h2>
          </div>
        </div>
        <div className="absolute top-0 right-0 left-0 z-5 h-px w-full bg-white/5"></div>
      </div>

      {/* No entrance animation: the grid often holds the LCP card, and fading
          the whole shelf from opacity 0 delays the largest paint on every
          navigation. Cards animate in individually instead. */}
      <div className="grid grid-cols-2 gap-4 px-4 sm:grid-cols-3 md:grid-cols-4 md:px-8 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
        {children}
      </div>
    </div>
  )
}
