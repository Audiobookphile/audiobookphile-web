import type { EntityType } from '@/types/api'

/**
 * Bookshelf page size.
 *
 * Fixed (not derived from the measured layout) so the server-rendered first
 * page and the client-side page query use the *same* TanStack Query key.
 * That is what lets the server-prefetched page 0 hydrate straight into the
 * client cache with no second network round trip on a cold load. The
 * virtualizer still decides which pages it needs; only the stride is fixed.
 */
export const BOOKSHELF_PAGE_SIZE = 50

/**
 * The one place the bookshelf query string is built. Used by the server page
 * (initial page) and the client hook (subsequent pages) so the two can never
 * drift apart again — a drift makes the hydrated page miss the client cache
 * and re-fetch, which is exactly the cold-load waterfall this fixes.
 */
export function buildBookshelfPageQueryParams(
  entityType: EntityType,
  query: string,
  page: number,
  limit: number = BOOKSHELF_PAGE_SIZE
): string {
  const fullQuery = query ? `${query}&` : ''
  let queryParams = `${fullQuery}limit=${limit}&page=${page}&minified=1`
  if (entityType === 'items') {
    queryParams += '&include=rssfeed,numEpisodesIncomplete,share'
  }
  return queryParams
}
