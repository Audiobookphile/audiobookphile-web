import { expect, test, type Page } from '@playwright/test'

/**
 * The guest surface, exercised with no backend at all.
 *
 * Every other spec in this directory needs a live instance: credentials, an
 * item, a session. That is why none of them run on a pull request, and why the
 * product itself is only ever exercised *after* a merge. This file is the
 * exception on purpose -- it needs nothing but a built app and a placeholder
 * Supabase URL, so it can gate every PR.
 *
 * What it catches, in order of how often it has actually happened here:
 *
 *   * a page that builds and typechecks but throws while rendering (a missing
 *     provider, a hook that runs outside its context, a bad import cycle);
 *   * a missing i18n key -- next-intl throws on a missing message in dev and
 *     prints the key in production, and a missing key reaching production is a
 *     button reading `ButtonCopiedToClipboard` to the user;
 *   * a hydration mismatch, which is a console error and an interactive control
 *     that stops responding after the first click;
 *   * a Content-Security-Policy directive that blocks something the app
 *     actually loads.
 *
 * It is not a substitute for the authenticated suite. It is the floor.
 */

/**
 * Console errors that are the *environment*, not the page: the placeholder
 * backend refuses every request by design, and PostHog and Sentry are pointed at
 * nothing. Anything else -- especially `Hydration failed` -- fails the test.
 */
const EXPECTED_NOISE = [
  /Failed to load resource/i,
  /net::ERR_/i,
  /supabase/i,
  /posthog/i,
  /sentry/i,
  /NetworkError/i,
  /Failed to fetch/i,
  /ERR_NAME_NOT_RESOLVED/i,
]

function collectFailures(page: Page): string[] {
  const failures: string[] = []

  page.on('pageerror', (error) => {
    failures.push(`uncaught exception: ${error.message}`)
  })

  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = message.text()
    if (EXPECTED_NOISE.some((pattern) => pattern.test(text))) return
    failures.push(`console error: ${text}`)
  })

  return failures
}

const PUBLIC_ROUTES = [
  { path: '/login', landmark: /login/i },
  { path: '/privacy', landmark: /privacy/i },
  { path: '/terms', landmark: /terms/i },
  { path: '/support', landmark: /support/i },
]

for (const route of PUBLIC_ROUTES) {
  test(`${route.path} renders with no backend and no console errors`, async ({ page }) => {
    const failures = collectFailures(page)

    const response = await page.goto(route.path)
    expect(response?.status(), `${route.path} should not fail`).toBeLessThan(400)

    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByRole('heading').first()).toContainText(route.landmark)

    // Give the client bundle a beat to hydrate and any deferred error to fire.
    await page.waitForTimeout(750)

    expect(failures, `${route.path} reported errors:\n${failures.join('\n')}`).toEqual([])
  })
}

test('the root redirects a guest to the login page', async ({ page }) => {
  await page.goto('/')
  await page.waitForURL((url) => url.pathname.startsWith('/login'))
  await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible()
})

test('an unknown path returns the not-found page, not a crash', async ({ page }) => {
  const failures = collectFailures(page)

  const response = await page.goto('/this-route-does-not-exist')
  expect(response?.status()).toBe(404)
  await expect(page.locator('body')).toBeVisible()

  await page.waitForTimeout(750)
  expect(failures, `not-found page reported errors:\n${failures.join('\n')}`).toEqual([])
})

test('a guest is kept out of an authenticated route', async ({ page }) => {
  await page.goto('/settings')
  await page.waitForURL((url) => !url.pathname.startsWith('/settings'))
})
