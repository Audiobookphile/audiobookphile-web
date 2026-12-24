import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchAuthorsAction,
  fetchCollectionsAction,
  fetchLibraryItemsAction,
  fetchPlaylistsAction,
  fetchSeriesAction,
} from '@/features/library/actions/libraryActions'
import { useLibrary } from '@/features/library/contexts/LibraryContext'
import { BOOKSHELF_PAGE_SIZE, buildBookshelfPageQueryParams } from '@/features/library/lib/bookshelfPagination'
import { useSocketEvent } from '@/shared/contexts/SocketContext'
import { BookshelfEntity, BookshelfPageResponse, EntityType, LibraryItem, MediaItemShare, RssFeed } from '@/types/api'

interface UseBookshelfDataProps {
  entityType: EntityType
  query: string // URLSearchParams string
  /** Page size used by the virtualizer; must match BOOKSHELF_PAGE_SIZE. */
  itemsPerPage: number
  /**
   * Page 0 prefetched on the server. Seeding it here means the first paint
   * after hydration is the real shelf — no client round trip, and therefore
   * no layer of skeleton cards where the books belong.
   */
  initialData?: BookshelfPageResponse | null
}

// Fetch action dispatcher based on entity type
async function fetchEntityData(entityType: EntityType, libraryId: string, queryParams: string) {
  switch (entityType) {
    case 'items':
      return fetchLibraryItemsAction(libraryId, queryParams)
    case 'series':
      return fetchSeriesAction(libraryId, queryParams)
    case 'collections':
      return fetchCollectionsAction(libraryId, queryParams)
    case 'playlists':
      return fetchPlaylistsAction(libraryId, queryParams)
    case 'authors':
      return fetchAuthorsAction(libraryId, queryParams)
  }
}

function extractResults(data: BookshelfPageResponse | null | undefined): BookshelfEntity[] {
  if (!data) return []
  if (Array.isArray(data.results)) return data.results
  if (Array.isArray(data.authors)) return data.authors
  return []
}

export function useBookshelfData({ entityType, query, initialData }: UseBookshelfDataProps) {
  const { library } = useLibrary()
  const libraryId = library.id
  const queryClient = useQueryClient()

  // Page stride is fixed (see bookshelfPagination) so the server and client
  // agree on the query key. The layout's `itemsPerPage` is intentionally not
  // read here — the constant is the single source of truth.
  const pageSize = BOOKSHELF_PAGE_SIZE

  const baseQueryKey = useMemo(() => ['bookshelf', libraryId, entityType, query], [libraryId, entityType, query])

  const seeded = useMemo(() => {
    const results = extractResults(initialData)
    if (!initialData || results.length === 0) {
      return { items: [] as (BookshelfEntity | null)[], total: 0, initialized: false }
    }
    const total = initialData.total ?? results.length
    const items: (BookshelfEntity | null)[] = Array.from({ length: total }, () => null)
    results.forEach((item, i) => {
      if (i < total) items[i] = item
    })
    return { items, total, initialized: true }
  }, [initialData])

  const [totalEntities, setTotalEntities] = useState(seeded.total)
  const [isInitialized, setIsInitialized] = useState(seeded.initialized)
  const [error, setError] = useState<Error | null>(null)
  const itemsPerPageRef = useRef(pageSize)

  useEffect(() => {
    itemsPerPageRef.current = pageSize
  }, [pageSize])

  // We maintain a sparse array of items, but we fetch them using TanStack Query per page
  const [sparseItems, setSparseItems] = useState<(BookshelfEntity | null)[]>(seeded.items)

  // Prime the TanStack Query cache with the server-rendered page 0 so the
  // first `loadPage(0)` call resolves from cache instead of the network.
  // `initialData` belongs to the query that was current when the page was
  // server-rendered — never seed it under a key the user switched to later
  // (filter/sort change), or the shelf would show the old, unfiltered page.
  const renderedKeyRef = useRef<string>(baseQueryKey.join('|'))
  const primedKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (!initialData || seeded.items.length === 0) return
    const keyId = baseQueryKey.join('|')
    if (keyId !== renderedKeyRef.current) return
    if (primedKeyRef.current === keyId) return
    primedKeyRef.current = keyId
    queryClient.setQueryData([...baseQueryKey, 'page', 0, 'limit', pageSize], initialData)
    setSparseItems(seeded.items)
    setTotalEntities(seeded.total)
    setIsInitialized(true)
  }, [baseQueryKey, initialData, pageSize, queryClient, seeded])

  const loadPage = useCallback(
    async (page: number) => {
      const limit = itemsPerPageRef.current
      if (limit <= 0) return

      const pageQueryKey = [...baseQueryKey, 'page', page, 'limit', limit]

      try {
        const data = await queryClient.fetchQuery({
          queryKey: pageQueryKey,
          queryFn: async (): Promise<BookshelfPageResponse> => {
            return await fetchEntityData(
              entityType,
              libraryId,
              buildBookshelfPageQueryParams(entityType, query, page, limit)
            )
          },
          staleTime: 10 * 60 * 1000, // 10 minutes
          gcTime: 60 * 60 * 1000, // 1 hour memory retention
        })

        const results = extractResults(data)
        const total = data?.total ?? results.length

        setTotalEntities(total)
        setIsInitialized(true)
        setError(null)

        setSparseItems((prev) => {
          let next = Array.isArray(prev) ? [...prev] : []
          if (next.length !== total) {
            next = Array.from({ length: total }, () => null)
          }

          const startIndex = page * limit
          results.forEach((item, i) => {
            if (startIndex + i < total) {
              next[startIndex + i] = item
            }
          })
          return next
        })

        // Proactively prefetch the next page for seamless scrolling performance
        const nextPage = page + 1
        if (nextPage * limit < total) {
          const nextPageQueryKey = [...baseQueryKey, 'page', nextPage, 'limit', limit]
          void queryClient.prefetchQuery({
            queryKey: nextPageQueryKey,
            queryFn: async (): Promise<BookshelfPageResponse> => {
              return await fetchEntityData(
                entityType,
                libraryId,
                buildBookshelfPageQueryParams(entityType, query, nextPage, limit)
              )
            },
            staleTime: 10 * 60 * 1000,
            gcTime: 60 * 60 * 1000,
          })
        }
      } catch (err) {
        console.error('Failed to load bookshelf page', page, err)
        setError(err instanceof Error ? err : new Error('An unknown error occurred'))
      }
    },
    [baseQueryKey, entityType, libraryId, query, queryClient]
  )

  // Invalidate when core params change. Skips the mount run so the
  // server-seeded page 0 is not wiped the instant the effect would fire.
  const lastBaseKeyRef = useRef(baseQueryKey)
  useEffect(() => {
    if (lastBaseKeyRef.current === baseQueryKey) return
    lastBaseKeyRef.current = baseQueryKey
    setSparseItems([])
    setTotalEntities(0)
    setIsInitialized(false)
    primedKeyRef.current = null
  }, [baseQueryKey])

  const updateItems = useCallback((updater: (item: BookshelfEntity) => BookshelfEntity) => {
    setSparseItems((prev) => {
      if (!Array.isArray(prev)) return prev
      let changed = false
      const next = prev.map((item) => {
        if (!item) return item
        const nextItem = updater(item)
        if (nextItem !== item) changed = true
        return nextItem
      })
      return changed ? next : prev
    })
  }, [])

  // Socket listeners
  useSocketEvent<MediaItemShare>('share_open', (share) => {
    if (entityType !== 'items') return
    updateItems((item) => {
      const li = item as LibraryItem
      if (li.media.id === share.mediaItemId) return { ...li, mediaItemShare: share }
      return item
    })
  })

  useSocketEvent<MediaItemShare>('share_closed', (share) => {
    if (entityType !== 'items') return
    updateItems((item) => {
      const li = item as LibraryItem
      if (li.media.id === share.mediaItemId) return { ...li, mediaItemShare: undefined }
      return item
    })
  })

  useSocketEvent<RssFeed>('rss_feed_open', (feed) => {
    if (entityType !== 'items' && entityType !== 'series' && entityType !== 'collections') return
    updateItems((item) => {
      if (item.id === feed.entityId) return { ...item, rssFeed: feed }
      return item
    })
  })

  useSocketEvent<RssFeed>('rss_feed_closed', (feed) => {
    if (entityType !== 'items' && entityType !== 'series' && entityType !== 'collections') return
    updateItems((item) => {
      if (item.id === feed.entityId) return { ...item, rssFeed: undefined }
      return item
    })
  })

  return {
    items: sparseItems,
    totalEntities,
    isInitialized,
    isLoading: !isInitialized,
    error,
    loadPage,
    reconcilePagesAfterUpdate: async () => null, // Placeholder for now
  }
}
