import { expect, test } from '@playwright/test'

// 본문 글꼴(Pretendard)은 바깥 서버(cdn.jsdelivr.net)에서 받는다.
// 그 서버가 멈추거나 다른 내용을 보내도 우리 화면은 그대로 떠야 한다.
const FONT_HOST = 'https://cdn.jsdelivr.net/**'
const fontLink = 'link[rel="stylesheet"][href*="pretendard"]'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: { success: false, error: { code: 'C005', message: '로그인이 필요합니다.' } } }))
  await page.route('**/api/categories', (route) => route.fulfill({ json: { success: true, data: { categories: [] } } }))
  await page.route((url) => url.pathname === '/api/listings', (route) => route.fulfill({ json: { success: true, data: { items: [], nextCursor: null, hasNext: false } } }))
})

test('글꼴 서버가 응답하지 않아도 화면은 기다리지 않고 바로 뜬다', async ({ page }) => {
  let asked = 0
  // 응답을 끝내 주지 않는다: 글꼴 서버가 멈춘 상황.
  await page.route(FONT_HOST, () => { asked++ })

  // 글꼴 요청이 끝나지 않으므로 load 이벤트는 오지 않는다. 주소가 바뀐 것까지만 기다린다.
  await page.goto('/', { waitUntil: 'commit' })

  // 글꼴 CSS가 화면 그리기를 막으면, 서버가 멈춘 동안 사용자는 흰 화면만 본다.
  await expect(page.getByRole('heading', { name: '전체 매물' })).toBeVisible()
  expect(asked).toBeGreaterThan(0)
})

test('글꼴 서버가 약속한 것과 다른 CSS를 보내면 적용하지 않는다', async ({ page }) => {
  // 글꼴 서버가 뚫려 화면을 통째로 숨기는 CSS를 보내는 상황.
  await page.route(FONT_HOST, (route) => route.fulfill({
    status: 200,
    contentType: 'text/css; charset=utf-8',
    headers: { 'access-control-allow-origin': '*' },
    body: 'body { display: none !important; }',
  }))

  const answered = page.waitForResponse((response) => response.url().includes('pretendard'))
  await page.goto('/')
  await answered
  // load 이벤트 뒤에는 글꼴 CSS를 적용할지 말지가 이미 정해져 있다.
  await page.waitForLoadState('load')

  // 받기로 한 파일의 지문(SHA-384)과 다르면 브라우저가 버린다.
  await expect(page.locator(fontLink)).toHaveAttribute('integrity', /^sha384-[A-Za-z0-9+/]{64}$/)
  await expect(page.locator(fontLink)).toHaveAttribute('crossorigin', 'anonymous')
  // 요청할 때 만들어지는 '.min.css'는 내용이 바뀔 수 있어 지문을 걸 수 없다.
  await expect(page.locator(fontLink)).not.toHaveAttribute('href', /\.min\.css$/)
  expect(await page.evaluate(() => [...document.styleSheets].some((sheet) => sheet.href?.includes('pretendard')))).toBe(false)
  await expect(page.getByRole('heading', { name: '전체 매물' })).toBeVisible()
})
