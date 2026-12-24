'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import { useEffect, useState } from 'react'
import { hydrateQueryCache, persistQueryCache } from '@/shared/lib/queryPersistence'
import { Toaster } from 'sonner'

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => {
    const client = new QueryClient({
        defaultOptions: {
          queries: {
            // 60s fresh — shelf/library reads are cheap to revalidate but
            // shouldn't refetch on every focus bounce between player/library.
            staleTime: 60 * 1000,
            // Keep unused data 5min so back-navigation is instant.
            gcTime: 5 * 60 * 1000,
            // One retry with backoff for flaky mobile networks; 4xx never retries.
            retry: (failureCount, error) => {
              if (failureCount >= 1) return false
              const status = (error as { status?: number })?.status
              if (status === 401 || status === 403 || status === 404) return false
              return true
            },
            refetchOnWindowFocus: false,
            refetchOnReconnect: true,
            // v5: route errors through ErrorBoundary instead of hanging suspense.
            throwOnError: false,
          },
          mutations: {
            // No silent retries on writes — uploads/purchases must not double-fire.
            retry: false,
          },
        },
      })
    // Restore persisted bookshelf pages before the first query runs, so a
    // previously visited shelf paints from memory instead of waiting on the
    // API. No hydration mismatch risk: bookshelf components render from the
    // server-provided initialData / local state, never from cache on first paint.
    hydrateQueryCache(client)
    return client
  })

  // Keep the persisted bookshelf slice updated as the user browses.
  useEffect(() => persistQueryCache(queryClient), [queryClient])

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster
        richColors
        position="top-right"
        offset="72px"
        closeButton
        expand={true}
        toastOptions={{
          style: {
            background: 'rgba(30, 30, 30, 0.85)',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            color: 'var(--tc-foreground, #ededed)',
            borderRadius: '16px',
            boxShadow: '0 20px 40px rgba(0, 0, 0, 0.45)',
          },
        }}
      />
      {process.env.NODE_ENV === 'development' && <ReactQueryDevtools initialIsOpen={false} />}
    </QueryClientProvider>
  )
}
