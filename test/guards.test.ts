import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'vitest'
import { commentsIn, isScannedForComments, occurrencesOf, readSource, trackedFiles, type Occurrence } from './guards/scan'

interface FrozenViolations {
  comments: Record<string, string[]>
  waitForTimeout: Record<string, number>
}

const frozen: FrozenViolations = JSON.parse(readFileSync(new URL('./guards/frozen.json', import.meta.url), 'utf8'))
const files = trackedFiles()

function multisetDifference(actual: string[], allowed: string[]): string[] {
  const remaining = new Map<string, number>()
  for (const item of allowed) remaining.set(item, (remaining.get(item) ?? 0) + 1)
  return actual.filter((item) => {
    const left = remaining.get(item) ?? 0
    if (left === 0) return true
    remaining.set(item, left - 1)
    return false
  })
}

function report(found: Occurrence[]): string {
  return found.map(({ path, line, text }) => `  ${path}:${line}  ${text}`).join('\n')
}

test('새로 쓴 코드에는 주석이 없다', () => {
  const added = files.filter(isScannedForComments).flatMap((path) =>
    multisetDifference(commentsIn(path, readSource(path)), frozen.comments[path] ?? []).map((comment) => `  ${path}  ${comment}`),
  )
  assert.deepEqual(added, [], [
    '새 주석이 들어왔습니다. 저장소 코드에는 설명·TODO·규칙 주석을 쓰지 않습니다.',
    '대신 의도를 함수·변수·테스트 이름으로 드러내고, 규칙은 테스트나 검사로 옮기세요.',
    '외부 제약 출처(라이브러리 버그 링크 등)처럼 꼭 필요한 한 줄이면 test/guards/frozen.json 의 comments 에 사람 승인을 받아 추가하고, PR 본문에 사유를 적으세요.',
    ...added,
  ].join('\n'))
})

test('동결 목록의 주석은 지운 만큼 목록에서도 지운다', () => {
  const stale = Object.entries(frozen.comments).flatMap(([path, allowed]) => {
    const actual = files.includes(path) ? commentsIn(path, readSource(path)) : []
    return multisetDifference(allowed, actual).map((comment) => `  ${path}  ${comment}`)
  })
  assert.deepEqual(stale, [], [
    '코드에서 사라진 주석이 test/guards/frozen.json 에 남아 있습니다. 아래 항목을 comments 목록에서 지우세요.',
    ...stale,
  ].join('\n'))
})

test('e2e 테스트는 고정 시간만큼 기다리지 않는다', () => {
  const overLimit = files.filter((path) => path.startsWith('e2e/')).flatMap((path) => {
    const found = occurrencesOf(/\bwaitForTimeout\s*\(/, path, readSource(path))
    return found.length > (frozen.waitForTimeout[path] ?? 0) ? found : []
  })
  assert.deepEqual(overLimit, [], [
    'e2e에 waitForTimeout 이 새로 들어왔습니다. 느린 CI에서 거짓 통과·거짓 실패를 만듭니다.',
    '응답이나 화면 상태를 기다리세요: expect(locator).toBeVisible(), page.waitForResponse(), 또는 page.clock.runFor().',
    report(overLimit),
  ].join('\n'))
})

test('동결 목록의 waitForTimeout 수는 실제 수보다 크지 않다', () => {
  const stale = Object.entries(frozen.waitForTimeout).flatMap(([path, allowed]) => {
    const actual = files.includes(path) ? occurrencesOf(/\bwaitForTimeout\s*\(/, path, readSource(path)).length : 0
    return actual < allowed ? [`  ${path}: 목록 ${allowed}개, 실제 ${actual}개`] : []
  })
  assert.deepEqual(stale, [], [
    'waitForTimeout 을 걷어낸 파일이 있습니다. test/guards/frozen.json 의 waitForTimeout 수를 실제 수로 줄이세요(0이면 항목을 지우세요).',
    ...stale,
  ].join('\n'))
})

test('e2e 테스트는 실제 시계를 읽지 않는다', () => {
  const realClock = files.filter((path) => path.startsWith('e2e/')).flatMap((path) =>
    occurrencesOf(/\bDate\.now\s*\(|\bnew Date\s*\(\s*\)/, path, readSource(path)),
  )
  assert.deepEqual(realClock, [], [
    'e2e에서 실제 시계(Date.now(), new Date())를 읽었습니다. 실행 시각에 따라 결과가 바뀝니다.',
    '고정 시각 상수를 두고 page.clock.install() 과 page.clock.pauseAt() 으로 브라우저 시계를 멈춘 뒤 쓰세요.',
    report(realClock),
  ].join('\n'))
})

test('화면 코드는 HTML 문자열을 직접 넣거나 문자열을 코드로 실행하지 않는다', () => {
  const unsafe = files.filter((path) => path.startsWith('src/')).flatMap((path) =>
    occurrencesOf(/dangerouslySetInnerHTML|\.(inner|outer)HTML\s*=|insertAdjacentHTML|document\.write|\beval\s*\(|new Function\s*\(/, path, readSource(path)),
  )
  assert.deepEqual(unsafe, [], [
    'XSS·코드 실행 위험이 있는 API를 썼습니다. 사용자 입력이 섞이면 스크립트가 실행됩니다.',
    'JSX로 글자를 그리세요(React가 인코딩합니다). HTML이 꼭 필요하면 보안 리뷰를 먼저 받으세요.',
    report(unsafe),
  ].join('\n'))
})
