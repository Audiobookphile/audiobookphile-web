/**
 * Media card + navigation quick actions e2e — covers the two features behind
 * issues #46 and #47, which until now only had unit coverage:
 *
 *   #47  a dedicated keyboard-shortcuts launcher in the navigation header that
 *        opens the shortcuts panel without pressing `?` on a physical keyboard
 *        (it dispatches the same `audiobookphile:toggle-shortcuts` event).
 *   #46  'Copy Item Link' in a media card's "More options" menu, which copies
 *        the canonical library item URL and confirms with a toast.
 *
 * Both drive real browser behaviour: clicking the real controls, reading the
 * real clipboard where the engine allows it, and checking what the user sees.
 */
import { expect, test } from './fixtures'
import { gotoStable, resolveShelfPath, waitForShelfCards } from './helpers/playableItem'

// The app chrome has known axe findings; this spec is about behaviour.
test.use({ axeEnabled: false })

test('the header shortcuts launcher opens the keyboard shortcuts panel', async ({ adminPage }) => {
  const shelf = await resolveShelfPath(adminPage)
  await gotoStable(adminPage, shelf)

  // The launcher is the desktop nav button; phones reach shortcuts via the
  // player bar instead, so there is nothing to click at a mobile viewport.
  const launcher = adminPage.locator('button[aria-label="Keyboard shortcuts"]:visible').first()
  const visible = await launcher.isVisible().catch(() => false)
  test.skip(!visible, 'no shortcuts launcher is visible at this viewport (mobile hides the header button)')

  const heading = adminPage.getByRole('heading', { name: 'Keyboard Shortcuts' })
  await expect(heading).toBeHidden()

  await launcher.click()
  await expect(heading, 'clicking the header shortcuts launcher did not open the shortcuts panel').toBeVisible({
    timeout: 15_000,
  })

  // Escape closes the panel again, like every other modal.
  await adminPage.keyboard.press('Escape')
  await expect(heading).toBeHidden({ timeout: 10_000 })
})

test('the media card more menu copies the canonical item link', async ({ adminPage }) => {
  const shelf = await resolveShelfPath(adminPage)
  await gotoStable(adminPage, `${shelf}/items`)
  await waitForShelfCards(adminPage)

  // Chromium allows the clipboard permission grant; other engines may not
  // and are handled below.
  await adminPage.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})

  const card = adminPage.locator('[cy-id="MediaCard"]').first()
  await expect(card).toBeVisible({ timeout: 60_000 })
  await card.hover()

  const more = card.locator('button[aria-label="More options"]').first()
  await expect(more).toBeVisible({ timeout: 15_000 })
  await more.click()

  const copyItemLink = adminPage.getByText('Copy Item Link', { exact: true }).first()
  await expect(copyItemLink, 'the card menu offers no "Copy Item Link" action').toBeVisible({ timeout: 15_000 })
  await copyItemLink.click()

  // Confirmation is only shown when the clipboard write actually resolved.
  await expect(adminPage.getByText('Link copied to clipboard', { exact: true })).toBeVisible({ timeout: 15_000 })

  // Read the clipboard back where the engine permits it, and require the
  // canonical absolute item URL (not a relative path, not a placeholder).
  const copied = await adminPage
    .evaluate(() => navigator.clipboard.readText())
    .catch(() => null)
  if (copied !== null) {
    expect(copied, 'the copied text is not the canonical item link').toMatch(
      /^https?:\/\/[^/]+\/library\/[^/]+\/item\/[0-9a-f]{8}-[0-9a-f-]{27}$/
    )
  }
})
