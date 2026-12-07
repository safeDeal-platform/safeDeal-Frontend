import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

// 회원가입 → 이메일 인증 안내 → 메일 링크 인증까지의 화면과, 비밀번호 조건 안내를 확인한다.
// 비밀번호 규칙은 백엔드 SignupRequest·PasswordResetConfirmRequest와 같다: 8~64자, UTF-8로 72바이트 이하.
const me = { publicId: '01JSIGNUP00000000000000001', nickname: '민수네가게', role: 'USER', emailVerified: false, trustScore: 50, accessToken: 'signup-access', expiresIn: 900 }
const profile = { publicId: me.publicId, email: 'minsu@example.com', nickname: me.nickname, emailVerified: false, trustScore: 50, createdAt: '2026-12-01T00:00:00Z' }

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: { success: false, error: { code: 'C005', message: '로그인이 필요합니다.' } } }))
  await page.route('**/api/categories', (route) => route.fulfill({ json: { success: true, data: { categories: [] } } }))
  await page.route('**/api/notifications/unread-count', (route) => route.fulfill({ json: { success: true, data: { unreadCount: 0 } } }))
  await page.route((url) => url.pathname === '/api/listings', (route) => route.fulfill({ json: { success: true, data: { items: [], nextCursor: null, hasNext: false } } }))
  await page.route('**/api/users/me/favorites*', (route) => route.fulfill({ json: { success: true, data: { items: [], nextCursor: null, hasNext: false } } }))
})

const rule = (page: Page, name: string) => page.getByRole('list', { name: '비밀번호 조건' }).getByRole('listitem').filter({ hasText: name })

test('가입을 마치면 이메일 인증 안내 화면으로 가고, 거기서 인증 메일을 다시 받거나 보던 화면으로 계속할 수 있다', async ({ page }) => {
  const bodies: unknown[] = []
  let resends = 0
  await page.route('**/api/auth/signup', (route) => {
    bodies.push(route.request().postDataJSON())
    return route.fulfill({ status: 201, json: { success: true, data: me } })
  })
  await page.route('**/api/auth/email/verify/resend', (route) => { resends++; return route.fulfill({ json: { success: true } }) })

  await page.goto('/signup?returnTo=/favorites')
  await page.getByLabel('이메일').fill('minsu@example.com')
  await page.getByLabel('닉네임').fill('민수네가게')
  await page.getByLabel('비밀번호', { exact: true }).fill('safe-password')
  await page.getByLabel('비밀번호 확인').fill('safe-password')
  await page.getByRole('button', { name: '회원가입' }).click()

  // 가입 직후 홈으로 보내 버리면 인증 메일을 열어야 한다는 걸 알 수 없다.
  await expect(page).toHaveURL(/\/email\/verify$/)
  await expect(page.getByRole('heading', { name: '이메일 인증' })).toBeVisible()
  await expect(page.getByText('인증 메일을 보냈어요')).toBeVisible()
  // 링크를 여는 것만으로는 인증이 끝나지 않는다. 열린 화면에서 버튼을 눌러야 한다는 것까지 알려 준다.
  await expect(page.getByText('메일에 있는 링크를 연 뒤 ‘이메일 인증하기’ 버튼을 눌러 주세요.')).toBeVisible()
  await expect(page.getByText(/링크를 열면 인증이 끝나요/)).toHaveCount(0)
  expect(bodies).toEqual([{ email: 'minsu@example.com', password: 'safe-password', nickname: '민수네가게' }])

  await page.getByRole('button', { name: '인증 메일 다시 받기' }).click()
  await expect(page.getByRole('status').filter({ hasText: '인증 메일을 다시 보냈습니다.' })).toBeVisible()
  expect(resends).toBe(1)

  await page.getByRole('link', { name: '나중에 하고 계속하기' }).click()
  await expect(page).toHaveURL(/\/favorites$/)
})

test('비밀번호 조건은 줄마다 충족 여부를 보여 주고, 모두 충족해야 가입 버튼이 눌린다', async ({ page }) => {
  await page.goto('/signup')
  const password = page.getByLabel('비밀번호', { exact: true })
  const confirmation = page.getByLabel('비밀번호 확인')
  const submit = page.getByRole('button', { name: '회원가입' })

  // 비개발자가 읽을 수 없는 안내(UTF-8, 바이트)는 화면에 없어야 한다.
  await expect(page.getByText(/UTF-8|바이트/)).toHaveCount(0)
  // 아직 아무것도 치지 않았으면 틀렸다고 표시하지 않는다.
  await expect(rule(page, '8자 이상')).toHaveAttribute('data-state', 'idle')
  await expect(submit).toBeDisabled()

  await password.fill('abc')
  await expect(rule(page, '8자 이상')).toHaveAttribute('data-state', 'unmet')
  await expect(rule(page, '64자 이하')).toHaveAttribute('data-state', 'met')
  await expect(rule(page, '비밀번호 확인과 같음')).toHaveAttribute('data-state', 'unmet')
  await expect(submit).toBeDisabled()

  await password.fill('safe-password')
  await expect(rule(page, '8자 이상')).toHaveAttribute('data-state', 'met')
  await confirmation.fill('safe-passwor')
  await expect(rule(page, '비밀번호 확인과 같음')).toHaveAttribute('data-state', 'unmet')
  await expect(submit).toBeDisabled()

  await confirmation.fill('safe-password')
  await expect(rule(page, '비밀번호 확인과 같음')).toHaveAttribute('data-state', 'met')
  await expect(submit).toBeEnabled()
})

test('길게 붙여 넣은 비밀번호를 몰래 자르지 않고, 너무 길다고 알려 준다', async ({ page }) => {
  await page.goto('/signup')
  const password = page.getByLabel('비밀번호', { exact: true })
  const confirmation = page.getByLabel('비밀번호 확인')
  const submit = page.getByRole('button', { name: '회원가입' })

  // 65자: 칸이 64자에서 잘라 버리면 사용자는 65자로 가입한 줄 알고, 나중에 로그인이 안 된다.
  const long = 'a'.repeat(65)
  await password.fill(long)
  await confirmation.fill(long)
  await expect(password).toHaveValue(long)
  await expect(rule(page, '64자 이하')).toHaveAttribute('data-state', 'unmet')
  await expect(submit).toBeDisabled()

  // 한글 25자 = 75바이트: 글자 수는 맞지만 서버(BCrypt 72바이트)가 거절한다.
  const korean = '가'.repeat(25)
  await password.fill(korean)
  await confirmation.fill(korean)
  await expect(rule(page, '64자 이하')).toHaveAttribute('data-state', 'met')
  await expect(rule(page, '한글·이모지가 많아 너무 길어요')).toHaveAttribute('data-state', 'unmet')
  await expect(submit).toBeDisabled()

  await password.fill('가'.repeat(24))
  await confirmation.fill('가'.repeat(24))
  await expect(page.getByRole('list', { name: '비밀번호 조건' }).getByText('너무 길어요')).toHaveCount(0)
  await expect(submit).toBeEnabled()
})

test('비밀번호 재설정 화면도 같은 조건 안내를 쓰고, 모두 충족해야 저장된다', async ({ page }) => {
  const bodies: unknown[] = []
  await page.route('**/api/auth/password/reset', (route) => {
    bodies.push(route.request().postDataJSON())
    return route.fulfill({ json: { success: true } })
  })
  await page.goto('/auth/password/reset?token=reset-token')
  const submit = page.getByRole('button', { name: '비밀번호 저장' })
  await expect(submit).toBeDisabled()

  await page.getByLabel('새 비밀번호', { exact: true }).fill('new-password')
  await page.getByLabel('비밀번호 확인').fill('new-password')
  await expect(rule(page, '비밀번호 확인과 같음')).toHaveAttribute('data-state', 'met')
  await submit.click()

  await expect(page.getByText('새 비밀번호를 저장했습니다. 로그인해 주세요.')).toBeVisible()
  expect(bodies).toEqual([{ token: 'reset-token', newPassword: 'new-password' }])
})

test('메일의 인증 링크를 열면 해야 할 일이 버튼으로 보이고, 누르면 인증이 끝났다고 알려 준다', async ({ page }) => {
  let verified = false
  const tokens: unknown[] = []
  await page.route('**/api/auth/reissue', (route) => route.fulfill({ json: { success: true, data: { accessToken: 'signup-access', expiresIn: 900 } } }))
  await page.route((url) => url.pathname === '/api/users/me', (route) => route.fulfill({ json: { success: true, data: { ...profile, emailVerified: verified } } }))
  await page.route('**/api/auth/email/verify', (route) => {
    tokens.push(route.request().postDataJSON())
    verified = true
    return route.fulfill({ json: { success: true } })
  })

  await page.goto('/auth/email/verify?token=mail-token')
  // '이메일 인증 완료'라는 버튼 이름은 이미 끝난 것처럼 읽혀서, 누르지 않고 창을 닫게 된다.
  await expect(page.getByRole('button', { name: '이메일 인증 완료' })).toHaveCount(0)
  await expect(page.getByText('아직 인증이 끝나지 않았어요')).toBeVisible()
  await page.getByRole('button', { name: '이메일 인증하기' }).click()

  await expect(page.getByRole('status').filter({ hasText: '이메일 인증을 완료했습니다.' })).toBeVisible()
  await expect(page).toHaveURL(/\/auth\/email\/verify$/)
  expect(tokens).toEqual([{ token: 'mail-token' }])

  // 인증 뒤에는 마이페이지가 '인증 대기'가 아니라 '인증 완료'로 보여야 한다.
  await page.getByRole('link', { name: '계속하기' }).click()
  await page.getByRole('link', { name: '마이페이지' }).click()
  await expect(page.getByText('이메일 인증 완료')).toBeVisible()
  await expect(page.getByText('이메일 인증 대기')).toHaveCount(0)
})
