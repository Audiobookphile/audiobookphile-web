import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { buildBookshelfPageQueryParams, BOOKSHELF_PAGE_SIZE } from '@/features/library/lib/bookshelfPagination'
import {
  getLibraries,
  getLibraryAuthors,
  getLibraryCollections,
  getLibraryItems,
  getLibraryPlaylists,
  getLibrarySeries,
} from '@/shared/lib/api'
import { resolveLibraryFromParam } from '@/shared/lib/library-slugs'
import { BookshelfGridSkeleton } from '@/shared/ui/ShelfSkeleton'
import { BookshelfPageResponse, EntityType } from '@/types/api'
import BookshelfClient from './BookshelfClient'

export const dynamic = 'force-dynamic'

// TODO: Cache Components adoption. Refactor this route so this opt-out can be removed.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components

async function fetchInitialData(
  entityType: EntityType,
  libraryId: string,
  searchParams: { [key: string]: string | string[] | undefined }
): Promise<BookshelfPageResponse | null> {
  const params = new URLSearchParams()
  Object.entries(searchParams).forEach(([key, value]) => {
    if (value === undefined) return
    if (Array.isArray(value)) {
      value.forEach((v) => params.append(key, v))
    } else {
      params.append(key, value)
    }
  })
  const query = params.toString()
  // The exact same query-string builder the client hook uses, so the
  // hydrated first page lands on the same TanStack Query key.
  const queryParams = buildBookshelfPageQueryParams(entityType, query, 0, BOOKSHELF_PAGE_SIZE)

  try {
    switch (entityType) {
      case 'items':
        return await getLibraryItems(libraryId, queryParams)
      case 'series':
        return await getLibrarySeries(libraryId, queryParams)
      case 'collections':
        return await getLibraryCollections(libraryId, queryParams)
      case 'playlists':
        return await getLibraryPlaylists(libraryId, queryParams)
      case 'authors':
        return await getLibraryAuthors(libraryId, queryParams)
      default:
        return null
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'UnauthorizedError') {
      redirect('/login')
    }
    console.error(`Failed to fetch initial data for ${entityType}:`, error)
    return null
  }
}

/**
 * Resolves the shelf and fetches page 0. Its own component so the route can
 * stream the grid skeleton before this data resolves: the skeleton is
 * committed immediately, page 0 streams in behind it and hydrates the client
 * query cache without a second round trip.
 */
async function EntityPageData({
  libraryParam,
  entityType,
  resolvedSearchParams,
}: {
  libraryParam: string
  entityType: EntityType
  resolvedSearchParams: { [key: string]: string | string[] | undefined }
}) {
  let libraryId = libraryParam
  try {
    // React-cached: shares the layout's /api/libraries call in this request.
    const response = await getLibraries()
    const libraries = Array.isArray(response?.libraries) ? response.libraries : []
    const resolved = resolveLibraryFromParam(libraryParam, libraries)
    if (resolved) {
      libraryId = resolved.library.id
    }
  } catch (err) {
    // Layout already resolves/redirects unknown slugs; keep the raw param as a
    // best-effort libraryId only when the param is already a UUID.
    console.error('Failed to resolve library param for entity page', err)
  }

  const initialData = await fetchInitialData(entityType, libraryId, resolvedSearchParams)

  return <BookshelfClient key={entityType} entityType={entityType} initialData={initialData} />
}

export default async function EntityPage({
  params,
  searchParams,
}: {
  params: Promise<{ library: string; entityType: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const { library: libraryParam, entityType: entityTypeString } = await params
  const resolvedSearchParams = await searchParams
  const entityType = entityTypeString as EntityType

  return (
    <div className="h-full w-full">
      <Suspense fallback={<BookshelfGridSkeleton cards={24} />}>
        <EntityPageData
          libraryParam={libraryParam}
          entityType={entityType}
          resolvedSearchParams={resolvedSearchParams}
        />
      </Suspense>
    </div>
  )
}
