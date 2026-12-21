/**
 * Shared helpers for the playback e2e guards.
 *
 * Both play-button.spec.ts and playback-progress.spec.ts need to reach a book
 * that genuinely has audio in storage, and they must do it the same way. Only
 * 27 of 100 books in this library have audio; the other 73 are *correctly*
 * rendered without a Play button. So "grab the first card" is flaky by
 * construction, and asserting a Play button on an unplayable book would be
 * asserting a bug.
 *
 * The rule these helpers enforce: find a card that the shelf itself advertises
 * as playable, and derive the item id from that card's own cover URL. The
 * target then comes from what the UI actually renders, not from a hardcoded id
 * that would rot.
 */
import type { Locator, Page } from '@playwright/test'

/** Navigate without hanging on long-poll / analytics sockets that never idle. */
export async function gotoStable(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => {})
}

/** The player panel only mounts once a stream item is set. */
export function playerPanel(page: Page): Locator {
  return page.locator('.glassmorphism.fixed.bottom-0')
}

/** The player mounts one <audio> element onto <body>; see LocalAudioPlayer. */
export function audioElement(page: Page): Locator {
  return page.locator('#audio-player')
}

export async function dismissPlayerIfOpen(page: Page): Promise<void> {
  const pause = page.getByRole('button', { name: 'Pause', exact: true }).first()
  if (await pause.isVisible().catch(() => false)) {
    await pause.click().catch(() => {})
    await page.waitForTimeout(500)
  }
}

/**
 * Rewinds to the start when the saved position is the end of the track.
 *
 * An account whose progress on an item is at 100% resumes at `duration`:
 * playback plays for a fraction of a second, fires `ended`, and the player
 * moves to FINISHED and unmounts the `<audio>` element. That is correct
 * behaviour for a finished book, but every spec that asserts "the playhead is
 * still advancing" then fails for a reason that has nothing to do with the
 * player. Rewinding makes the test independent of the account's saved state.
 */
export async function rewindIfResumingAtEnd(page: Page): Promise<void> {
  const audio = audioElement(page)
  // Duration is NaN until metadata loads; give it a moment.
  const read = async (): Promise<{ currentTime: number; duration: number } | null> =>
    audio
      .evaluate((el) => {
        const a = el as HTMLAudioElement
        return Number.isFinite(a.duration) && a.duration > 0
          ? { currentTime: a.currentTime, duration: a.duration }
          : null
      })
      .catch(() => null)

  let state: { currentTime: number; duration: number } | null = null
  for (let i = 0; i < 20 && !state; i++) {
    await page.waitForTimeout(250)
    state = await read()
  }
  if (!state) return
  // 10s of runway is plenty for the advance-and-keep-advancing assertions.
  if (state.duration - state.currentTime > 10) return

  const slider = page.getByRole('slider', { name: 'Playback position' }).first()
  const box = await slider.boundingBox().catch(() => null)
  if (!box) return
  await page.mouse.click(box.x + 3, box.y + box.height / 2)
  await page.waitForTimeout(600)
}

/**
 * Starts playback and waits for the player to mount.
 *
 * Starting playback is a server round trip: the Play button asks the
 * backend for a session, and the player mounts once it has one. The
 * backend that serves the library also serves the session, and it returns
 * 500s under load -- measured at 50 errors during one gate run and 12
 * during another, with the number of playback failures tracking it
 * closely. When the session call 500s, the click does nothing at all and
 * the panel never appears.
 *
 * That is a transient failure in a dependency, not a defect in the Play
 * button, so the click is retried. It is a *setup* retry: the assertions
 * that follow -- the panel is mounted, the audio element exists, the
 * playhead moves -- are still made exactly once, against whatever the
 * retry achieved. A Play button that is genuinely broken fails every
 * attempt, so the test still fails.
 *
 * The login in tests/e2e/fixtures.ts already retries for the same reason.
 *
 * The time budget is the same as the single long wait it replaces: three
 * attempts of twenty seconds each, where there was one wait of sixty. The
 * same worst case, three chances instead of one.
 */
export async function startPlayback(
  page: Page,
  options: { attempts?: number; failureMessage?: string } = {}
): Promise<void> {
  const attempts = options.attempts ?? 3

  for (let attempt = 1; attempt <= attempts; attempt++) {
    // A panel that mounted after the previous attempt gave up still counts.
    if (
      await playerPanel(page)
        .isVisible()
        .catch(() => false)
    ) {
      return
    }

    await waitForHydration(page)
    await page.getByRole('button', { name: 'Play', exact: true }).first().click()

    const mounted = await playerPanel(page)
      .waitFor({ state: 'visible', timeout: 20_000 })
      .then(() => true)
      .catch(() => false)

    if (mounted) {
      const hasAudio = await audioElement(page)
        .waitFor({ state: 'attached', timeout: 30_000 })
        .then(() => true)
        .catch(() => false)

      if (!hasAudio) {
        throw new Error('the player panel mounted but no <audio> element was ever created, so nothing can decode')
      }
      await rewindIfResumingAtEnd(page)
      return
    }

    if (attempt < attempts) {
      await page.waitForTimeout(1_000)
    }
  }

  throw new Error(
    options.failureMessage ??
      `Clicking Play did not mount the player panel after ${attempts} attempts. The backend serves the ` +
        `playback session and it returns 500s under load, so the click does nothing; check the dev server log ` +
        `for ApiError before treating this as a product failure.`
  )
}

/**
 * Waits until the server-rendered Play button has been hydrated by React.
 *
 * The button is in the SSR markup, so `toBeVisible()` resolves before the
 * client bundle has attached its click handler. On WebKit -- where hydration
 * lags first paint -- a click in that window is a silent no-op: no session is
 * requested, the player never mounts, and the test blames the Play button.
 * React attaches `__reactProps$...`/`__reactFiber$...` to the DOM node it owns,
 * so their presence is a positive signal that the subtree is interactive.
 */
export async function waitForHydration(page: Page): Promise<void> {
  await page
    .waitForFunction(
      () => {
        const btn = Array.from(document.querySelectorAll('button')).find(
          (b) => (b.getAttribute('aria-label') || '').trim() === 'Play'
        )
        return !!btn && Object.keys(btn).some((k) => k.startsWith('__reactProps$'))
      },
      undefined,
      { timeout: 30_000 }
    )
    .catch(() => {})
}

/**
 * Waits until the shelf has rendered at least `minimum` visible cards.
 *
 * The bookshelf appends cards in batches and hydrates them progressively; on
 * WebKit a scan that ran on first paint could see a single card, find no Play
 * button on it, and fail as "the shelf advertises no playable book at all"
 * while the rest of the shelf was still arriving. Waits for a small quorum
 * and lets the last batch settle; a library genuinely smaller than `minimum`
 * moves on after the timeout so the caller can still assert its own truth.
 */
export async function waitForShelfCards(page: Page, minimum = 3, timeout = 30_000): Promise<void> {
  await page
    .waitForFunction(
      (min) => {
        const visible = Array.from(document.querySelectorAll('.group.h-full')).filter((el) => {
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.height > 0
        })
        return visible.length >= min
      },
      minimum,
      { timeout }
    )
    .catch(() => {})
  await page.waitForTimeout(300)
}

/**
 * Finds an item id that the shelf itself advertises as playable, and returns
 * it together with the Play button that proved it.
 */
export async function findPlayableCard(page: Page): Promise<{ itemId: string; playButton: Locator }> {
  // `:visible` matters: the shelf renders one zero-height `.group.h-full` row
  // ahead of the real cards, so `.first()` on the bare class picks an element
  // with no box and every assertion on it fails as "hidden" on mobile.
  // Poll the shelf for up to 30s rather than scanning once: cards arrive in
  // batches, and a single pass on a half-rendered shelf is a flaky failure
  // that blames the product for a timing race in the test.
  const deadline = Date.now() + 30_000
  let count = 0
  do {
    const cards = page.locator('.group.h-full:visible')
    count = await cards.count()
    for (let i = 0; i < count; i++) {
      const card = cards.nth(i)
      await card.hover().catch(() => {})
      await page.waitForTimeout(150)
      const play = card.getByRole('button', { name: 'Play', exact: true }).first()
      if (!(await play.isVisible().catch(() => false))) continue
      const src = await card.locator('img[src*="/api/items/"]').first().getAttribute('src')
      const itemId = src?.match(/\/api\/items\/([0-9a-f-]{36})\/cover/)?.[1]
      if (itemId) return { itemId, playButton: play }
    }
    await page.waitForTimeout(500)
  } while (Date.now() < deadline)
  throw new Error(`no playable card found among ${count} cards: the shelf advertises no playable book at all`)
}

/**
 * Resolves the signed-in user's default bookshelf path, e.g.
 * `/library/public-domain-classics`.
 *
 * The shelf segment is the library's own slug, not a fixed `books` word, so a
 * hardcoded `/library/books` only works on an instance whose library happens to
 * be named "Books" -- everywhere else it falls through to `/login` and every
 * spec in this file fails on the login page before reaching a player. `/library`
 * redirects to the user's default library, so ask the app for the path instead
 * of guessing it.
 */
export async function resolveShelfPath(page: Page): Promise<string> {
  // A hard navigation on a Supabase session that is mid-refresh can come back
  // as a redirect to /login (token rotation invalidates the older copy), which
  // has nothing to do with the shelf. Retry before calling it a missing
  // default library -- the second attempt runs after the refresh has landed.
  let path = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    // `/library` answers with a redirect, and WebKit rejects the goto that the
    // redirect lands on ("interrupted by another navigation"). The redirect is
    // the point, so swallow it and read the URL we ended up on.
    await gotoStable(page, '/library').catch(() => {})
    await page.waitForURL((url) => /^\/library\/[^/]+\/?$/.test(url.pathname), { timeout: 30_000 }).catch(() => {})
    path = new URL(page.url()).pathname.replace(/\/+$/, '')
    if (/^\/library\/[^/]+$/.test(path)) return path
    await page.waitForTimeout(1_500)
  }
  throw new Error(
    `/library did not resolve to a shelf (landed on ${path || 'an unknown URL'} after 3 attempts): ` +
      `either the signed-in user has no default library, or the session was dropped mid-run`
  )
}

/**
 * Walks the real user path to an item page for a book that has audio:
 * the default shelf -> find a playable card -> the item's own page.
 *
 * Returns the item id. The shelf path is resolved from the app rather than
 * hardcoded, and the library segment is read back from the current URL, so this
 * keeps working when the library is renamed or the shelf moves.
 */
export async function openPlayableItemPage(page: Page): Promise<string> {
  const shelf = await resolveShelfPath(page)
  await gotoStable(page, shelf)
  await page
    .locator('.group.h-full:visible')
    .first()
    .waitFor({ state: 'visible', timeout: 60_000 })
    .catch(() => {
      throw new Error(`No cards rendered on ${shelf} after waiting`)
    })
  await waitForShelfCards(page)

  const { itemId } = await findPlayableCard(page)
  const libraryId = new URL(page.url()).pathname.split('/')[2] ?? ''
  await page.goto(`/library/${libraryId}/item/${itemId}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  })

  // The item page streams: it renders a "Loading..." shell and fills in once
  // the item query resolves, so waiting on the Play button is both the
  // synchronisation point and the playability assertion.
  const play = page.getByRole('button', { name: 'Play', exact: true }).first()
  await play.waitFor({ state: 'visible', timeout: 90_000 }).catch(() => {
    throw new Error(
      `No Play button on the item page for ${itemId}. The playability guard is likely reading a field the API does not return.`
    )
  })
  await dismissPlayerIfOpen(page)
  return itemId
}
