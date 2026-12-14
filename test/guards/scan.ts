import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

export const repoRoot = new URL('../../', import.meta.url)

const scriptExtensions = ['.ts', '.tsx', '.mjs']
const styleExtensions = ['.css']

export function trackedFiles(): string[] {
  const output = execFileSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' })
  return output.split('\n').filter((path) => path.length > 0)
}

export function readSource(path: string): string {
  return readFileSync(new URL(path, repoRoot), 'utf8')
}

const toolDirective = /^(\/\/\/\s*<reference|\/\/\s*@ts-expect-error|\/\/\s*@ts-ignore|\/\/\s*eslint-|\/\*\s*eslint-)/

export function commentsIn(path: string, source: string): string[] {
  if (styleExtensions.some((extension) => path.endsWith(extension))) {
    return cssComments(source).map(normalize)
  }
  if (!scriptExtensions.some((extension) => path.endsWith(extension))) return []
  const file = parse(path, source)
  const starts = new Map<number, string>()
  const collectTrivia = (position: number) => {
    const sameLine = ts.getTrailingCommentRanges(source, position) ?? []
    const laterLines = ts.getLeadingCommentRanges(source, position) ?? []
    for (const range of [...sameLine, ...laterLines]) {
      starts.set(range.pos, source.slice(range.pos, range.end))
    }
  }
  const visit = (node: ts.Node) => {
    if (node.kind === ts.SyntaxKind.JsxText) return
    const children = node.getChildren(file)
    if (children.length === 0) collectTrivia(node.pos)
    children.forEach(visit)
  }
  visit(file)
  collectTrivia(file.endOfFileToken.pos)
  return [...starts.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, text]) => text)
    .filter((text) => !toolDirective.test(text))
    .map(normalize)
}

export function isScannedForComments(path: string): boolean {
  return [...scriptExtensions, ...styleExtensions].some((extension) => path.endsWith(extension))
}

function normalize(comment: string): string {
  return comment.replace(/\s+/g, ' ').trim()
}

function parse(path: string, source: string): ts.SourceFile {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : path.endsWith('.mjs') ? ts.ScriptKind.JS : ts.ScriptKind.TS
  return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind)
}

function cssComments(source: string): string[] {
  const comments: string[] = []
  let index = 0
  while (index < source.length) {
    const char = source[index]
    if (char === '"' || char === "'") {
      index += 1
      while (index < source.length && source[index] !== char && source[index] !== '\n') {
        index += escapeLength(source, index)
      }
      index += 1
    } else if (char === '\\') {
      index += escapeLength(source, index)
    } else if (startsUnquotedUrl(source, index)) {
      index = endOfUnquotedUrl(source, index + 4)
    } else if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2)
      const stop = end === -1 ? source.length : end + 2
      comments.push(source.slice(index, stop))
      index = stop
    } else {
      index += 1
    }
  }
  return comments
}

function escapeLength(source: string, index: number): number {
  if (source[index] !== '\\') return 1
  return source.startsWith('\r\n', index + 1) ? 3 : 2
}

function startsUnquotedUrl(source: string, index: number): boolean {
  if (source.slice(index, index + 4).toLowerCase() !== 'url(') return false
  if (index > 0 && /[\w\-\u0080-\uFFFF]/u.test(source[index - 1])) return false
  const value = source.slice(index + 4).trimStart()
  return !value.startsWith('"') && !value.startsWith("'")
}

function endOfUnquotedUrl(source: string, index: number): number {
  let cursor = index
  while (cursor < source.length && source[cursor] !== ')') cursor += escapeLength(source, cursor)
  return cursor + 1
}

export interface Occurrence {
  path: string
  line: number
  text: string
}

export type ForbiddenSyntax = (node: ts.Node) => boolean

export function occurrencesOf(forbidden: ForbiddenSyntax, path: string, source: string): Occurrence[] {
  if (!scriptExtensions.some((extension) => path.endsWith(extension))) return []
  const file = parse(path, source)
  const found: Occurrence[] = []
  const visit = (node: ts.Node) => {
    if (forbidden(node)) {
      const { line } = file.getLineAndCharacterOfPosition(node.getStart(file))
      found.push({ path, line: line + 1, text: node.getText(file).replace(/\s+/g, ' ') })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

const globalObjects = new Set(['globalThis', 'window', 'self'])

function accessPath(expression: ts.Expression): string[] {
  if (ts.isParenthesizedExpression(expression)) return accessPath(expression.expression)
  if (ts.isIdentifier(expression)) return [expression.text]
  if (ts.isPropertyAccessExpression(expression)) return [...accessPath(expression.expression), expression.name.text]
  if (ts.isElementAccessExpression(expression) && ts.isStringLiteralLike(expression.argumentExpression)) {
    return [...accessPath(expression.expression), expression.argumentExpression.text]
  }
  return ['<expression>']
}

function globalName(expression: ts.Expression): string {
  const path = accessPath(expression)
  while (path.length > 1 && globalObjects.has(path[0])) path.shift()
  return path.join('.')
}

function memberName(expression: ts.Expression): string | undefined {
  const path = accessPath(expression)
  return path.length > 1 ? path[path.length - 1] : undefined
}

function calledName(node: ts.Node): string | undefined {
  return ts.isCallExpression(node) ? globalName(node.expression) : undefined
}

function constructedName(node: ts.Node): string | undefined {
  return ts.isNewExpression(node) ? globalName(node.expression) : undefined
}

export const waitForTimeoutCall: ForbiddenSyntax = (node) =>
  ts.isCallExpression(node) && memberName(node.expression) === 'waitForTimeout'

const realClockCalls = new Set(['Date', 'Date.now'])

export const realClockRead: ForbiddenSyntax = (node) =>
  realClockCalls.has(calledName(node) ?? '') ||
  (constructedName(node) === 'Date' && ((node as ts.NewExpression).arguments?.length ?? 0) === 0)

const htmlAssignmentOperators = new Set([ts.SyntaxKind.EqualsToken, ts.SyntaxKind.PlusEqualsToken])
const htmlProperties = new Set(['innerHTML', 'outerHTML'])
const codeFromStringCalls = new Set(['eval', 'Function', 'document.write', 'document.writeln'])

export const unsafeHtmlOrEval: ForbiddenSyntax = (node) => {
  if (ts.isJsxAttribute(node) && node.name.getText() === 'dangerouslySetInnerHTML') return true
  if (ts.isBinaryExpression(node) && htmlAssignmentOperators.has(node.operatorToken.kind)) {
    return htmlProperties.has(memberName(node.left) ?? '')
  }
  if (constructedName(node) === 'Function') return true
  if (codeFromStringCalls.has(calledName(node) ?? '')) return true
  return ts.isCallExpression(node) && memberName(node.expression) === 'insertAdjacentHTML'
}
