import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

// 여러 화면이 함께 쓰는 부품(머리글 검색칸, 선택 칸)을 확인한다.
const categories = [
  { code: 'DIGITAL', name: '디지털기기', parentCode: null, depth: 1, sortOrder: 1 },
  { code: 'DIGITAL_AUDIO', name: '이어폰·헤드폰', parentCode: 'DIGITAL', depth: 2, sortOrder: 2 },
]
// 상품군 서버가 살아 있는지. 테스트가 중간에 바꾼다.
let healthy = true
let categoryAsks = 0

test.beforeEach(async ({ page }) => {
  healthy = true
  categoryAsks = 0
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: { success: false, error: { code: 'C005', message: '로그인이 필요합니다.' } } }))
  await page.route((url) => url.pathname === '/api/listings', (route) => route.fulfill({ json: { success: true, data: { items: [], nextCursor: null, hasNext: false } } }))
  await page.route('**/api/categories', (route) => {
    categoryAsks++
    return healthy
      ? route.fulfill({ json: { success: true, data: { categories } } })
      : route.fulfill({ status: 503, json: { success: false, error: { code: 'C999', message: '잠시 후 다시 시도해 주세요.' } } })
  })
})

test('상품군을 못 읽었던 검색칸은 다시 열면 한 번 더 읽어 바로가기를 보여 주고, 읽은 뒤에는 다시 묻지 않는다', async ({ page }) => {
  healthy = false
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '전체 매물' })).toBeVisible()
  const search = page.getByRole('searchbox', { name: '매물 검색' })
  const help = page.getByRole('search')
  const shortcut = help.getByRole('link', { name: '디지털기기' })

  // 서버가 죽어 있을 때 연다: '전체 보기'만 보인다.
  const failed = page.waitForResponse((response) => response.url().endsWith('/api/categories') && response.status() === 503)
  await search.click()
  await (await failed).finished()
  await expect(help.getByRole('link', { name: '전체 보기' })).toBeVisible()
  await expect(shortcut).toHaveCount(0)
  // 실패를 화면이 받아 적을 틈을 준다. 그 전에 닫으면 요청이 취소돼 실패를 기억하는지 볼 수 없다.
  await page.waitForTimeout(200)

  // 닫았다가 서버가 살아난 뒤 다시 연다.
  await page.keyboard.press('Escape')
  await expect(help.getByText('상품명 검색은 준비 중이에요.')).toBeHidden()
  healthy = true
  await search.click()
  // 실패를 '상품군이 0개'로 기억해 버리면, 새로고침 전까지 바로가기가 돌아오지 않는다.
  await expect(shortcut).toBeVisible()

  // 한 번 읽은 목록은 기억한다: 다시 열어도 서버에 묻지 않는다.
  const asked = categoryAsks
  await page.keyboard.press('Escape')
  await search.click()
  await expect(shortcut).toBeVisible()
  expect(categoryAsks).toBe(asked)
})

// 화면에 있는 모든 선택 칸이 잠겨 있는지, 펼침 화살표 그림이 남아 있는지 읽는다.
const selects = (page: Page) => page.evaluate(() => [...document.querySelectorAll('select')].map((select) => ({
  disabled: select.disabled,
  arrow: getComputedStyle(select).backgroundImage.includes('svg'),
})))

test('선택 칸은 목록 필터에서도, 잠겨 있을 때도 펼침 화살표를 보여 준다', async ({ page }) => {
  // 매물 목록의 필터.
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '전체 매물' })).toBeVisible()
  const onHome = await selects(page)
  expect(onHome.length).toBeGreaterThan(0)
  // 화면별 CSS가 background를 통째로 덮으면 화살표가 사라져 글자 입력칸처럼 보인다.
  expect(onHome.filter((select) => !select.arrow)).toEqual([])

  // 시세 화면: 상품군을 못 읽으면 상품 유형 선택 칸이 잠긴다.
  healthy = false
  await page.goto('/prices')
  await expect(page.locator('main select').first()).toBeDisabled()
  const onPrices = await selects(page)
  expect(onPrices.some((select) => select.disabled)).toBe(true)
  expect(onPrices.filter((select) => !select.arrow)).toEqual([])
})
