/**
 * Canonical deep links for library items, and the clipboard write that puts one
 * on the user's clipboard.
 *
 * Two rules live here because they were previously duplicated (and slightly
 * different) at every call site that needed to link to an item:
 *
 * 1. An item URL is `<origin>/library/<libraryId>/item/<itemId>`. The route
 *    segment is the library *id*, not the slug -- `/library/[library]` resolves
 *    both (see `resolveLibraryFromParam`), but a shared link must not depend on
 *    a slug that changes when the library is renamed.
 *
 * 2. Segments are percent-encoded. Library and item ids are UUIDs today, so this
 *    is a no-op for the data this app stores; it is here so a future id format
 *    with a `/` or `#` in it produces a working link instead of a broken one.
 */

/** Origin used when there is no browser to read one from (SSR, tests). */
export const DEFAULT_SITE_ORIGIN = 'https://audiobookphile.app'

/**
 * Reduce any origin-ish string to `scheme://host[:port]`.
 *
 * Trailing slashes, paths and credentials are dropped, so a value copied from
 * an address bar (`https://example.com/settings/library`) still yields the site
 * root rather than a URL with the current page baked into it. An unparseable
 * value falls back to the public origin instead of producing `undefined/...`.
 */
export function normalizeOrigin(origin?: string | null): string {
  if (!origin) return DEFAULT_SITE_ORIGIN
  try {
    const { protocol, host } = new URL(origin)
    if (!protocol || !host) return DEFAULT_SITE_ORIGIN
    return `${protocol}//${host}`
  } catch {
    return DEFAULT_SITE_ORIGIN
  }
}

/** In-app path for one library item. Pair with `normalizeOrigin` for an absolute URL. */
export function buildLibraryItemPath(libraryId: string, itemId: string): string {
  return `/library/${encodeURIComponent(libraryId)}/item/${encodeURIComponent(itemId)}`
}

export interface LibraryItemUrlOptions {
  libraryId: string
  itemId: string
  /** Defaults to `window.location.origin` in a browser, otherwise the public origin. */
  origin?: string | null
}

/**
 * Absolute URL for one library item. This is what the copy-link action writes to
 * the clipboard, so it has to be the exact URL the app would route to.
 */
export function buildLibraryItemUrl({ libraryId, itemId, origin }: LibraryItemUrlOptions): string {
  const resolved = origin ?? (typeof window === 'undefined' ? undefined : window.location.origin)
  return `${normalizeOrigin(resolved)}${buildLibraryItemPath(libraryId, itemId)}`
}

/**
 * Copy text to the clipboard and report whether it worked.
 *
 * `navigator.clipboard` is asynchronous, permission-gated, and absent in a
 * non-secure context (an `http://` self-hosted instance on a LAN is a supported
 * deployment here). It can also reject after the user gesture that authorised it
 * has passed -- e.g. while a transition is in flight. Returning a boolean rather
 * than swallowing the error is what lets the caller tell the user the truth
 * instead of showing "Copied" for a copy that never happened.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false

  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text)
      return true
    } catch {
      // Permission denied or insecure context: fall through to the legacy path.
    }
  }

  return copyTextWithSelection(text)
}

/**
 * Pre-Clipboard-API fallback: select a hidden textarea and ask the document to
 * copy the selection. Deprecated but still the only synchronous copy that works
 * without a secure context.
 */
function copyTextWithSelection(text: string): boolean {
  if (typeof document === 'undefined') return false

  const selection = document.createElement('textarea')
  selection.value = text
  selection.setAttribute('readonly', '')
  selection.style.position = 'fixed'
  selection.style.top = '0'
  selection.style.opacity = '0'
  document.body.appendChild(selection)

  try {
    selection.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    selection.remove()
  }
}
