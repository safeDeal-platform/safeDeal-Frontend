import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const categories = [
  { code: 'DIGITAL', name: '디지털기기', parentCode: null, depth: 1, sortOrder: 1 },
  { code: 'DIGITAL_AUDIO', name: '이어폰·헤드폰', parentCode: 'DIGITAL', depth: 2, sortOrder: 2 },
]
const ok = (data: unknown) => ({ json: { success: true, data } })

async function servePrices(page: Page, statistics: Record<string, unknown>) {
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: { success: false, error: { code: 'C005', message: '로그인이 필요합니다.' } } }))
  await page.route('**/api/categories', (route) => route.fulfill(ok({ categories })))
  await page.route((url) => url.pathname === '/api/price-statistics', (route) => route.fulfill(ok({ categoryCode: 'DIGITAL_AUDIO', period: '7d', ...statistics })))
}

const dot = (page: Page) => page.locator('.service-price-dot')
const metrics = (page: Page) => page.locator('.service-price-metrics > div')

test('표본이 넉넉하면 중앙값·최저·최고 거래가를 보여 주고 막대 점을 최저~최고 사이의 비율 자리에 둔다', async ({ page }) => {
  await servePrices(page, { sampleCount: 12, medianPrice: 300000, minPrice: 100000, maxPrice: 400000 })
  await page.goto('/prices?category=DIGITAL_AUDIO')

  await expect(metrics(page)).toHaveText(['중앙값300,000원', '최저 거래가100,000원', '최고 거래가400,000원'])
  await expect(page.getByText('최근 7일 · 표본 12건')).toBeVisible()
  await expect(dot(page)).toHaveAttribute('style', 'left: 66.6667%;')
})

test('최저와 최고 거래가가 같으면 막대 점을 가운데에 둔다', async ({ page }) => {
  await servePrices(page, { sampleCount: 5, medianPrice: 200000, minPrice: 200000, maxPrice: 200000 })
  await page.goto('/prices?category=DIGITAL_AUDIO')

  await expect(metrics(page)).toHaveText(['중앙값200,000원', '최저 거래가200,000원', '최고 거래가200,000원'])
  await expect(dot(page)).toHaveAttribute('style', 'left: 50%;')
})

test('서버가 가격 중 하나라도 빼고 보내면 숫자 대신 서버의 안내 문구를 보여 준다', async ({ page }) => {
  await servePrices(page, { sampleCount: 3, medianPrice: 150000, minPrice: 100000, message: '시세 정보가 부족합니다.' })
  await page.goto('/prices?category=DIGITAL_AUDIO')

  await expect(page.getByText('시세 정보가 부족합니다.')).toBeVisible()
  await expect(metrics(page)).toHaveCount(0)
  await expect(dot(page)).toHaveCount(0)
})
