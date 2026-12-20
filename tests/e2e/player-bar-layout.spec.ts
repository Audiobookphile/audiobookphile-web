/**
 * Player bar layout e2e — regression guard for the off-centre transport bug.
 *
 * The transport (play/pause) used to sit inside a `flex-1` cell of a
 * `justify-between` row, so it was only centred when the book-metadata block
 * and the right-hand controls happened to be the same width. They are not, so
 * the play button sat ~160 px left of centre at 1440 px and drifted with the
 * length of the title. The bar now uses a 3-column grid from `xl` up and a
 * wrapped stack below it, and this spec pins the invariant that matters:
 * the play/pause button's horizontal centre equals the bar's centre.
 *
 * It also asserts that no bar content runs past the viewport edge at any
 * breakpoint, which is the failure mode that shows up on phones when the
 * right-hand controls wrap.
 */
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { dismissPlayerIfOpen, openPlayableItemPage, startPlayback } from './helpers/playableItem'

// Pre-existing WCAG findings in the player chrome; this spec is about layout.
test.use({ axeEnabled: false })

const BREAKPOINTS = [1440, 1280, 1024, 768, 390]

type BarGeometry = {
  buttonCentre: number
  barCentre: number
  barHeight: number
  /** Largest `right - innerWidth` across visible descendants of the bar. */
  barChildRightOverflow: number
}

async function measureBar(page: Page): Promise<BarGeometry | null> {
  return page.evaluate(() => {
    const pause = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => (b.getAttribute('aria-label') || '').trim() === 'Pause' && b.getBoundingClientRect().bottom > 0
    )
    if (!pause) return null
    let bar: HTMLElement | null = pause
    while (bar && getComputedStyle(bar).position !== 'fixed') bar = bar.parentElement
    if (!bar) return null
    const b = pause.getBoundingClientRect()
    const barRect = bar.getBoundingClientRect()
    let worst = 0
    bar.querySelectorAll<HTMLElement>('*').forEach((el) => {
      const r = el.getBoundingClientRect()
      if (r.width > 0) worst = Math.max(worst, Math.round(r.right - innerWidth))
    })
    return {
      buttonCentre: Math.round((b.x + b.width / 2) * 10) / 10,
      barCentre: Math.round((barRect.x + barRect.width / 2) * 10) / 10,
      barHeight: Math.round(barRect.height),
      barChildRightOverflow: worst,
    }
  })
}

test('the play button sits on the centre of the player bar at every breakpoint', async ({ adminPage }) => {
  test.setTimeout(180_000)
  await openPlayableItemPage(adminPage)
  await startPlayback(adminPage)

  for (const width of BREAKPOINTS) {
    await adminPage.setViewportSize({ width, height: 900 })
    // Let the responsive classes settle and the transport re-render.
    await adminPage.waitForTimeout(400)

    const geometry = await measureBar(adminPage)
    expect(geometry, `no player bar with a Pause button at ${width}px`).not.toBeNull()

    expect(
      Math.abs(geometry!.buttonCentre - geometry!.barCentre),
      `play button is ${(geometry!.buttonCentre - geometry!.barCentre).toFixed(1)}px off the bar centre at ${width}px`
    ).toBeLessThanOrEqual(2)

    expect(
      geometry!.barChildRightOverflow,
      `bar content runs ${geometry!.barChildRightOverflow}px past the viewport at ${width}px`
    ).toBeLessThanOrEqual(0)
  }

  await dismissPlayerIfOpen(adminPage)
})
