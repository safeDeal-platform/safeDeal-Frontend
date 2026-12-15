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

test('이메일 인증 직후 내 정보 다시 읽기만 실패하면, 마이페이지에서도 다시 불러오기로 최신 정보를 채운다', async ({ page }) => {
  let online = false
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.route('**/api/auth/reissue', (route) => route.fulfill({ status: 401, json: { success: false, error: { code: 'C005', message: '로그인이 필요합니다.' } } }))
  await page.route('**/api/auth/login', (route) => route.fulfill(ok({ publicId: profile.publicId, nickname: profile.nickname, role: 'USER', emailVerified: false, trustScore: 50, accessToken: 'test-access', expiresIn: 900 })))
  await page.route((url) => url.pathname === '/api/users/me', (route) => online
    ? route.fulfill(ok(profile))
    : route.fulfill({ status: 503, json: { success: false, error: { code: 'C500', message: '잠시 후 다시 시도해 주세요.' } } }))
  await page.route((url) => url.pathname === '/api/users/me/listings', (route) => route.fulfill(ok({ items: [], nextCursor: null, hasNext: false })))
  await page.route((url) => url.pathname === '/api/listings', (route) => route.fulfill(ok({ items: [], nextCursor: null, hasNext: false })))
  await page.route('**/api/categories', (route) => route.fulfill(ok({ categories: [] })))
  await page.route('**/api/auth/email/verify', (route) => route.fulfill({ json: { success: true } }))

  await page.goto('/login')
  await page.getByLabel('이메일').fill('seller@example.test')
  await page.getByLabel('비밀번호', { exact: true }).fill('safe-password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.evaluate(() => { window.history.pushState({}, '', '/email/verify?token=mail-token'); window.dispatchEvent(new PopStateEvent('popstate')) })
  await page.getByRole('button', { name: '이메일 인증하기' }).click()
  await expect(page.getByText('이메일 인증을 완료했습니다.')).toBeVisible()
  await page.evaluate(() => { window.history.pushState({}, '', '/account'); window.dispatchEvent(new PopStateEvent('popstate')) })

  const account = page.getByRole('main').locator('.service-account')
  await expect(page.getByRole('heading', { name: '안전거래러님' })).toBeVisible()
  await expect(account.getByRole('alert')).toHaveText('내 정보를 불러오지 못했어요. 다시 불러오기')

  online = true
  await account.getByRole('button', { name: '다시 불러오기' }).click()
  await expect(account.getByText('seller@example.test · 이메일 인증 완료 · 2026년 8월 가입')).toBeVisible()
  await expect(account.getByRole('button', { name: '다시 불러오기' })).toHaveCount(0)
})
