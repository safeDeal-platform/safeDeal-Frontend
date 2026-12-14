import assert from 'node:assert/strict'
import { test } from 'vitest'
import { commentsIn, occurrencesOf, realClockRead, unsafeHtmlOrEval, waitForTimeoutCall, type ForbiddenSyntax } from './scan'

function lines(forbidden: ForbiddenSyntax, source: string, path = 'sample.tsx'): number[] {
  return occurrencesOf(forbidden, path, source).map((found) => found.line)
}

test('스크립트 주석은 줄 끝·JSX·블록 주석을 모두 찾고, 문자열·화면 글자·도구 지시자는 세지 않는다', () => {
  const source = [
    "const url = 'http://a // 아님 /* 아님 */'",
    'const a = 1 // 줄 끝',
    '/* 블록 */',
    'const view = <p>판매중으로 // 되돌리기 {/* JSX 주석 */}</p>',
    '// @ts-expect-error',
  ].join('\n')
  assert.deepEqual(commentsIn('sample.tsx', source), ['// 줄 끝', '/* 블록 */', '/* JSX 주석 */'])
})

test('CSS 주석은 실제 블록 주석만 찾고 문자열 안의 주석 표시는 세지 않는다', () => {
  const source = [
    '.example::after { content: "/* 표시할 문자열 */"; }',
    ".quote::before { content: '\\'/* 이스케이프 뒤 */'; }",
    '/* 진짜 주석 */',
    '.url { background: url("a/*b*/c.png"); }',
  ].join('\n')
  assert.deepEqual(commentsIn('sample.css', source), ['/* 진짜 주석 */'])
})

test('waitForTimeout 은 줄이 아니라 호출마다 센다', () => {
  const source = [
    'await page.waitForTimeout(100); await page.waitForTimeout(200)',
    'await page',
    '  .waitForTimeout(300)',
    "const text = 'page.waitForTimeout(1)'",
  ].join('\n')
  assert.deepEqual(lines(waitForTimeoutCall, source, 'sample.spec.ts'), [1, 1, 2])
})

test('실제 시계 읽기는 공백·줄바꿈이 섞여도 찾고, 값을 준 new Date(value) 는 허용한다', () => {
  const source = [
    'const a = Date . now()',
    'const b = new  Date()',
    'const c = new Date(',
    ')',
    "const d = new Date('2026-12-14T09:00:00Z')",
    'const e = new Date(fixed.getTime() - 60_000)',
  ].join('\n')
  assert.deepEqual(lines(realClockRead, source, 'sample.spec.ts'), [1, 2, 3])
})

test('innerHTML·outerHTML 은 대입과 += 만 막고 읽기·비교는 허용한다', () => {
  const source = [
    'element.innerHTML = value',
    'element.outerHTML += value',
    'element',
    '  .innerHTML',
    '  = value',
    "element['innerHTML'] = value",
    "if (element.innerHTML === '') {}",
    "if (element.outerHTML == '') {}",
    'const html = element.innerHTML',
  ].join('\n')
  assert.deepEqual(lines(unsafeHtmlOrEval, source), [1, 2, 3, 6])
})

test('eval·Function·document.write·insertAdjacentHTML·dangerouslySetInnerHTML 을 공백이 섞여도 찾는다', () => {
  const source = [
    'eval(code)',
    "const f = new  Function('return 1')",
    'document . write(value)',
    'document.writeln(value)',
    "element.insertAdjacentHTML('beforeend', value)",
    'const view = <div dangerouslySetInnerHTML={{ __html: value }} />',
    "const label = 'eval(code)'",
  ].join('\n')
  assert.deepEqual(lines(unsafeHtmlOrEval, source), [1, 2, 3, 4, 5, 6])
})
