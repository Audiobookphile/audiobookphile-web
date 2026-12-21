import { test, expect } from './fixtures'

/**
 * P3.2 — full admin flow smoke.
 *
 * Runs against the live environment (NEXT_PUBLIC_SITE_URL, default localhost
 * port 3000). Requires seeded test credentials in env:
 *   PLAYWRIGHT_ADMIN_EMAIL / PLAYWRIGHT_ADMIN_PASSWORD
 *   PLAYWRIGHT_MEMBER_EMAIL / PLAYWRIGHT_MEMBER_PASSWORD
 * Skipped (soft) when credentials are absent so CI without seeds stays green.
 */

test.describe('admin flow (seeded credentials required)', () => {
  test('admin logs in and sees analytics grid + invite panel on /admin', async ({ adminPage }) => {
    await adminPage.goto('/admin')
    await expect(adminPage.getByRole('heading', { name: 'Admin Dashboard' })).toBeVisible()
    await expect(adminPage.getByRole('heading', { name: 'System Analytics' })).toBeVisible()
    // Telemetry grid renders (real values or "—", never fabricated numbers).
    await expect(adminPage.getByRole('heading', { name: 'Total Users' })).toBeVisible()
    // The account menu trigger is a real <button> that owns its aria-haspopup /
    // aria-expanded state -- not a role="button" wrapper around a button, which
    // nests two interactive controls and splits the name from the state.
    const menuTrigger = adminPage.locator('button[aria-haspopup="menu"]:visible').first()
    await expect(menuTrigger).toBeVisible()
    await expect(menuTrigger).toHaveAttribute('aria-expanded', 'false')
    await expect(adminPage.locator('[role="button"] button')).toHaveCount(0)
    await menuTrigger.focus()
    await adminPage.keyboard.press('Enter')
    await expect(menuTrigger).toHaveAttribute('aria-expanded', 'true')
    await adminPage.keyboard.press('Escape')
    await expect(menuTrigger).toHaveAttribute('aria-expanded', 'false')
    // Invite panel is present for admins.
    await expect(adminPage.locator('#invite-email')).toBeVisible()
    await expect(adminPage.getByRole('heading', { name: 'Invite User' })).toBeVisible()
  })

  test('member is redirected away from /admin and /settings/analytics', async ({ memberPage }) => {
    await memberPage.goto('/admin')
    await memberPage.waitForURL((url) => !url.pathname.startsWith('/admin'))

    await memberPage.goto('/settings/analytics')
    await memberPage.waitForURL((url) => !url.pathname.startsWith('/settings/analytics'))

    // Member can never reach the invite panel.
    await expect(memberPage.locator('#invite-email')).toHaveCount(0)
  })
})
