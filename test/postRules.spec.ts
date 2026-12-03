import { describe, expect, it } from 'vitest'

import {
  asideFits,
  canCarryAside,
  cellNumber,
  collectSources,
  DROP_CAP_MIN_CHARS,
  dataLines,
  deltaColumns,
  deltaDomain,
  deltaPercent,
  endMarkAt,
  faqItems,
  hasDropCap,
  holdsFigure,
  isFaqHeading,
  isLedger,
  isTotalRow,
  NUMERIC_CELL,
  nodeText,
  numericColumns,
  type PNode,
  postOutline,
  pullQuoteCaption,
  readFaq,
  readingMinutes,
  sectionIds,
  statFigures,
  statSource,
  stepItems,
} from '../src/rules/postRules.js'

/**
 * The post template's render rules, positive and negative. `ledger` and `faq` change how plain
 * markdown looks, so each has a case where it must NOT fire.
 *
 * Falsification (each reverted), as FILE:LINE edits:
 * - src/rules/postRules.ts `isLedger` `isLedger`: `items.every(` -> `items.some(`: "does not fire when one item lacks the bold lead".
 * - src/rules/postRules.ts `isFaqHeading` `isFaqHeading`: drop the `/^(faq|...)$/i.test` condition (return `isH2(n)`):
 *   "does not fire for bold paragraphs under another heading".
 * - src/rules/postRules.ts `holdsFigure` `holdsFigure`: drop the `(?<![\d,.])` lookbehind: "does not match 177 inside 1,177".
 * - src/rules/postRules.ts `collectSources` `collectSources` same-site filter `&& strip(u.host) !== strip(siteHost)` removed: "drops same-site links and duplicates".
 */
const t = (text: string, format = 0): PNode => ({ format, text, type: 'text' })
const bold = (s: string) => t(s, 1)
const p = (...children: PNode[]): PNode => ({ children, type: 'paragraph' })
const h = (tag: string, s: string): PNode => ({ children: [t(s)], tag, type: 'heading' })
const li = (...children: PNode[]): PNode => ({ children, type: 'listitem' })
const ul = (...items: PNode[]): PNode => ({ children: items, listType: 'bullet', type: 'list' })
const link = (url: string, s = url): PNode => ({ children: [t(s)], fields: { linkType: 'custom', url }, type: 'link' })
const cell = (s: string): PNode => ({ children: [p(t(s))], type: 'tablecell' })
const table = (rows: string[][]): PNode => ({ children: rows.map((r) => ({ children: r.map(cell), type: 'tablerow' })), type: 'table' })

const sectionsFrom = (nodes: PNode[]) => postOutline({ children: nodes, type: 'root' }, 'site.test').sections

describe('ledger', () => {
  const timeline = ul(
    li(bold('September 26, 2025.'), t(' Cloudflare turned MCP.')),
    li(bold('October 16, 2025.'), t(' Anthropic shipped skills.')),
  )
  it('fires for a list where every item opens with a bold lead-in', () => {
    expect(isLedger(timeline)).toBe(true)
  })
  it('does not fire when one item lacks the bold lead', () => {
    expect(isLedger(ul(li(bold('A.'), t(' one')), li(t('plain item'))))).toBe(false)
  })
  it('does not fire for a one-item list, an ordered list, or a bold lead with nothing after it', () => {
    expect(isLedger(ul(li(bold('A.'), t(' one'))))).toBe(false)
    expect(isLedger({ ...timeline, listType: 'number' })).toBe(false)
    expect(isLedger(ul(li(bold('A.')), li(bold('B.'))))).toBe(false)
  })
})

describe('faq', () => {
  const body = [
    h('h2', 'FAQ'),
    p(bold('Is MCP dead?')),
    p(t('No.')),
    p(bold('Why?')),
    p(t('Because.')),
    p(t('More.')),
    h('h2', 'After'),
    p(bold('Not a question')),
  ]
  it('fires under ## FAQ, stops at the next h2, and groups answers', () => {
    const g = readFaq(body, 0)
    expect(g.items.map((i) => i.question)).toEqual(['Is MCP dead?', 'Why?'])
    expect(g.items[1]!.answer).toHaveLength(2)
    expect(g.end).toBe(6)
  })
  it('matches the long heading, case-insensitively', () => {
    expect(isFaqHeading(h('h2', 'Frequently asked questions'))).toBe(true)
    expect(isFaqHeading(h('h2', 'faq'))).toBe(true)
  })
  it('does not fire for bold paragraphs under another heading', () => {
    expect(isFaqHeading(h('h2', 'Notes'))).toBe(false)
    expect(isFaqHeading(h('h3', 'FAQ'))).toBe(false)
    expect(faqItems([h('h2', 'Notes'), p(bold('Looks like a question?')), p(t('x'))])).toEqual([])
  })
  it('a bold word inside a longer paragraph is not a question', () => {
    expect(readFaq([h('h2', 'FAQ'), p(bold('Bold'), t(' and more'))], 0).items).toHaveLength(0)
  })
})

describe('pull quote', () => {
  it('consumes a dash paragraph as the caption, prefix stripped', () => {
    expect(
      pullQuoteCaption(p(t('— Cloudflare, Code Mode')))
        ?.map((n) => n.text)
        .join(''),
    ).toBe('Cloudflare, Code Mode')
    expect(
      pullQuoteCaption(p(t('-- Name')))
        ?.map((n) => n.text)
        .join(''),
    ).toBe('Name')
  })
  it('keeps a link in the attribution', () => {
    const cap = pullQuoteCaption(p(t('— Cloudflare, '), link('https://example.test/cm', 'Code Mode'), t(', 2025')))
    expect(cap?.map((n) => n.type)).toEqual(['text', 'link', 'text'])
    expect(cap?.[0]?.text).toBe('Cloudflare, ')
  })
  it('leaves a normal paragraph alone', () => {
    expect(pullQuoteCaption(p(t('A normal paragraph.')))).toBeNull()
    expect(pullQuoteCaption(p(t('-not a dash rule')))).toBeNull()
    expect(pullQuoteCaption(undefined)).toBeNull()
  })
})

describe('tables', () => {
  it('numeric cells: 11,979, 66% and $0.15 yes; a range no', () => {
    for (const s of ['11,979', '66%', '$0.15', '~4,450', '12 ms']) expect(NUMERIC_CELL.test(s), s).toBe(true)
    for (const s of ['3,510 to 4,616', 'none', '']) expect(NUMERIC_CELL.test(s), s).toBe(false)
  })
  it('numericColumns needs every body row numeric', () => {
    expect(
      numericColumns(
        table([
          ['A', 'B', 'C'],
          ['x', '1', 'a'],
          ['y', '2', '3'],
        ]),
      ),
    ).toEqual([false, true, false])
  })
  it('a Total row is a total row', () => {
    expect(isTotalRow([cell('Total, 8 servers'), cell('1')])).toBe(true)
    expect(isTotalRow([cell('Subtotal'), cell('1')])).toBe(false)
  })
})

describe('sources', () => {
  const root: PNode = {
    children: [
      p(
        link('https://a.example/x', 'A'),
        link('https://site.test/products/widget', 'mine'),
        link('https://a.example/x', 'dup'),
        link('https://www.b.example/y', 'B'),
        link('/relative'),
      ),
    ],
    type: 'root',
  }
  it('drops same-site links and duplicates, strips www, keeps reading order', () => {
    expect(collectSources(root, 'site.test').map((s) => [s.host, s.text])).toEqual([
      ['a.example', 'A'],
      ['b.example', 'B'],
    ])
  })
  it('the page hides the list under three links', () => {
    expect(postOutline(root, 'site.test').sources.length).toBeLessThan(3)
  })
})

describe('stats', () => {
  const sections = sectionsFrom([
    h('h2', 'Cost'),
    p(t('Listed 177 tokens, then 285 at first use.')),
    h('h2', 'Other'),
    p(t('Only 1,177 here.')),
  ])
  it('statSource links 177 vs 285 to the section holding both', () => {
    expect(statSource('177 vs 285', sections)?.id).toBe('cost')
  })
  it('does not match 177 inside 1,177, and no section means null', () => {
    expect(holdsFigure('Only 1,177 here.', '177')).toBe(false)
    expect(statSource('177', sectionsFrom([h('h2', 'Other'), p(t('Only 1,177 here.'))]))).toBeNull()
    expect(statSource('9,999', sections)).toBeNull()
  })
  it('does not match 177 inside 177.5 or 177,000 either, but does at a sentence end', () => {
    expect(holdsFigure('is 177.5 here', '177')).toBe(false)
    expect(holdsFigure('is 177,000 here', '177')).toBe(false)
    expect(holdsFigure('it was 177.', '177')).toBe(true)
    expect(holdsFigure('177, then 285', '177')).toBe(true)
  })
  it('a stat strip is not evidence for its own figure, wherever it sits', () => {
    const strip: PNode = {
      fields: { blockType: 'stats', content: { root: { children: [ul(li(bold('9,999'), t(' tokens')))], type: 'root' } } },
      type: 'block',
    }
    expect(statSource('9,999', sectionsFrom([h('h2', 'Cost'), strip, p(t('Nothing here.'))]))).toBeNull()
    expect(statSource('9,999', sectionsFrom([h('h2', 'Cost'), strip, p(t('It was 9,999 tokens.'))]))?.id).toBe('cost')
  })
  it('reads the figures out of a value', () => {
    expect(statFigures('177 vs 285')).toEqual(['177', '285'])
    expect(statFigures('about 4,450')).toEqual(['4,450'])
    expect(statFigures('66%')).toEqual(['66%'])
  })
  it('hoists a stats block only at index 0', () => {
    const stats: PNode = { fields: { blockType: 'stats' }, type: 'block' }
    const first = postOutline({ children: [stats, p(t('x'))], type: 'root' }, 'site.test')
    expect(first.hoisted).toBe(stats)
    expect(first.nodes).toHaveLength(1)
    const later = postOutline({ children: [p(t('x')), stats], type: 'root' }, 'site.test')
    expect(later.hoisted).toBeNull()
    expect(later.nodes).toHaveLength(2)
  })
})

describe('bars cell numbers', () => {
  it('scales k and M and leaves units alone', () => {
    expect(cellNumber('1k')).toBe(1000)
    expect(cellNumber('2.5K')).toBe(2500)
    expect(cellNumber('3M')).toBe(3_000_000)
    expect(cellNumber('26,469')).toBe(26469)
    expect(cellNumber('12 ms')).toBe(12)
    expect(cellNumber('66%')).toBe(66)
  })
})

describe('ids and reading time', () => {
  it('a heading never takes an id the page shell uses', () => {
    expect(sectionIds(['Post', 'Main', 'Sources h'])).toEqual(['post-2', 'main-2', 'sources-h-2'])
  })
  it('ids are slugs, deduplicated with -2, -3', () => {
    expect(sectionIds(['Results', 'Results', 'Results', 'What is MCP?'])).toEqual(['results', 'results-2', 'results-3', 'what-is-mcp'])
  })
  it('2,371 words is 11 minutes, and never under 1', () => {
    expect(readingMinutes(2371)).toBe(11)
    expect(readingMinutes(0)).toBe(1)
    expect(readingMinutes(230)).toBe(1)
    expect(readingMinutes(231)).toBe(2)
  })
})

/**
 * Falsification (each reverted):
 * - `statSource`: drop the `s.data` pass (`sections.find((s) => holds(s.text))` only): "a stat points at
 *   the section whose data blocks prove it" goes RED (it links to the prose that says "up to 34%" first).
 * - `deltaDomain`: skip the rounding (`min`/`max` unrounded): "rounds out to a nice step" goes RED.
 * - `stepItems`: drop the `listType !== 'number'` guard: "steps need an ordered list" goes RED.
 */
describe('statSource prefers the data that proves a figure', () => {
  const tbl = table([
    ['Prompt', 'Main', 'Change'],
    ['en-1', '49.9', '+34%'],
  ])
  const delta: PNode = {
    fields: { blockType: 'dataTable', content: { root: { children: [tbl], type: 'root' } }, variant: 'delta' },
    type: 'block',
  }
  const sections = sectionsFrom([h('h2', 'Why it matters'), p(t('Structured output is up to +34% faster.')), h('h2', 'Benchmarks'), delta])
  it('a stat points at the section whose data blocks hold it, not the first prose mention', () => {
    expect(statSource('+34%', sections)?.id).toBe('benchmarks')
  })
  it('falls back to the first section whose text holds it when no data block does', () => {
    expect(statSource('up to', sections)).toBeNull()
    const prose = sectionsFrom([h('h2', 'Why'), p(t('It saved 4,450 tokens.')), h('h2', 'Later'), p(t('Again 4,450.'))])
    expect(statSource('4,450', prose)?.id).toBe('why')
  })
  it('a plain table and every data variant count as data', () => {
    const plain = sectionsFrom([h('h2', 'Prose'), p(t('Saved 90 tokens.')), h('h2', 'Table'), tbl])
    expect(statSource('49.9', plain)?.id).toBe('table')
    expect(statSource('90', plain)?.id).toBe('prose')
  })
})

describe('aside, steps and delta rules', () => {
  const list = (type: 'bullet' | 'number', ...items: PNode[]): PNode => ({ children: items, listType: type, type: 'list' })
  it('an aside holds one or two paragraphs and counts its text', () => {
    expect(asideFits({ children: [p(t('abc')), p(t('de'))], type: 'root' })).toEqual({ chars: 5, shape: true })
    expect(asideFits({ children: [p(t('a')), p(t('b')), p(t('c'))], type: 'root' }).shape).toBe(false)
    expect(asideFits({ children: [ul(li(t('a')))], type: 'root' }).shape).toBe(false)
    expect(asideFits({ children: [], type: 'root' }).shape).toBe(false)
  })
  it('only a paragraph or a list can carry an aside', () => {
    expect([p(), ul(), h('h2', 'x'), table([['a'], ['b']]), undefined].map(canCarryAside)).toEqual([true, true, false, false, false])
  })
  it('steps need an ordered list; the name loses its trailing period and the text its leading space', () => {
    expect(stepItems(list('bullet', li(bold('A.'), t(' x'))))).toBeNull()
    const items = stepItems(list('number', li(bold('Draft.'), t(' Guess the tokens.')), li(t('no bold'))))
    expect(items?.map((i) => i.name)).toEqual(['Draft', null])
    expect(items?.[0]?.rest.map((n) => n.text)).toEqual(['Guess the tokens.'])
  })
  it('a nested list inside a step is not a steps list', () => {
    expect(stepItems(list('number', li(bold('A.'), t(' x'), list('bullet', li(t('y'))))))).toBeNull()
  })
  it('a delta table: numeric columns 2 and 3, the first all-percent column after them is the delta column', () => {
    const rows = [
      ['Prompt', 'Main', 'Change', 'Change vs main', 'Off'],
      ['a', '49.9', '65.5', '+31%', '49.7'],
      ['b', '50.2', '60.8', '\u221221%', '50.0'],
    ]
    expect(deltaColumns(table(rows))).toEqual({ deltaCol: 3, numeric: true, rows: 2 })
    expect(
      deltaColumns(
        table([
          ['P', 'Main', 'Change'],
          ['a', '1', 'words'],
        ]),
      ).numeric,
    ).toBe(false)
    expect(
      deltaColumns(
        table([
          ['P', 'Main'],
          ['a', '1'],
        ]),
      ).numeric,
    ).toBe(false)
    expect(
      deltaColumns(
        table([
          ['P', 'B', 'A', 'D'],
          ['a', '1', '2', '+1'],
          ['b', '1', '2', '+9%'],
        ]),
      ).deltaCol,
    ).toBeNull()
  })
  it('rounds the axis out to the smallest nice step with 3 to 7 ticks', () => {
    // 49.9 to 65.5 padded by 8% is 48.7..66.7; step 5 rounds it out to 45..70 (step 1 and 2 give more than 6 intervals).
    const d = deltaDomain([49.9, 50.2, 65.5, 60.8])
    expect(d.ticks).toEqual([45, 50, 55, 60, 65, 70])
    expect([d.min, d.max]).toEqual([45, 70])
    expect(deltaDomain([0, 100]).ticks).toEqual([-50, 0, 50, 100, 150])
    for (const range of [
      [1, 2],
      [3, 3],
      [100, 100.5],
      [2000, 91000],
      [0.2, 0.9],
    ]) {
      const n = deltaDomain(range).ticks.length
      expect(n, String(range)).toBeGreaterThanOrEqual(3)
      expect(n, String(range)).toBeLessThanOrEqual(7)
    }
  })
  it('positions a value on the axis in percent', () => {
    const d = deltaDomain([49.9, 65.5])
    expect(deltaPercent(d.min, d)).toBe(0)
    expect(deltaPercent(d.max, d)).toBe(100)
    expect(deltaPercent(55, { max: 60, min: 50, ticks: [] })).toBe(50)
  })
})

describe('endMarkAt and dataLines', () => {
  const tx = (text: string): PNode => ({ format: 0, text, type: 'text' })
  const para = (text: string): PNode => ({ children: [tx(text)], type: 'paragraph' })
  it('hasDropCap needs a letter first, in plain text', () => {
    const long = (start: string) => para(start + ' x'.repeat(100))
    expect(hasDropCap(long('Structured'))).toBe(true)
    expect(hasDropCap(long('\u00c9t\u00e9 is a letter too'))).toBe(true)
    expect(hasDropCap(long('34% faster'))).toBe(false)
    // the threshold: 159 characters is two lines at the widest measure, 160 is three
    expect(hasDropCap(para('A'.repeat(DROP_CAP_MIN_CHARS - 1)))).toBe(false)
    expect(hasDropCap(para('A'.repeat(DROP_CAP_MIN_CHARS)))).toBe(true)
    expect(hasDropCap({ children: [], type: 'paragraph' })).toBe(false)
  })
  it('endMarkAt picks the last block before the FAQ, never the FAQ', () => {
    const faq: PNode[] = [{ children: [tx('FAQ')], tag: 'h2', type: 'heading' }, para('Q'), para('A')]
    expect(endMarkAt([para('a'), para('b'), ...faq])).toEqual({ at: 1, on: 'paragraph' })
    expect(endMarkAt([para('a'), { type: 'table' }])).toEqual({ at: 1, on: 'alone' })
    const aside: PNode = { fields: { blockType: 'callout', variant: 'aside' }, type: 'block' }
    expect(endMarkAt([para('a'), para('b'), aside])).toEqual({ at: 1, on: 'paragraph' })
    expect(endMarkAt([])).toBeNull()
  })
  it('dataLines reads one Note and one Source after the table and ignores other paragraphs', () => {
    const root: PNode = { children: [{ type: 'table' }, para('Other.'), para('Source: s'), para('Note: n')], type: 'root' }
    const { note, source } = dataLines(root)
    expect([nodeText(note ?? undefined), nodeText(source ?? undefined)]).toEqual(['Note: n', 'Source: s'])
    expect(dataLines({ children: [{ type: 'table' }], type: 'root' })).toEqual({ note: null, source: null })
  })
})
