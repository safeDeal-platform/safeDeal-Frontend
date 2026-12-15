import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const profile = { publicId: '01JSELLER00000000000000001', email: 'seller@example.test', nickname: '안전거래러', emailVerified: true, trustScore: 50, createdAt: '2026-08-01T00:00:00Z' }
const ok = (data: unknown) => ({ json: { success: true, data } })

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: { success: false, error: { code: 'C005', message: '로그인이 필요합니다.' } } }))
  await page.route('**/api/notifications/unread-count', (route) => route.fulfill(ok({ unreadCount: 0 })))
  await page.route('**/api/notifications', (route) => route.fulfill(ok({ items: [], latestId: null })))
  await page.route('**/api/auth/reissue', (route) => route.fulfill(ok({ accessToken: 'test-access', expiresIn: 900 })))
  await page.route((url) => url.pathname === '/api/users/me', (route) => route.fulfill(ok(profile)))
  await page.setViewportSize({ width: 375, height: 812 })
})

const tabs = (page: Page) => page.getByRole('navigation', { name: '마이페이지 메뉴' })

test('좁은 화면에서 메뉴 줄 오른쪽 밖의 탭으로 들어오면 메뉴 줄만 밀어 그 탭을 보여 주고 화면은 움직이지 않는다', async ({ page }) => {
  await page.goto('/account?tab=profile')
  const selected = tabs(page).getByRole('button', { name: /프로필·신뢰도/ })
  await expect(selected).toHaveAttribute('aria-pressed', 'true')

  await expect.poll(() => tabs(page).evaluate((nav) => nav.scrollLeft)).toBeGreaterThan(0)
  const shown = await selected.evaluate((tab) => {
    const nav = tab.closest('nav') as HTMLElement
    const box = tab.getBoundingClientRect()
    const frame = nav.getBoundingClientRect()
    return box.left >= frame.left && box.right <= frame.right
  })
  expect(shown).toBe(true)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})

test('좁은 화면에서 첫 탭으로 들어오면 메뉴 줄을 밀지 않는다', async ({ page }) => {
  await page.goto('/account?tab=alerts')
  await expect(tabs(page).getByRole('button', { name: /알림/ })).toHaveAttribute('aria-pressed', 'true')
  expect(await tabs(page).evaluate((nav) => nav.scrollLeft)).toBe(0)
})
