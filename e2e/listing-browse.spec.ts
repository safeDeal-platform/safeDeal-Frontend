import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const sellerId = '01JSELLER00000000000000001'
const me = { publicId: sellerId, nickname: '안전거래러', role: 'USER', emailVerified: true, trustScore: 50, accessToken: 'test-access', expiresIn: 900 }
const ok = (data: unknown) => ({ json: { success: true, data } })
const summary = (publicId: string, title: string) => ({
  publicId, title, price: 120000, status: 'ACTIVE', categoryCode: 'FURNITURE_DESK', regionSido: '서울', regionSigungu: '마포구', createdAt: '2026-12-01T00:00:00Z',
})
const detail = (publicId: string, title: string, sellerPublicId: string) => ({
  ...summary(publicId, title),
  category: { code: 'FURNITURE_DESK', name: '책상', parentName: '가구' }, region: { sido: '서울', sigungu: '마포구' },
  itemCondition: 'USED', description: '튼튼해요.', viewCount: 3, version: 1, favoriteCount: 2, favorited: null,
  seller: { publicId: sellerPublicId, nickname: sellerPublicId === sellerId ? me.nickname : '다른사람', trustScore: 50 },
})
const desk = summary('01JLISTING0000000000000001', '원목 책상')
const chair = summary('01JLISTING0000000000000002', '사무용 의자')

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: { success: false, error: { code: 'C005', message: '로그인이 필요합니다.' } } }))
  await page.route('**/api/categories', (route) => route.fulfill(ok({ categories: [] })))
  await page.route('**/api/notifications/unread-count', (route) => route.fulfill(ok({ unreadCount: 0 })))
  await page.route('**/api/notifications', (route) => route.fulfill(ok({ items: [], latestId: null })))
  await page.route('**/api/auth/login', (route) => route.fulfill(ok(me)))
})

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('이메일').fill('seller@example.test')
  await page.getByLabel('비밀번호', { exact: true }).fill('safe-password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
}

async function openInApp(page: Page, path: string) {
  await page.evaluate((target) => { window.history.pushState({}, '', target); window.dispatchEvent(new PopStateEvent('popstate')) }, path)
}

const afterNextPaint = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))

test('서버가 이미 받은 다음 페이지 커서를 다시 주면 목록을 거기서 끝내고 같은 매물을 또 붙이지 않는다', async ({ page }) => {
  const cursors: (string | null)[] = []
  await page.route((url) => url.pathname === '/api/listings', (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor')
    cursors.push(cursor)
    return route.fulfill(ok(cursor === null
      ? { items: [desk], nextCursor: 'page-a', hasNext: true }
      : { items: [chair], nextCursor: 'page-a', hasNext: true }))
  })
  await page.goto('/')
  await expect(page.getByRole('article')).toHaveCount(1)

  await page.getByRole('button', { name: '매물 더 보기' }).click()
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(page.getByRole('article').getByRole('heading')).toHaveText(['원목 책상', '사무용 의자'])
  await expect(page.getByRole('button', { name: '매물 더 보기' })).toHaveCount(0)
  expect(cursors).toEqual([null, 'page-a'])
})

test('좁은 화면에서 이미 건 필터가 있으면 상세 필터를 펼쳐 둔다', async ({ page }) => {
  await page.route((url) => url.pathname === '/api/listings', (route) => route.fulfill(ok({ items: [desk], nextCursor: null, hasNext: false })))
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/?minPrice=10000')

  await expect(page.getByRole('button', { name: /상세 필터/ })).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('button', { name: /상세 필터/ })).toContainText('1개 적용 중')
  await expect(page.getByLabel('최소 가격 (원)')).toBeVisible()
  await expect(page.getByLabel('최소 가격 (원)')).toHaveValue('10000')
})

test('좁은 화면에서 필터 없이 들어오면 상세 필터를 접어 매물이 먼저 보이게 한다', async ({ page }) => {
  await page.route((url) => url.pathname === '/api/listings', (route) => route.fulfill(ok({ items: [desk], nextCursor: null, hasNext: false })))
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')

  await expect(page.getByRole('button', { name: /상세 필터/ })).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByLabel('최소 가격 (원)')).toBeHidden()
  await expect(page.getByRole('article').getByRole('heading')).toHaveText(['원목 책상'])
})

test('판매완료 요청의 답이 로그인이 끝난 뒤에 늦게 와도, 같은 화면에서 다시 불러온 상세를 바꾸지 않는다', async ({ page }) => {
  const mine = detail(desk.publicId, desk.title, sellerId)
  let expired = false
  let releaseSold: () => void = () => {}
  const soldHeld = new Promise<void>((resolve) => { releaseSold = resolve })
  let markSoldEntered: (late: { delivered: Promise<void> }) => void = () => {}
  const soldEntered = new Promise<{ delivered: Promise<void> }>((resolve) => { markSoldEntered = resolve })
  const detailCalls: (string | undefined)[] = []
  await page.route((url) => url.pathname === '/api/listings', (route) => route.fulfill(ok({ items: [], nextCursor: null, hasNext: false })))
  await page.route('**/api/auth/login', (route) => route.fulfill(ok({ ...me, emailVerified: false })))
  await page.route((url) => url.pathname === '/api/users/me', (route) => expired
    ? route.fulfill({ status: 401, json: { success: false, error: { code: 'C005', message: '로그인이 필요합니다.' } } })
    : route.fulfill(ok({ ...me, emailVerified: false, email: 'seller@example.test', createdAt: '2026-08-01T00:00:00Z' })))
  await page.route('**/api/listings/' + desk.publicId, (route) => {
    detailCalls.push(route.request().headers().authorization)
    return route.fulfill(ok(mine))
  })
  await page.route('**/api/listings/' + desk.publicId + '/status', (route) => {
    const delivered = soldHeld.then(() => route.fulfill(ok({ status: 'SOLD', soldSource: 'MANUAL' }))).catch(() => undefined)
    markSoldEntered({ delivered })
    return delivered
  })

  await signIn(page)
  await openInApp(page, '/listings/' + desk.publicId)
  await page.getByRole('button', { name: '판매완료로 바꾸기' }).click()
  const late = await soldEntered

  expired = true
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByRole('banner').getByRole('link', { name: '로그인' })).toBeVisible()
  await expect.poll(() => detailCalls.length).toBe(2)
  expect(detailCalls[1]).toBeUndefined()
  await expect(page).toHaveURL(new RegExp('/listings/' + desk.publicId + '$'))
  await expect(page.getByRole('heading', { name: desk.title })).toBeVisible()

  releaseSold()
  await late.delivered
  await afterNextPaint(page)
  await expect(page.getByRole('heading', { name: desk.title })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '매물 정보를 불러오는 중입니다.' })).toHaveCount(0)
  expect(detailCalls).toHaveLength(2)
})

test('서버가 찜 여부를 모르는 상세를 여러 개 열어도 찜 목록은 로그인 한 번에 한 번만 읽는다', async ({ page }) => {
  let favoriteReads = 0
  await page.route((url) => url.pathname === '/api/listings', (route) => route.fulfill(ok({ items: [], nextCursor: null, hasNext: false })))
  await page.route('**/api/users/me/favorites*', (route) => {
    favoriteReads++
    return route.fulfill(ok({ items: [{ listing: { publicId: chair.publicId, title: chair.title, price: chair.price, status: 'ACTIVE' }, notifyBasePrice: chair.price, favoritedAt: '2026-12-02T00:00:00Z' }], nextCursor: null, hasNext: false }))
  })
  await page.route('**/api/listings/' + desk.publicId, (route) => route.fulfill(ok(detail(desk.publicId, desk.title, '01JOTHER000000000000000001'))))
  await page.route('**/api/listings/' + chair.publicId, (route) => route.fulfill(ok(detail(chair.publicId, chair.title, '01JOTHER000000000000000001'))))

  await signIn(page)
  await openInApp(page, '/listings/' + desk.publicId)
  await expect(page.getByRole('button', { name: /찜하기/ })).toHaveAttribute('aria-pressed', 'false')
  await openInApp(page, '/listings/' + chair.publicId)
  await expect(page.getByRole('button', { name: /찜 해제/ })).toHaveAttribute('aria-pressed', 'true')
  await openInApp(page, '/listings/' + desk.publicId)
  await expect(page.getByRole('button', { name: /찜하기/ })).toHaveAttribute('aria-pressed', 'false')

  expect(favoriteReads).toBe(1)
})

test('판매 글을 임시 저장해도 거래 장소·사진 같은 초안을 브라우저 저장소에 남기지 않는다', async ({ page }) => {
  await page.route('**/api/auth/reissue', (route) => route.fulfill(ok({ accessToken: 'test-access', expiresIn: 1200 })))
  await page.route((url) => url.pathname === '/api/users/me', (route) => route.fulfill(ok({ ...me, email: 'seller@example.test', createdAt: '2026-08-01T00:00:00Z' })))
  await page.goto('/sell')
  await page.getByLabel('상품명').fill('스피커 임시 매물')
  await page.getByRole('button', { name: '임시 저장' }).click()
  await expect(page.getByLabel('상품명')).toHaveValue('스피커 임시 매물')

  const stored = await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))
  expect(stored).toEqual({ local: 0, session: 0 })
})
