import { expect, test } from '@playwright/test'
import type { Page, Route } from '@playwright/test'

const sellerId = '01JSELLER00000000000000001'
const profile = { publicId: sellerId, email: 'seller@example.test', nickname: '안전거래러', emailVerified: true, trustScore: 50, createdAt: '2026-08-01T00:00:00Z' }
const fixedNow = new Date('2026-12-14T09:00:00Z')
const tomorrow = new Date(fixedNow.getTime() + 24 * 60 * 60 * 1000).toISOString()
const yesterday = new Date(fixedNow.getTime() - 60 * 60 * 1000).toISOString()

type Item = {
  publicId: string; title: string; price: number; status: string; soldSource: string | null; viewCount: number
  favoriteCount: number; version: number; createdAt: string; statusChangedAt: string; revertibleUntil: string | null
}
const item = (publicId: string, title: string, status: string, extra: Partial<Item> = {}): Item => ({
  publicId, title, price: 650000, status, soldSource: null, viewCount: 31, favoriteCount: 4, version: 1,
  createdAt: '2026-12-01T00:00:00Z', statusChangedAt: '2026-12-01T00:00:00Z', revertibleUntil: null, ...extra,
})
const page1 = (items: Item[], nextCursor: string | null = null) => ({ json: { success: true, data: { items, nextCursor, hasNext: nextCursor !== null } } })
const fail = (status: number, code: string, message: string) => ({ status, json: { success: false, error: { code, message } } })
type Reply = Parameters<Route['fulfill']>[0]

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(fixedNow.getTime() - 60_000) })
  await page.clock.pauseAt(fixedNow)
  await page.route('**/api/**', (route) => route.fulfill(fail(401, 'C005', '로그인이 필요합니다.')))
  await page.route('**/api/notifications/unread-count', (route) => route.fulfill({ json: { success: true, data: { unreadCount: 0 } } }))
  await page.route('**/api/notifications', (route) => route.fulfill({ json: { success: true, data: { items: [], latestId: null } } }))
  await page.route('**/api/auth/reissue', (route) => route.fulfill({ json: { success: true, data: { accessToken: 'test-access', expiresIn: 900 } } }))
  await page.route((url) => url.pathname === '/api/users/me', (route) => route.fulfill({ json: { success: true, data: profile } }))
})

async function serveMine(page: Page, reply: (url: URL, index: number) => Reply | Promise<Reply>) {
  const urls: URL[] = []
  await page.route((url) => url.pathname === '/api/users/me/listings', async (route) => {
    const url = new URL(route.request().url())
    urls.push(url)
    return route.fulfill(await reply(url, urls.length - 1))
  })
  return urls
}

const selling = (page: Page) => page.getByRole('region', { name: '판매 관리' })
const titles = (page: Page) => selling(page).locator('.my-listing-title')

test('판매 관리를 열면 상태 없이 20개를 부르고, 제목·가격·상태·조회·찜 수를 보여 준다', async ({ page }) => {
  const urls = await serveMine(page, () => page1([item('lst_a', '아이폰 15', 'ACTIVE'), item('lst_b', '원목 책상', 'SOLD', { price: 80000, soldSource: 'PAYMENT' })]))
  await page.goto('/account?tab=selling')

  const list = selling(page)
  await expect(list.getByRole('listitem')).toHaveCount(2)
  expect(urls[0].searchParams.get('status')).toBeNull()
  expect(urls[0].searchParams.get('size')).toBe('20')
  expect(urls[0].searchParams.get('cursor')).toBeNull()
  const phone = list.getByRole('listitem').filter({ hasText: '아이폰 15' })
  await expect(phone).toContainText('650,000원')
  await expect(phone).toContainText('판매중')
  await expect(phone).toContainText('조회 31')
  await expect(phone).toContainText('찜 4')
  await expect(list.getByRole('button', { name: '전체' })).toHaveAttribute('aria-pressed', 'true')
  for (const name of ['판매중', '검증 대기', '판매완료', '거래 불가']) await expect(list.getByRole('button', { name, exact: true })).toBeVisible()
  await expect(list.getByRole('button', { name: '작성 중' })).toHaveCount(0)
})

test('올린 매물이 없으면 빈 안내와 매물 등록 링크를 보여 준다', async ({ page }) => {
  await serveMine(page, () => page1([]))
  await page.goto('/account?tab=selling')
  await expect(selling(page).getByText('아직 올린 매물이 없어요')).toBeVisible()
  await expect(selling(page).getByRole('link', { name: '매물 등록' })).toHaveAttribute('href', '/sell')
})

test('더 보기는 nextCursor로 다음 쪽을 이어 붙이고, 마지막 쪽이면 버튼이 사라진다', async ({ page }) => {
  const first = Array.from({ length: 20 }, (_, i) => item('lst_' + i, '매물 ' + i, 'ACTIVE'))
  const urls = await serveMine(page, (url) => url.searchParams.get('cursor') === 'c1'
    ? page1(Array.from({ length: 5 }, (_, i) => item('lst_n' + i, '다음 ' + i, 'ACTIVE')))
    : page1(first, 'c1'))
  await page.goto('/account?tab=selling')

  await expect(selling(page).getByRole('listitem')).toHaveCount(20)
  await selling(page).getByRole('button', { name: '더 보기' }).click()
  await expect(selling(page).getByRole('listitem')).toHaveCount(25)
  expect(urls[1].searchParams.get('cursor')).toBe('c1')
  await expect(selling(page).getByRole('button', { name: '더 보기' })).toHaveCount(0)
})

test('상태 탭을 바꾸면 옛 커서와 옛 목록을 버리고 그 상태의 첫 쪽부터 부른다', async ({ page }) => {
  const urls = await serveMine(page, (url) => {
    const status = url.searchParams.get('status')
    if (status === 'SOLD') return url.searchParams.get('cursor') ? fail(400, 'C001', '검색 조건이 바뀌어 이 커서를 사용할 수 없습니다. 첫 페이지부터 다시 조회하세요.') : page1([item('lst_s', '원목 책상', 'SOLD')])
    if (url.searchParams.get('cursor') === 'c1') return page1([item('lst_2', '두 번째 쪽', 'ACTIVE')], 'c2')
    return page1([item('lst_1', '첫 번째 쪽', 'ACTIVE')], 'c1')
  })
  await page.goto('/account?tab=selling')
  await selling(page).getByRole('button', { name: '더 보기' }).click()
  await expect(selling(page).getByText('두 번째 쪽')).toBeVisible()

  await selling(page).getByRole('button', { name: '판매완료', exact: true }).click()
  await expect(titles(page)).toHaveText(['원목 책상'])
  const last = urls[urls.length - 1]
  expect(last.searchParams.get('status')).toBe('SOLD')
  expect(last.searchParams.get('cursor')).toBeNull()
})

test('탭을 빠르게 바꾸면 늦게 도착한 이전 탭의 응답은 버린다', async ({ page }) => {
  let releaseActive: () => void = () => {}
  const activeHeld = new Promise<void>((resolve) => { releaseActive = resolve })
  let markActiveEntered: (late: { delivered: Promise<void> }) => void = () => {}
  const activeEntered = new Promise<{ delivered: Promise<void> }>((resolve) => { markActiveEntered = resolve })
  await page.route((url) => url.pathname === '/api/users/me/listings', async (route) => {
    const status = new URL(route.request().url()).searchParams.get('status')
    if (status === 'ACTIVE') {
      const delivered = activeHeld.then(() => route.fulfill(page1([item('lst_late', '늦게 온 판매중', 'ACTIVE')]))).catch(() => undefined)
      markActiveEntered({ delivered })
      return delivered
    }
    if (status === 'SOLD') return route.fulfill(page1([item('lst_s', '원목 책상', 'SOLD')]))
    return route.fulfill(page1([item('lst_1', '처음 목록', 'ACTIVE')]))
  })
  await page.goto('/account?tab=selling')
  await expect(selling(page).getByText('처음 목록')).toBeVisible()

  await selling(page).getByRole('button', { name: '판매중', exact: true }).click()
  const late = await activeEntered
  await selling(page).getByRole('button', { name: '판매완료', exact: true }).click()
  await expect(titles(page)).toHaveText(['원목 책상'])
  releaseActive()
  await late.delivered
  await page.clock.runFor(100)
  await expect(titles(page)).toHaveText(['원목 책상'])
})

test('직접 판매완료한 지 24시간 안인 매물에만 되돌리기 버튼과 마감 시각이 있고, 누르면 판매중으로 바뀐다', async ({ page }) => {
  await serveMine(page, () => page1([
    item('lst_desk', '원목 책상', 'SOLD', { soldSource: 'MANUAL', revertibleUntil: tomorrow }),
    item('lst_note', '노트북', 'SOLD', { soldSource: 'PAYMENT' }),
    item('lst_old', '오래된 의자', 'SOLD', { soldSource: 'MANUAL', revertibleUntil: yesterday }),
  ]))
  const bodies: unknown[] = []
  await page.route('**/api/listings/lst_desk/status', (route) => {
    bodies.push(route.request().postDataJSON())
    return route.fulfill({ json: { success: true, data: { status: 'ACTIVE', soldSource: null } } })
  })
  await page.goto('/account?tab=selling')

  const desk = selling(page).getByRole('listitem').filter({ hasText: '원목 책상' })
  await expect(desk.getByRole('button', { name: '판매중으로 되돌리기' })).toBeVisible()
  await expect(desk.locator('.my-listing-revert')).toHaveText('판매중으로 되돌리기12월 15일 오후 6:00까지 되돌릴 수 있어요')
  await expect(selling(page).getByRole('listitem').filter({ hasText: '노트북' }).getByRole('button')).toHaveCount(0)
  await expect(selling(page).getByRole('listitem').filter({ hasText: '오래된 의자' }).getByRole('button')).toHaveCount(0)

  await desk.getByRole('button', { name: '판매중으로 되돌리기' }).click()
  await expect(desk).toContainText('판매중')
  await expect(desk.getByRole('button')).toHaveCount(0)
  expect(bodies).toEqual([{ action: 'RESTORE_MANUAL_SOLD' }])
})

test('판매완료 탭에서 되돌리면 그 매물은 탭에서 빠지고, 되돌렸다는 안내가 남는다', async ({ page }) => {
  await serveMine(page, (url) => url.searchParams.get('status') === 'SOLD'
    ? page1([item('lst_desk', '원목 책상', 'SOLD', { soldSource: 'MANUAL', revertibleUntil: tomorrow })])
    : page1([]))
  await page.route('**/api/listings/lst_desk/status', (route) => route.fulfill({ json: { success: true, data: { status: 'ACTIVE', soldSource: null } } }))
  await page.goto('/account?tab=selling')
  await selling(page).getByRole('button', { name: '판매완료', exact: true }).click()

  await selling(page).getByRole('button', { name: '판매중으로 되돌리기' }).click()
  await expect(selling(page).getByRole('status')).toHaveText("'원목 책상' 매물을 판매중으로 되돌렸어요.")
  await expect(selling(page).getByRole('listitem')).toHaveCount(0)
  await expect(selling(page).getByText('이 상태의 매물이 없어요')).toBeVisible()
})

test('목록을 열어 둔 사이 마감이 지나면 새로고침하지 않아도 되돌리기 버튼과 마감 안내가 사라진다', async ({ page }) => {
  const soon = new Date(fixedNow.getTime() + 60_000).toISOString()
  await serveMine(page, () => page1([item('lst_desk', '원목 책상', 'SOLD', { soldSource: 'MANUAL', revertibleUntil: soon })]))
  await page.goto('/account?tab=selling')

  const desk = selling(page).getByRole('listitem').filter({ hasText: '원목 책상' })
  await expect(desk.locator('.my-listing-revert')).toHaveText('판매중으로 되돌리기12월 14일 오후 6:01까지 되돌릴 수 있어요')
  await page.clock.fastForward('02:00')
  await expect(desk.getByRole('button')).toHaveCount(0)
  await expect(desk).not.toContainText('까지 되돌릴 수 있어요')
})

test('마감이 지나 서버가 409로 거절하면 시간이 지났다고 알리고 버튼을 숨긴다', async ({ page }) => {
  await serveMine(page, () => page1([item('lst_desk', '원목 책상', 'SOLD', { soldSource: 'MANUAL', revertibleUntil: tomorrow })]))
  await page.route('**/api/listings/lst_desk/status', (route) => route.fulfill(fail(409, 'C009', '판매완료를 되돌릴 수 있는 시간이 지났습니다.')))
  await page.goto('/account?tab=selling')

  const desk = selling(page).getByRole('listitem').filter({ hasText: '원목 책상' })
  await desk.getByRole('button', { name: '판매중으로 되돌리기' }).click()
  await expect(desk.getByRole('alert')).toHaveText('되돌릴 수 있는 시간이 지났어요.')
  await expect(desk.getByRole('button')).toHaveCount(0)
  await expect(desk).toContainText('판매완료')
})

test('판매중·판매완료만 상세로 가는 링크이고, 검증 대기·거래 불가는 링크 없이 이유를 적는다', async ({ page }) => {
  await serveMine(page, () => page1([
    item('lst_a', '아이폰 15', 'ACTIVE'),
    item('lst_s', '원목 책상', 'SOLD'),
    item('lst_p', '캠핑 의자', 'PENDING_VERIFICATION'),
    item('lst_x', '가방', 'BLOCKED'),
  ]))
  await page.goto('/account?tab=selling')

  const list = selling(page)
  await expect(list.getByRole('link', { name: /아이폰 15/ })).toHaveAttribute('href', '/listings/lst_a')
  await expect(list.getByRole('link', { name: /원목 책상/ })).toHaveAttribute('href', '/listings/lst_s')
  await expect(list.getByRole('link', { name: /캠핑 의자/ })).toHaveCount(0)
  await expect(list.getByRole('link', { name: /가방/ })).toHaveCount(0)
  await expect(list.getByRole('listitem').filter({ hasText: '캠핑 의자' })).toContainText('등록 내용을 확인하고 있어요. 확인이 끝나면 공개돼요.')
  const blocked = list.getByRole('listitem').filter({ hasText: '가방' })
  await expect(blocked).toContainText('650,000원')
  await expect(blocked).toContainText('운영 정책에 따라 다른 사람에게 보이지 않아요.')
})

test('더 보기에서 서버가 커서를 거절(400)하면 다시 시도는 같은 커서가 아니라 첫 쪽부터 다시 부른다', async ({ page }) => {
  let rejected = false
  const urls = await serveMine(page, (url) => {
    if (url.searchParams.get('cursor') === 'c1' && !rejected) {
      rejected = true
      return fail(400, 'C001', '잘못된 커서입니다.')
    }
    return rejected ? page1([item('lst_fresh', '새로 받은 첫 쪽', 'ACTIVE')]) : page1([item('lst_1', '첫 번째 쪽', 'ACTIVE')], 'c1')
  })
  await page.goto('/account?tab=selling')
  await selling(page).getByRole('button', { name: '더 보기' }).click()
  await expect(selling(page).getByRole('alert')).toHaveText('목록을 불러오지 못했어요. 잘못된 커서입니다.')

  await selling(page).getByRole('button', { name: '다시 시도' }).click()
  await expect(titles(page)).toHaveText(['새로 받은 첫 쪽'])
  expect(urls.map((url) => url.searchParams.get('cursor'))).toEqual([null, 'c1', null])
})

test('목록을 못 불러오면 다시 시도로 첫 쪽부터 다시 부르고, 더 보기 실패는 이미 본 목록을 남긴다', async ({ page }) => {
  await serveMine(page, (url, index) => {
    if (index === 0) return fail(500, 'C000', '서버 오류가 발생했습니다.')
    if (url.searchParams.get('cursor') === 'c1') return fail(500, 'C000', '서버 오류가 발생했습니다.')
    return page1([item('lst_1', '첫 번째 쪽', 'ACTIVE')], 'c1')
  })
  await page.goto('/account?tab=selling')

  await expect(selling(page).getByRole('alert')).toContainText('목록을 불러오지 못했어요')
  await selling(page).getByRole('button', { name: '다시 시도' }).click()
  await expect(selling(page).getByText('첫 번째 쪽')).toBeVisible()

  await selling(page).getByRole('button', { name: '더 보기' }).click()
  await expect(selling(page).getByRole('alert')).toContainText('목록을 불러오지 못했어요')
  await expect(selling(page).getByText('첫 번째 쪽')).toBeVisible()
  await expect(selling(page).getByRole('button', { name: '다시 시도' })).toBeVisible()
})
