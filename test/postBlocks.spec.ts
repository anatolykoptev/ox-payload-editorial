import { describe, expect, it } from 'vitest'

import { spaceDirectives } from '../src/markdown/directive.js'
import { DATA_TABLE_NAMES } from '../src/registry.js'
import { dataLineWord } from '../src/rules/dataLine.js'
import { blockUnsafe, postBlockProblem } from '../src/rules/postBlocks.js'
import { containsWords, dataLines, dataTailProblem, type PNode, parseDeltaCell, postOutline, statSource } from '../src/rules/postRules.js'

const t = (text: string, format = 0): PNode => ({ format, text, type: 'text' })
const p = (...c: PNode[]): PNode => ({ children: c, type: 'paragraph' })
const h2 = (s: string): PNode => ({ children: [t(s)], tag: 'h2', type: 'heading' })
const cell = (s: string, header: number): PNode => ({ children: [p(t(s))], headerState: header, type: 'tablecell' })
const table = (rows: string[][]): PNode => ({
  children: rows.map((r, i) => ({ children: r.map((c) => cell(c, i === 0 ? 1 : 0)), type: 'tablerow' })),
  type: 'table',
})
const block = (blockType: string, variant: string | undefined, children: PNode[], title?: string): PNode => ({
  fields: { blockType, content: { root: { children, type: 'root' } }, ...(variant ? { variant } : {}), ...(title ? { title } : {}) },
  type: 'block',
})
const pull = (text: string, title?: string): PNode => block('callout', 'pull', [p(t(text, 2))], title)
const SENTENCE = 'Remove the index and the query slows tenfold. Add it back and it recovers, with no warning anywhere.'
const body = (...mid: PNode[]): PNode => ({ children: [p(t('Lead paragraph.')), h2('Why'), p(t(SENTENCE)), ...mid], type: 'root' })
const problem = (...mid: PNode[]) => postBlockProblem(body(...mid))
const DELTA = table([
  ['Prompt', 'Main', 'Change', 'Delta'],
  ['a', '1.2s', '900ms', '-25%'],
  ['b', '1.0s', '800ms', '-20%'],
])
const note = (s: string): PNode => p(t(s))

/**
 * The write rules of PR B (docs/content-blocks.md). Each rule names its mutation: revert it and the
 * test goes RED (a message assertion, never a compile error).
 */
describe(':::pull', () => {
  it('accepts a sentence the body repeats word for word, folding curly quotes and dashes', () => {
    expect(problem(pull(SENTENCE))).toBeNull()
    const curly = body(p(t('He said “it left” — twice.')), pull('He said "it left" - twice.'))
    expect(postBlockProblem(curly)).toBeNull()
  })
  // Mutation: in `pullProblem`, delete the `quotableTexts(...).some(...)` check.
  it('refuses a quote that is not in the body, with the Pull rule message', () => {
    expect(problem(pull('Nothing here says this.'))).toBe(
      'Pull rule: a :::pull repeats a sentence of this article word for word; "Nothing here says this." is not in the body.',
    )
  })
  // Mutation: in `quotableTexts`, drop the `n.fields.variant !== 'pull'` exclusion (a pull could then quote a pull).
  it('a pull cannot be sourced from another pull', () => {
    const doc: PNode = {
      children: [
        p(t('Lead.')),
        h2('A'),
        p(t('Middle.')),
        pull('Only said inside a pull.'),
        p(t('Next.')),
        pull('Only said inside a pull.'),
      ],
      type: 'root',
    }
    expect(postBlockProblem(doc)).toContain('is not in the body')
  })
  // Mutation: in `pullProblem`, delete the `index === 0 || isH2(...)` line.
  it('refuses a pull at the top of the body or of a section', () => {
    const msg = 'Pull rule: a pull quote sits between paragraphs, not at the top of a section.'
    expect(postBlockProblem({ children: [pull('x'), p(t('x'))], type: 'root' })).toBe(msg)
    expect(postBlockProblem({ children: [p(t('Lead.')), h2('S'), pull(SENTENCE), p(t(SENTENCE))], type: 'root' })).toBe(msg)
  })
  // Mutation: in `pullProblem`, delete the `title` check, the `plain` check or the length check.
  it('refuses a label, a link, code, bold, a second paragraph and more than 200 characters', () => {
    expect(problem(pull(SENTENCE, 'Label'))).toBe('Pull rule: a :::pull has no label; its text is the quote.')
    const shape = 'Pull rule: a :::pull holds one paragraph of plain text (italic allowed; no bold, link, code or line break).'
    expect(problem(block('callout', 'pull', [p(t(SENTENCE, 1))]))).toBe(shape)
    expect(problem(block('callout', 'pull', [p(t(SENTENCE, 16))]))).toBe(shape)
    expect(
      problem(
        block('callout', 'pull', [p({ children: [t(SENTENCE)], fields: { linkType: 'custom', url: 'https://e.test' }, type: 'link' })]),
      ),
    ).toBe(shape)
    expect(problem(block('callout', 'pull', [p(t(SENTENCE)), p(t('two'))]))).toBe(shape)
    const long = 'word '.repeat(45).trim()
    expect(postBlockProblem({ children: [p(t('Lead.')), p(t(long)), pull(long)], type: 'root' })).toBe(
      `Pull rule: a pull quote is at most 200 characters; this one is ${long.length}.`,
    )
  })
})

describe('Note and Source lines', () => {
  const data = (variant: string, ...tail: PNode[]) =>
    block('dataTable', variant, [
      table([
        ['A', 'B'],
        ['x', '1'],
        ['y', '2'],
      ]),
      ...tail,
    ])
  it('accepts none, a Note, a Source, or a Note then a Source, on every data variant', () => {
    for (const v of DATA_TABLE_NAMES) {
      if (v === 'delta') continue
      for (const tail of [[], [note('Note: one')], [note('Source: two')], [note('Note: one'), note('Source: two')]])
        expect(problem(data(v, ...tail))).toBeNull()
    }
    expect(problem(block('dataTable', 'delta', [DELTA, note('Note: n'), note('Source: s')]))).toBeNull()
  })
  // Mutation: in `dataTailProblem`, delete the order/shape check at the top.
  it('refuses a Source before a Note, two Notes and any other paragraph', () => {
    const msg = 'Data rule: after the table a data block holds only a "Note: " line and then a "Source: " line, one each.'
    expect(problem(data('table', note('Source: s'), note('Note: n')))).toBe(msg)
    expect(problem(data('table', note('Note: a'), note('Note: b')))).toBe(msg)
    expect(problem(data('table', note('Some other paragraph.')))).toBe(msg)
  })
  // Mutation: in `dataTailProblem`, delete the length, line-break or bold check.
  it('refuses a line over 240 characters, a line break and bold', () => {
    const over = `Note: ${'a'.repeat(236)}`
    expect(problem(data('table', note(over)))).toBe(
      `Data rule: a note or source line is one line of at most 240 characters; this one is ${over.length}.`,
    )
    expect(problem(data('table', note(`Note: ${'a'.repeat(234)}`)))).toBeNull()
    expect(problem(data('table', p(t('Note: a'), { type: 'linebreak' }, t('b'))))).toBe(
      'Data rule: a note or source line is one line; it cannot contain a line break.',
    )
    expect(problem(data('table', p(t('Note: '), t('bold', 1))))).toBe(
      'Data rule: a note or source line is plain text, links and inline code: no bold or italic.',
    )
  })
  // Mutation: in `blockUnsafe`, restore `|| rest.length` (refuse any tail): a stored block with a Note stops being round-trippable.
  it('the read side agrees: a stored block with a valid tail is markdown-safe, an invalid one is not', () => {
    const f = (...tail: PNode[]) => data('table', ...tail).fields as Parameters<typeof blockUnsafe>[0]
    expect(blockUnsafe(f(note('Note: n'), note('Source: s')))).toBeNull()
    expect(blockUnsafe(f(note('Source: s'), note('Note: n')))).not.toBeNull()
  })
})

describe(':::delta units', () => {
  // Mutation: in `parseDeltaCell`, return `unit: raw` for ms (no normalisation).
  it('reads ms as seconds', () => {
    expect(parseDeltaCell('900ms')).toEqual({ raw: 'ms', unit: 's', value: 0.9 })
    expect(parseDeltaCell('1.2s')).toEqual({ raw: 's', unit: 's', value: 1.2 })
    expect(parseDeltaCell('66%')).toEqual({ raw: '%', unit: '%', value: 66 })
    expect(parseDeltaCell('n/a')).toBeNull()
  })
  it('accepts s against ms (one unit after normalisation)', () => {
    expect(problem(block('dataTable', 'delta', [DELTA]))).toBeNull()
  })
  // Mutation: in `postBlockProblem`, delete the `deltaUnitProblem(table)` call.
  it('refuses a unit that differs inside a row, and across rows', () => {
    const mixed = table([
      ['Prompt', 'Main', 'Change'],
      ['a', '1.2s', '90%'],
      ['b', '1.0s', '2.0s'],
    ])
    expect(problem(block('dataTable', 'delta', [mixed]))).toBe('Delta rule: "before" and "after" must be in one unit; row "a" has s and %.')
    const rows = table([
      ['Prompt', 'Main', 'Change'],
      ['a', '1.2s', '2.0s'],
      ['b', '10%', '20%'],
    ])
    expect(problem(block('dataTable', 'delta', [rows]))).toBe('Delta rule: every row must be in one unit; row "b" has % and row "a" has s.')
  })
})

describe('stat evidence', () => {
  // Mutation: in `bodySections`, push `deepText(node)` again instead of `evidenceText(node)`.
  it('a caption, a header or a note that holds the figure is not evidence; a body cell is', () => {
    const only = (blk: PNode) => postOutline({ children: [h2('Results'), blk], type: 'root' }, 'site.test').sections
    const captionOnly = block(
      'dataTable',
      'table',
      [
        table([
          ['Metric', 'Target: +34%'],
          ['speed', 'up'],
        ]),
        note('Note: reached +34% at best'),
      ],
      'Target: +34%',
    )
    const [s1] = only(captionOnly)
    expect(statSource('+34%', [s1!])).toEqual(s1) // found as prose
    expect(s1!.data).not.toContain('34%')
    const [s2] = only(
      block('dataTable', 'table', [
        table([
          ['Metric', 'Change'],
          ['speed', '+34%'],
        ]),
      ]),
    )
    expect(s2!.data).toContain('+34%')
  })
  it('a figure found only in a caption links to the prose section, not to a table that lacks it', () => {
    const sections = postOutline(
      {
        children: [
          h2('First'),
          block(
            'dataTable',
            'table',
            [
              table([
                ['A', 'B'],
                ['x', '1'],
              ]),
            ],
            'Target: +34%',
          ),
          h2('Second'),
          block('dataTable', 'table', [
            table([
              ['A', 'B'],
              ['x', '+34%'],
            ]),
          ]),
        ],
        type: 'root',
      },
      'site.test',
    ).sections
    expect(statSource('+34%', sections)?.title).toBe('Second')
  })
})

describe('aside after a quotation', () => {
  const aside = block('callout', 'aside', [p(t('A gloss.'))])
  const quote: PNode = { children: [t('One line.')], type: 'quote' }
  // Mutation: in `postBlockProblem`, delete the `pointsAtQuote(...)` check.
  it('refuses an aside right after a quotation attribution', () => {
    const msg = 'Aside rule: an aside cannot follow a quotation or its attribution; it annotates a paragraph or list of the article.'
    expect(postBlockProblem({ children: [p(t('Lead.')), quote, p(t('— Someone, somewhere')), aside], type: 'root' })).toBe(msg)
    expect(postBlockProblem({ children: [p(t('Lead.')), p(t('Plain paragraph.')), aside], type: 'root' })).toBeNull()
  })
})

describe(':::stats item count', () => {
  const stats = (n: number) =>
    block('stats', undefined, [
      {
        children: Array.from({ length: n }, (_, i) => ({ children: [t(`${i + 1}0%`, 1), t(' label')], type: 'listitem' })),
        listType: 'bullet',
        type: 'list',
      },
    ])
  // Mutation: set STATS_MIN back to 2.
  it('a single stat is a band of its main cell alone; five are refused', () => {
    expect(postBlockProblem({ children: [stats(1), p(t('10% in the text. 20% 30% 40% 50%'))], type: 'root' })).toBeNull()
    expect(postBlockProblem({ children: [stats(5), p(t('x'))], type: 'root' })).toBe('Stats rule: a stat strip holds 1 to 4 items; got 5.')
  })
})

const link = (url: string, ...kids: PNode[]): PNode => ({ children: kids, fields: { linkType: 'custom', url }, type: 'link' })
const dataBlock = (variant: string, ...tail: PNode[]) =>
  block('dataTable', variant, [
    table([
      ['A', 'B'],
      ['x', '1'],
      ['y', '2'],
    ]),
    ...tail,
  ])
const tailProblem = (...tail: PNode[]) => postBlockProblem({ children: [p(t('Lead.')), dataBlock('table', ...tail)], type: 'root' })
const PLAIN = 'Data rule: a note or source line is plain text, links and inline code: no bold or italic.'

describe('pull quotes match on whole words (#68)', () => {
  const refused = (quote: string, source: string) =>
    postBlockProblem({ children: [p(t('Lead.')), h2('S'), p(t(source)), pull(quote), p(t('After.'))], type: 'root' })
  // Mutation: in `pullProblem`, replace `containsWords(t, text)` with `t.includes(text)`.
  it('refuses a pull that begins or ends inside a word of the body', () => {
    expect(refused('safe.', 'This is unsafe.')).toBe(
      'Pull rule: a :::pull repeats a sentence of this article word for word; "safe." is not in the body.',
    )
    expect(refused('This is unsa', 'This is unsafe.')).toContain('is not in the body')
    expect(refused('the query', 'In the queryable form.')).toContain('is not in the body')
  })
  // Mutation: same.
  it('holds for any script: Cyrillic, accented Latin and CJK compounds', () => {
    expect(refused('безопасно.', 'Это небезопасно.')).toContain('is not in the body')
    expect(refused('été', 'Un étéré.')).toContain('is not in the body')
    expect(refused('безопасно.', 'Это безопасно.')).toBeNull()
  })
  // Mutation: delete the `JOINED_BEFORE` / `JOINED_AFTER` tests in `containsWords`.
  it('an apostrophe or hyphen between two letters belongs to the word', () => {
    expect(refused('t be here.', "We don't be here.")).toContain('is not in the body')
    expect(refused('well', 'A well-known fact.')).toContain('is not in the body')
    expect(refused('A well-known fact.', 'A well-known fact.')).toBeNull()
  })
  // Mutation: in `normalizeQuote`, drop the quote, dash or whitespace folding.
  it('keeps the quote, dash and whitespace folding, and still matches a whole sentence inside a longer one', () => {
    expect(refused('He said "it left" - twice.', 'He said \u201Cit left\u201D \u2014   twice.')).toBeNull()
    expect(refused('it left', 'He said it left, twice.')).toBeNull()
    expect(refused('it left, twice', 'He said it left, twice.')).toBeNull()
  })
})

describe('delta cells are read whole (#68)', () => {
  // Mutation: in `parseDeltaCell`, restore the `/(%|x|ms|s)$/` suffix scan plus the first-digit-run `cellNumber`.
  it('a currency sign is the unit; `$10` and `\u20ac12` do not share one', () => {
    expect(parseDeltaCell('$10')).toEqual({ raw: '$', unit: '$', value: 10 })
    expect(parseDeltaCell('\u20ac12')).toEqual({ raw: '\u20ac', unit: '\u20ac', value: 12 })
    const mixed = table([
      ['Item', 'Before', 'After'],
      ['a', '$10', '\u20ac12'],
      ['b', '$10', '\u20ac12'],
    ])
    expect(postBlockProblem({ children: [p(t('Lead.')), block('dataTable', 'delta', [mixed])], type: 'root' })).toBe(
      'Delta rule: "before" and "after" must be in one unit; row "a" has $ and \u20ac.',
    )
    const half = table([
      ['Item', 'Before', 'After'],
      ['a', '$10', '12'],
      ['b', '$10', '12'],
    ])
    expect(postBlockProblem({ children: [p(t('Lead.')), block('dataTable', 'delta', [half])], type: 'root' })).toContain(
      'has $ and no unit',
    )
  })
  // Mutation: same.
  it('grouping spaces are consumed or the cell is refused: `1 200 ms` is 1.2 s, `12 34` is not a number', () => {
    expect(parseDeltaCell('1 200 ms')).toEqual({ raw: 'ms', unit: 's', value: 1.2 })
    expect(parseDeltaCell('1\u00a0200\u00a0ms')?.value).toBe(1.2)
    expect(parseDeltaCell('1,200ms')?.value).toBe(1.2)
    expect(parseDeltaCell('12 34')).toBeNull()
    expect(parseDeltaCell('1,5')).toBeNull()
    expect(parseDeltaCell('$5%')).toBeNull()
  })
  it('900ms and 1.2s still normalise, and k and M scale', () => {
    expect(parseDeltaCell('900ms')).toEqual({ raw: 'ms', unit: 's', value: 0.9 })
    expect(parseDeltaCell('1.2s')).toEqual({ raw: 's', unit: 's', value: 1.2 })
    expect(parseDeltaCell('$1.5M')).toEqual({ raw: '$', unit: '$', value: 1_500_000 })
  })
})

describe('data tails walk every inline descendant (#68)', () => {
  // Mutation: in `dataTailProblem`, look only at the paragraph's direct text children for the format check.
  it('refuses bold anywhere, including inside a link', () => {
    expect(tailProblem(p(t('Note: see '), link('https://e.test', t('the bench', 1))))).toBe(PLAIN)
    expect(tailProblem(p(t('Note: a '), t('bold', 1), t(' word')))).toBe(PLAIN)
  })
  // Mutation: same. The decision: SYNTAX.md says "plain text, links and inline code", so italic is out too.
  it('refuses italic and underline, at any depth; plain text, links and inline code pass', () => {
    expect(tailProblem(p(t('Note: '), t('slanted', 2)))).toBe(PLAIN)
    expect(tailProblem(p(t('Note: see '), link('https://e.test', t('it', 2))))).toBe(PLAIN)
    expect(tailProblem(p(t('Note: '), t('underlined', 8)))).toBe(PLAIN)
    expect(tailProblem(p(t('Note: see '), link('https://e.test', t('the bench')), t(' and '), t('n=5', 16)))).toBeNull()
  })
  it('the read side agrees with the write side', () => {
    const f = (...tail: PNode[]) => dataBlock('table', ...tail).fields as Parameters<typeof blockUnsafe>[0]
    expect(blockUnsafe(f(p(t('Note: see '), link('https://e.test', t('the bench', 1)))))).not.toBeNull()
    expect(blockUnsafe(f(p(t('Note: plain'))))).toBeNull()
  })
})

describe('one Note/Source prefix matcher for the importer, the validator and the renderer (#68)', () => {
  // Mutation: give one of `spaceDirectives`, `dataTailProblem` or `dataLines` its own regex that differs on any row below.
  const names = [...DATA_TABLE_NAMES]
  const rows = [
    'Note: x',
    'Source: x',
    'Note:  two spaces',
    'Note:\ttab',
    'Note:x',
    'note: x',
    'Notes: x',
    'Note : x',
    'Source:',
    ' Note: x',
  ]
  it.each(rows)('all three recognise %j alike', (line) => {
    const matched = dataLineWord(line) !== null
    // importer: a line directly under the table gets its own paragraph only when it is a data line
    const spaced = spaceDirectives(`:::table\n| A |\n| --- |\n| 1 |\n${line}\n:::`, names).includes(`| 1 |\n\n${line}`)
    // validator: a paragraph with that text is a valid tail only when it is a data line
    const validTail = dataTailProblem([p(t(line))]) === null
    // renderer: it is picked as the Note or Source line only when it is a data line
    const { note, source } = dataLines({ children: [{ type: 'table' }, p(t(line))], type: 'root' })
    const rendered = note !== null || source !== null
    expect([spaced, validTail, rendered]).toEqual([matched, matched, matched])
  })
})

describe('a pull is counted once in the reading time (#68)', () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ')
  const doc = (...extra: PNode[]): PNode => ({ children: [p(t(words(220))), h2('S'), p(t(`${words(8)}.`)), ...extra], type: 'root' })
  // Mutation: in `deepText`, drop the `variant === 'pull'` early return.
  it('a pull that repeats a sentence of the body adds no minutes', () => {
    const plain = postOutline(doc(), 'site.test').minutes
    const quoted = postOutline(doc(pull(`${words(8)}.`), p(t('After.'))), 'site.test').minutes
    expect(plain).toBe(1)
    expect(quoted).toBe(1)
  })
})

describe('one decider of "numeric": parseNumericCell (#68 review)', () => {
  const root = (variant: string, rows: string[][]): PNode => ({
    children: [p(t('Lead.')), block('dataTable', variant, [table(rows)])],
    type: 'root',
  })
  // Mutation: in `numericColumns`, decide with `NUMERIC_CELL.test(...)` again (it accepts a currency sign with a unit).
  it('a currency sign with a unit (`$5%`) is not numeric: a delta is refused, not plotted as 0', () => {
    const rows = [
      ['Item', 'Before', 'After'],
      ['a', '$5%', '$6%'],
      ['b', '$5%', '$6%'],
    ]
    expect(postBlockProblem(root('delta', rows))).toBe(
      'Delta rule: :::delta needs numeric "before" and "after" values in columns 2 and 3 of every row.',
    )
  })
  it('and a bars column of them is refused as having no numeric column', () => {
    const rows = [
      ['Item', 'Size'],
      ['a', '$5%'],
      ['b', '$6%'],
    ]
    expect(postBlockProblem(root('bars', rows))).toMatch(/^Bars rule/)
    expect(
      postBlockProblem(
        root('bars', [
          ['Item', 'Size'],
          ['a', '$5'],
          ['b', '$6'],
        ]),
      ),
    ).toBeNull()
  })
})

describe('pull boundaries are judged on the source characters (review of #1)', () => {
  // Mutation: in `containsWords`, judge the cuts on the folded text (the pre-review matcher), or drop `JOINED_BEFORE`/`JOINED_AFTER`.
  it.each<[string, string, string, boolean]>([
    // [name, haystack, needle, found]
    ['a cut word before the end', 'This is unsafe.', 'safe.', false],
    ['a cut inside a curly-apostrophe word', 'We don\u2019t.', 'We don\u2019', false],
    ['a cut inside an ASCII-apostrophe word', "We don't.", "We don'", false],
    ['a match that starts after an apostrophe', "We don't be here.", 't be here.', false],
    ['a match that starts on an apostrophe', "We don't be here.", "'t be here.", false],
    ['the whole word with its apostrophe', 'We don\u2019t.', 'We don\u2019t.', true],
    ['after an em dash', 'A warning\u2014Production is safe.', 'Production is safe.', true],
    ['after an en dash', 'A warning\u2013Production is safe.', 'Production is safe.', true],
    ['before an em dash', 'Production is safe\u2014said no one.', 'Production is safe', true],
    ['a compound hyphen joins words (start)', 'A well-known fact.', 'known fact.', false],
    ['a compound hyphen joins words (end)', 'A well-known fact.', 'A well', false],
    ['the whole compound', 'A well-known fact.', 'A well-known fact.', true],
    ['a non-breaking hyphen joins words', 'A well\u2011known fact.', 'A well', false],
    ['Cyrillic cut', 'Это небезопасно.', 'безопасно.', false],
    ['Cyrillic whole', 'Это безопасно.', 'безопасно.', true],
    ['folded curly quotes and dashes still match', 'He said \u201Cit left\u201D \u2014   twice.', 'He said "it left" - twice.', true],
    ['a sentence inside a longer one', 'He said it left, twice.', 'it left, twice', true],
    ['an empty needle', 'anything', '', false],
  ])('%s', (_name, haystack, needle, found) => {
    expect(containsWords(haystack, needle)).toBe(found)
  })

  it('reaches the write rule: a pull after an em dash is accepted, a cut apostrophe word refused', () => {
    const doc = (source: string, quote: string): PNode => ({
      children: [p(t('Lead.')), h2('S'), p(t(source)), pull(quote), p(t('After.'))],
      type: 'root',
    })
    expect(postBlockProblem(doc('A warning\u2014Production is safe.', 'Production is safe.'))).toBeNull()
    expect(postBlockProblem(doc('We don\u2019t.', 'We don\u2019'))).toContain('is not in the body')
  })
})

describe('a pull adds no text to a section or an FAQ answer (deepText, review of #1)', () => {
  const para = (s: string) => p(t(s))
  // Mutation: in `deepText`, drop the `variant === 'pull'` early return.
  it('a figure that appears only in a pull is not prose evidence for a stat', () => {
    const sections = postOutline(
      { children: [h2('Results'), para('Nothing numeric here.'), pull('The saving was 9,999 tokens.')], type: 'root' },
      'site.test',
    ).sections
    expect(sections[0]?.text).not.toContain('9,999')
    expect(statSource('9,999', sections)).toBeNull()
  })
  it('a pull inside an FAQ answer is not part of the answer text (the FAQPage JSON-LD)', () => {
    const faq = postOutline(
      { children: [para('Lead.'), h2('FAQ'), p(t('Why?', 1)), para('Because of the cache.'), pull('Because of the cache.')], type: 'root' },
      'site.test',
    ).faq
    expect(faq).toEqual([]) // one question: no FAQ
    const two = postOutline(
      {
        children: [
          para('Lead.'),
          h2('FAQ'),
          p(t('Why?', 1)),
          para('Because of the cache.'),
          pull('Because of the cache.'),
          p(t('How?', 1)),
          para('Like so.'),
        ],
        type: 'root',
      },
      'site.test',
    ).faq
    expect(two[0]?.answer).toBe('Because of the cache.')
  })
})
