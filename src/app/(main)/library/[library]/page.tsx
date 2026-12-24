import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { getLibraries } from '@/shared/lib/api'
import { normalizeShelves } from '@/shared/lib/library-shelves'
import { getLibrarySlug, resolveLibraryFromParam } from '@/shared/lib/library-slugs'
import { apiFetch } from '@/shared/lib/api/client'
import ShelfSkeleton from '@/shared/ui/ShelfSkeleton'
import type { PersonalizedShelf } from '@/types/api'
import LibraryClient from './LibraryClient'

export const dynamic = 'force-dynamic'

// See: https://nextjs.org/docs/app/guides/adopting-partial-prefetching

// TODO: Cache Components adoption. Refactor this route so this opt-out can be removed.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components

// Continue Listening and personalized shelves are per-user and per-session —
// never serve a cached version. Force dynamic rendering so every page load
// hits the edge function with fresh progress data.

/**
 * Resolves the personalized shelves and streams them in.
 *
 * Kept as its own component so the page can commit the document shell and
 * suspend only here: the layout chrome (app bar, side rail, toolbar) paints
 * while the shelves are still travelling, and the skeleton holds the exact
 * shelf geometry so nothing shifts when the covers land.
 */
async function LibraryShelves({ libraryId }: { libraryId: string }) {
  const personalizedResult = await apiFetch<PersonalizedShelf[]>(
    `/api/libraries/${libraryId}/personalized?include=rssfeed,share`,
    {}
  )

  const personalizedData = personalizedResult.ok ? personalizedResult.data : undefined
  const shelves: PersonalizedShelf[] = normalizeShelves(personalizedData)

  if (!personalizedResult.ok && !Array.isArray(personalizedData)) {
    return (
      <div className="flex w-full flex-col items-center justify-center p-12 text-center">
        <p className="text-lg font-medium">Unable to load library</p>
        <p className="mt-2 text-sm text-gray-500">
          There was a problem fetching your library data. Try refreshing the page.
        </p>
      </div>
    )
  }

  return <LibraryClient personalized={shelves} />
}

export default async function LibraryPage({ params }: { params: Promise<{ library: string }> }) {
  const { library: paramValue } = await params

  // Resolve (and canonicalise) the library *outside* the Suspense boundary.
  // `redirect()` thrown while a boundary is already streaming has to travel as
  // a client-side navigation and can leave the streamed page empty; resolving
  // here keeps the UUID -> slug redirect on the normal server path. The
  // libraries read is React-cached, so the layout's call in this same request
  // is reused rather than hitting the edge function twice.
  let libraryId = paramValue
  try {
    const response = await getLibraries()
    const libraries = Array.isArray(response?.libraries) ? response.libraries : []
    const resolved = resolveLibraryFromParam(paramValue, libraries)
    if (resolved) {
      if (resolved.isUuidRedirect) {
        const canonicalSlug = getLibrarySlug(resolved.library, libraries)
        redirect(`/library/${canonicalSlug}`)
      }
      libraryId = resolved.library.id
    }
  } catch (err) {
    if (
      err &&
      typeof err === 'object' &&
      'digest' in err &&
      String((err as { digest?: string }).digest).includes('NEXT_REDIRECT')
    ) {
      throw err
    }
    // Unknown slug: fall through so the personalized fetch renders the error state.
  }

  return (
    <div className="w-full">
      <Suspense fallback={<ShelfSkeleton rows={3} cardsPerRow={7} />}>
        <LibraryShelves libraryId={libraryId} />
      </Suspense>
    </div>
  )
}
