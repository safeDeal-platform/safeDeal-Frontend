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
        index += source[index] === '\\' ? 2 : 1
      }
      index += 1
    } else if (char === '\\') {
      index += 2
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

function calledName(node: ts.Node): string | undefined {
  if (!ts.isCallExpression(node)) return undefined
  const callee = node.expression
  if (ts.isIdentifier(callee)) return callee.text
  if (ts.isPropertyAccessExpression(callee)) {
    const owner = ts.isIdentifier(callee.expression) ? `${callee.expression.text}.` : '.'
    return owner + callee.name.text
  }
  return undefined
}

export const waitForTimeoutCall: ForbiddenSyntax = (node) => calledName(node)?.endsWith('.waitForTimeout') === true

export const realClockRead: ForbiddenSyntax = (node) =>
  calledName(node) === 'Date.now' ||
  (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Date' && (node.arguments?.length ?? 0) === 0)

const htmlAssignmentOperators = new Set([ts.SyntaxKind.EqualsToken, ts.SyntaxKind.PlusEqualsToken])
const htmlProperties = new Set(['innerHTML', 'outerHTML'])

export const unsafeHtmlOrEval: ForbiddenSyntax = (node) => {
  if (ts.isJsxAttribute(node) && node.name.getText() === 'dangerouslySetInnerHTML') return true
  if (ts.isBinaryExpression(node) && htmlAssignmentOperators.has(node.operatorToken.kind)) {
    const target = node.left
    return (ts.isPropertyAccessExpression(target) && htmlProperties.has(target.name.text)) ||
      (ts.isElementAccessExpression(target) && ts.isStringLiteralLike(target.argumentExpression) && htmlProperties.has(target.argumentExpression.text))
  }
  if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function') return true
  const name = calledName(node)
  return name === 'eval' || name === 'Function' || name === 'document.write' || name === 'document.writeln' || name?.endsWith('.insertAdjacentHTML') === true
}
