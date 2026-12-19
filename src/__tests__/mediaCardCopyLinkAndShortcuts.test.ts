import { describe, expect, it } from 'bun:test'
import { SHORTCUTS_TOGGLE_EVENT, dispatchShortcutsToggle } from '@/features/player/lib/shortcutEvents'
import {
  DEFAULT_SITE_ORIGIN,
  buildLibraryItemPath,
  buildLibraryItemUrl,
  normalizeOrigin,
} from '@/shared/lib/item-links'

/**
 * These tests exercise the real helpers the card menu and the shortcuts launcher
 * use, rather than re-implementing them next to the assertion -- a local copy
 * passes forever while the shipped code drifts.
 */
describe('item links', () => {
  it('builds a canonical item path', () => {
    expect(buildLibraryItemPath('lib-default', 'item-dune-1')).toBe('/library/lib-default/item/item-dune-1')
  })

  it('percent-encodes segments so an id containing a slash still round-trips', () => {
    expect(buildLibraryItemPath('lib/1', 'item#2')).toBe('/library/lib%2F1/item/item%232')
  })

  it('builds an absolute url from an explicit origin', () => {
    expect(buildLibraryItemUrl({ origin: 'https://audiobookphile.app', libraryId: 'lib-a', itemId: 'book-42' })).toBe(
      'https://audiobookphile.app/library/lib-a/item/book-42'
    )
  })

  it('preserves a non-default port on a self-hosted instance', () => {
    expect(buildLibraryItemUrl({ origin: 'http://192.168.1.10:8080', libraryId: 'lib', itemId: 'x' })).toBe(
      'http://192.168.1.10:8080/library/lib/item/x'
    )
  })

  it('drops trailing slashes, paths and query strings from the origin', () => {
    expect(normalizeOrigin('https://demo.audiobookphile.app///')).toBe('https://demo.audiobookphile.app')
    expect(normalizeOrigin('https://demo.audiobookphile.app/settings/library?tab=2')).toBe(
      'https://demo.audiobookphile.app'
    )
  })

  it('falls back to the public origin instead of emitting "undefined/..." or "null/..."', () => {
    expect(normalizeOrigin(undefined)).toBe(DEFAULT_SITE_ORIGIN)
    expect(normalizeOrigin(null)).toBe(DEFAULT_SITE_ORIGIN)
    expect(normalizeOrigin('')).toBe(DEFAULT_SITE_ORIGIN)
    expect(normalizeOrigin('not a url')).toBe(DEFAULT_SITE_ORIGIN)
  })
})

describe('shortcuts toggle event', () => {
  it('dispatches the documented event name', () => {
    expect(SHORTCUTS_TOGGLE_EVENT).toBe('audiobookphile:toggle-shortcuts')
  })

  it('reaches a listener registered on the same event bus', () => {
    const bus = new EventTarget()
    let fired = 0
    const listener = () => {
      fired += 1
    }
    bus.addEventListener(SHORTCUTS_TOGGLE_EVENT, listener)

    expect(dispatchShortcutsToggle(bus)).toBe(true)
    expect(fired).toBe(1)

    bus.removeEventListener(SHORTCUTS_TOGGLE_EVENT, listener)
    dispatchShortcutsToggle(bus)
    expect(fired).toBe(1)
  })

  it('reports that nothing was dispatched when there is no event bus', () => {
    // Server render and unit tests have no `window`; the trigger must not throw.
    expect(dispatchShortcutsToggle(undefined)).toBe(typeof window !== 'undefined')
  })
})
