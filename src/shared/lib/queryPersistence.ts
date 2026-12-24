import type { QueryClient } from '@tanstack/react-query'

/**
 * Tiny localStorage persistence for the bookshelf query cache.
 *
 * The server already streams page 0 on a cold load, so this is not a
 * substitute for that — it makes client-side navigation (shelf -> item ->
 * back, or switching between shelves) instant even when the API is slow,
 * because the last known pages are already in memory on boot.
 *
 * Only `['bookshelf', ...]` queries are persisted: they are per-user list
 * data with no secrets, and they are the large payloads worth restoring.
 * Everything else (auth, player state, mutations) stays in memory where it
 * belongs. Entries older than the TTL are dropped on read.
 */

const STORAGE_KEY = 'abp.query-cache.v1'
const TTL_MS = 10 * 60 * 1000 // mirrors the 10-min bookshelf staleTime
const MAX_ENTRIES = 40

interface PersistedEntry {
  key: readonly unknown[]
  data: unknown
  updatedAt: number
}

interface PersistedShape {
  savedAt: number
  entries: PersistedEntry[]
}

function isPersistableKey(key: readonly unknown[]): boolean {
  return key[0] === 'bookshelf'
}

function safeParse(raw: string | null): PersistedShape | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as PersistedShape
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) return null
    if (typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > TTL_MS) return null
    return parsed
  } catch {
    return null
  }
}

/** Restore persisted queries into the client before the first render. */
export function hydrateQueryCache(queryClient: QueryClient): void {
  if (typeof window === 'undefined') return
  const shape = safeParse(window.localStorage.getItem(STORAGE_KEY))
  if (!shape) return
  for (const entry of shape.entries) {
    if (!Array.isArray(entry.key) || !isPersistableKey(entry.key)) continue
    queryClient.setQueryData(entry.key, entry.data, { updatedAt: entry.updatedAt })
  }
}

/** Persist the whole bookshelf slice (debounced). Returns an unsubscribe fn. */
export function persistQueryCache(queryClient: QueryClient): () => void {
  if (typeof window === 'undefined') return () => {}

  let timer: ReturnType<typeof setTimeout> | null = null

  const write = () => {
    timer = null
    try {
      const entries: PersistedEntry[] = []
      for (const query of queryClient.getQueryCache().getAll()) {
        if (!isPersistableKey(query.queryKey)) continue
        if (query.state.data === undefined) continue
        entries.push({
          key: query.queryKey,
          data: query.state.data,
          updatedAt: query.state.dataUpdatedAt || Date.now(),
        })
      }
      if (entries.length === 0) return
      const payload: PersistedShape = {
        savedAt: Date.now(),
        entries: entries.slice(-MAX_ENTRIES),
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Quota exceeded or storage disabled — persistence is a nice-to-have.
    }
  }

  const schedule = () => {
    if (timer) return
    timer = setTimeout(write, 250)
  }

  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' || event.type === 'added') schedule()
  })

  window.addEventListener('pagehide', write)

  return () => {
    if (timer) clearTimeout(timer)
    unsubscribe()
    window.removeEventListener('pagehide', write)
  }
}
