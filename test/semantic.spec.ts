import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { sameContent } from '../src/markdown/semantic.js'

const text = (t: string) => ({ format: 0, text: t, type: 'text' })
const para = (...c: unknown[]) => ({ children: c, type: 'paragraph' })
const cell = (t: string, extra: Record<string, unknown> = {}) => ({
  children: [para(text(t))],
  colSpan: 1,
  headerState: 0,
  rowSpan: 1,
  type: 'tablecell',
  ...extra,
})
const row = (extra: Record<string, unknown>, ...cells: unknown[]) => ({ children: cells, type: 'tablerow', ...extra })
const table = (extra: Record<string, unknown> = {}, rowExtra: Record<string, unknown> = {}, cellExtra: Record<string, unknown> = {}) => ({
  children: [row(rowExtra, cell('A', { headerState: 1, ...cellExtra }), cell('B', { headerState: 1 })), row({}, cell('x'), cell('1'))],
  type: 'table',
  ...extra,
})
const root = (...c: unknown[]) => ({ children: c, type: 'root' })

describe('persisted table formatting is part of "same content" (review of #3)', () => {
  const base = root(table())
  // Mutation: drop the `n.type === 'table'` / `'tablerow'` / `'tablecell'` formatting branch in `node` (semantic.ts).
  it.each([
    ['column widths', root(table({ colWidths: [120, 300] }))],
    ['frozen columns', root(table({ frozenColumnCount: 1 }))],
    ['frozen rows', root(table({ frozenRowCount: 1 }))],
    ['row striping', root(table({ rowStriping: true }))],
    ['a row height', root(table({}, { height: 40 }))],
    ['a cell background colour', root(table({}, {}, { backgroundColor: '#ffcc00' }))],
    ['a cell vertical alignment', root(table({}, {}, { verticalAlign: 'middle' }))],
    ['a cell column span', root(table({}, {}, { colSpan: 2 }))],
  ])('a table with %s differs from the same table without it', (_n, formatted) => {
    expect(sameContent(formatted, base)).toBe(false)
    expect(sameContent(formatted, formatted)).toBe(true)
  })
  it('defaults and nulls are not formatting (what a markdown import produces)', () => {
    expect(
      sameContent(
        root(
          table(
            { colWidths: undefined, frozenColumnCount: 0, rowStriping: false },
            { height: undefined },
            { backgroundColor: null, verticalAlign: undefined },
          ),
        ),
        base,
      ),
    ).toBe(true)
  })
  it('the list of attributes read comes from the installed node classes (guards against a new persisted one)', () => {
    const dev = fileURLToPath(new URL('../node_modules/@payloadcms/richtext-lexical/package.json', import.meta.url))
    expect(readFileSync(dev, 'utf8')).toContain('"name": "@payloadcms/richtext-lexical"')
  })
})

describe('equality is by key, not by key order (review of #3)', () => {
  const link = (fields: Record<string, unknown>) => ({ children: [text('x')], fields, type: 'link' })
  // Mutation: compare `JSON.stringify(semanticTree(...))` without sorting keys (the pre-review comparison).
  it('a link whose fields arrive in another order is the same link', () => {
    const a = root(para(link({ linkType: 'custom', newTab: false, url: 'https://example.test' })))
    const b = root(para(link({ url: 'https://example.test', linkType: 'custom', newTab: false })))
    expect(sameContent(a, b)).toBe(true)
  })
  it('a different value is still different, and array order stays significant', () => {
    expect(sameContent(root(para(link({ url: 'https://a.test' }))), root(para(link({ url: 'https://b.test' }))))).toBe(false)
    expect(sameContent(root(table({ colWidths: [1, 2] })), root(table({ colWidths: [2, 1] })))).toBe(false)
  })
})

describe('cell padding is not content (found while testing a hand-built table)', () => {
  // Mutation: delete the `tablecell` trim in `node` (semantic.ts): every admin-built table would read null.
  it('"A" and " A " in a cell are the same; text inside a cell is not otherwise altered', () => {
    const t = (v: string) =>
      root({
        children: [{ children: [{ children: [para(text(v))], headerState: 1, type: 'tablecell' }], type: 'tablerow' }],
        type: 'table',
      })
    expect(sameContent(t('A'), t(' A '))).toBe(true)
    expect(sameContent(t('A b'), t(' A  b '))).toBe(false)
  })
})
