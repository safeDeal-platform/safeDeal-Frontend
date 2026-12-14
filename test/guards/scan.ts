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
    return [...source.matchAll(/\/\*[\s\S]*?\*\//g)].map((match) => normalize(match[0]))
  }
  if (!scriptExtensions.some((extension) => path.endsWith(extension))) return []
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : path.endsWith('.mjs') ? ts.ScriptKind.JS : ts.ScriptKind.TS
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind)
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

export interface Occurrence {
  path: string
  line: number
  text: string
}

export function occurrencesOf(pattern: RegExp, path: string, source: string): Occurrence[] {
  return source.split('\n').flatMap((text, index) =>
    pattern.test(text) ? [{ path, line: index + 1, text: text.trim() }] : [],
  )
}
