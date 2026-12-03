/**
 * The post template's render rules: pure functions over serialized Lexical nodes, so they are
 * unit-testable without React (`tests/unit/postRules.spec.ts`) and the markdown companion can reuse
 * the ones that double as write-time checks. `PostBody` walks `content.root.children` once and uses
 * these to group siblings before handing nodes to JSX. Reference implementation: the Python
 * renderer the design was proven with; every rule below is exact on purpose, because `ledger` and
 * `faq` change how plain markdown looks and must not fire by accident.
 */

import { dataLineWord } from './dataLine.js'

export type PNode = {
  children?: PNode[]
  fields?: Record<string, unknown>
  format?: number | string
  headerState?: number
  listType?: string
  tag?: string
  text?: string
  type?: string
  url?: string
}

const BOLD = 1

/** All text under a node, joined without separators; line breaks become a space. */
export const nodeText = (node: PNode | undefined): string => {
  if (!node) return ''
  if (typeof node.text === 'string') return node.text
  if (node.type === 'linebreak') return ' '
  return (node.children ?? []).map(nodeText).join('')
}

/** Text including what blocks keep in `fields`: code, and the nested editors' content (a pull quote's repeated sentence excluded). */
export const deepText = (node: PNode | undefined): string => {
  if (!node) return ''
  if (node.type === 'block') {
    const f = node.fields ?? {}
    // A `:::pull` repeats a sentence of the body (the write rule), so its words are already counted: reading time,
    // a section's text and an FAQ answer see the sentence once.
    if (f.blockType === 'callout' && f.variant === 'pull') return ''
    const inner = (f.content as { root?: PNode } | undefined)?.root
    return [typeof f.title === 'string' ? f.title : '', typeof f.code === 'string' ? f.code : '', deepText(inner)]
      .filter(Boolean)
      .join('\n')
  }
  if (typeof node.text === 'string') return node.text
  if (node.type === 'linebreak') return ' '
  const sep = node.type === 'root' || node.type === 'tablerow' || node.type === 'list' ? '\n' : node.type === 'tablecell' ? ' ' : ''
  return (node.children ?? []).map(deepText).join(sep)
}

/** Ids the page shell already uses; a heading slug must never take one. */
export const RESERVED_IDS = ['main', 'post', 'sources-h', 'toc-h'] as const

/** `base`, or `base-2`, `base-3` … until it is not in `used`; records the result. */
export const uniqueId = (base: string, used: Set<string>): string => {
  let id = base
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`
  used.add(id)
  return id
}

export const slugify = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section'

/** Unique heading ids in reading order: the second `Foo` is `foo-2`. One list feeds the contents. */
export const sectionIds = (headings: string[]): string[] => {
  const used = new Set<string>(RESERVED_IDS)
  return headings.map((h) => uniqueId(slugify(h), used))
}

export const isH2 = (n: PNode | undefined): boolean => n?.type === 'heading' && n.tag === 'h2'

// ---------------------------------------------------------------- ledger

const isBoldText = (n: PNode | undefined): boolean =>
  n?.type === 'text' && typeof n.format === 'number' && (n.format & BOLD) !== 0 && !!n.text?.trim()

/** The bold lead-in of a list item, or null when the item does not open with one followed by more. */
export const ledgerKey = (item: PNode): string | null => {
  const [first, ...rest] = item.children ?? []
  if (!isBoldText(first)) return null
  if (!rest.some((c) => c.type === 'link' || nodeText(c).trim() !== '')) return null
  return (first!.text ?? '').trim().replace(/[.:]$/, '')
}

/** An unordered list of at least two items where EVERY item opens with a bold lead-in. */
export const isLedger = (list: PNode): boolean => {
  if (list.type !== 'list' || list.listType !== 'bullet') return false
  const items = list.children ?? []
  return items.length >= 2 && items.every((i) => ledgerKey(i) !== null)
}

// ---------------------------------------------------------------- faq

export const isFaqHeading = (n: PNode): boolean => isH2(n) && /^(faq|frequently asked questions)$/i.test(nodeText(n).trim())

/** A paragraph that is one bold text node: a question inside an FAQ section. */
export const faqQuestion = (n: PNode): string | null => {
  if (n.type !== 'paragraph') return null
  const kids = n.children ?? []
  return kids.length === 1 && isBoldText(kids[0]) ? kids[0]!.text!.trim() : null
}

export type FaqItem = { answer: PNode[]; question: string }
export type FaqGroup = { end: number; items: FaqItem[]; preface: PNode[] }

/**
 * The FAQ that starts right after the FAQ heading at `headingIndex`: until the next h2, a question
 * paragraph opens an item and everything up to the next question is its answer. `end` is the index
 * of the first node that is not part of the FAQ; `preface` is what sits before the first question.
 */
export const readFaq = (nodes: PNode[], headingIndex: number): FaqGroup => {
  const items: FaqItem[] = []
  const preface: PNode[] = []
  let i = headingIndex + 1
  for (; i < nodes.length && !isH2(nodes[i]); i++) {
    const node = nodes[i]!
    const q = faqQuestion(node)
    if (q !== null) items.push({ answer: [], question: q })
    else (items.at(-1)?.answer ?? preface).push(node)
  }
  return { end: i, items, preface }
}

// ---------------------------------------------------------------- pull quote

const ATTRIBUTION = /^(—|--)\s+/

/**
 * A `quote` consumes the next paragraph as its caption when that starts with `— ` or `-- `. Returns
 * the paragraph's inline nodes with the prefix stripped, so links in an attribution survive.
 */
export const pullQuoteCaption = (next: PNode | undefined): PNode[] | null => {
  if (next?.type !== 'paragraph') return null
  const [first, ...rest] = next.children ?? []
  if (first?.type !== 'text' || !ATTRIBUTION.test(first.text ?? '')) return null
  return [{ ...first, text: (first.text ?? '').replace(ATTRIBUTION, '') }, ...rest]
}

// ---------------------------------------------------------------- tables

/**
 * The ONE grammar of a numeric table cell, read whole: an optional `~ ≈ < >`, an optional currency sign, an integer
 * (plain, or in groups of three separated by `,` or a space), an optional decimal part and an optional unit or scale
 * (`% x ms s k K M`). Whatever it does not match is not a number: `1,5` (a decimal comma would read as 15), `1.234.567`,
 * `12 34`, `3,510 to 4,616`. `NUMERIC_CELL`, `cellNumber` and `parseDeltaCell` all read it through `parseNumericCell`.
 */
export const NUMERIC_CELL =
  /^(?<approx>[~≈<>])?\s*(?<cur>[$€£])?(?<int>\d{1,3}(?:[, \u00a0\u2009\u202f]\d{3})+|\d+)(?<frac>\.\d+)?\s*(?<unit>%|x|k|K|M|ms|s)?$/

export const tableRows = (table: PNode): PNode[][] => (table.children ?? []).map((r) => r.children ?? [])

/** A column where every body cell is numeric: right-aligned mono, and the bars column. */
export const numericColumns = (table: PNode): boolean[] => {
  const [head, ...body] = tableRows(table)
  // `parseNumericCell` decides, not the bare grammar: a cell it refuses (`$5%`) is not a number to the plots either.
  return (head ?? []).map((_, c) => body.length > 0 && body.every((r) => parseNumericCell(nodeText(r[c])) !== null))
}

export const isTotalRow = (row: PNode[]): boolean => /^total\b/i.test(nodeText(row[0]).trim())

const SCALE: Record<string, number> = { k: 1e3, K: 1e3, M: 1e6 }
const GROUP_SEPARATORS = /[, \u00a0\u2009\u202f]/g

export type NumericCell = {
  /** The currency sign (`$`), the unit (`%`, `x`, `ms`, `s`) or '' for a bare number. As typed. */
  raw: string
  /** The number, with a `k`/`K`/`M` scale applied and grouping removed. `ms` is NOT normalised here. */
  value: number
}

/**
 * Reads a whole numeric cell once: the value, and the currency sign or unit it carries. A currency sign is a unit
 * (`$10` and `\u20ac12` are different units); a currency sign together with `%`, `x`, `ms` or `s` is not a number
 * (`$5%` has no reading), so it is refused here rather than half-read. Null when the cell is not numeric.
 */
export const parseNumericCell = (text: string): NumericCell | null => {
  const g = NUMERIC_CELL.exec(text.trim())?.groups
  if (!g) return null
  const suffix = g.unit ?? ''
  const unit = suffix === 'k' || suffix === 'K' || suffix === 'M' ? '' : suffix
  const cur = g.cur ?? ''
  if (cur && unit) return null
  const value = Number(`${g.int!.replace(GROUP_SEPARATORS, '')}${g.frac ?? ''}`) * (SCALE[suffix] ?? 1)
  return { raw: cur || unit, value }
}

/** Value of a bars cell: the whole cell read once (`1k` and `2M` scale; ms, s, x and % are units, not magnitudes). 0 when not numeric. */
export const cellNumber = (text: string): number => parseNumericCell(text)?.value ?? 0

/** A table with five or more columns leaves the text column. */
export const isWideTable = (table: PNode): boolean => (tableRows(table)[0]?.length ?? 0) >= 5

// ---------------------------------------------------------------- stats

export const STAT_FIGURE = /[$€£]?\d[\d,.]*%?/g

/** The numerals a stat value asserts: `177 vs 285` -> [177, 285], `about 4,450` -> [4,450]. */
export const statFigures = (value: string): string[] => (value.match(STAT_FIGURE) ?? []).map((f) => f.replace(/[.,]+$/, ''))

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whole-number match: `177` is not found inside `1,177`, `177.5` or `177,000`. */
export const holdsFigure = (text: string, figure: string): boolean =>
  new RegExp(`(?<![\\d,.])${escapeRe(figure)}(?!\\d|[.,]\\d)`).test(text)

/** `data` is what the section's data blocks hold (plain tables, `:::table|bars|compare|delta`): its evidence. */
export type Section = { data: string; id: string; text: string; title: string }

/**
 * Where a stat points: the first section whose DATA blocks hold every figure of its value, else
 * the first whose text does, else null. A stat points at its evidence: `+34%` links to the table
 * that proves it, not to the paragraph where "up to 34%" first appears in prose.
 */
export const statSource = (value: string, sections: Section[]): Section | null => {
  const figures = statFigures(value)
  if (!figures.length) return null
  const holds = (text: string) => figures.every((f) => holdsFigure(text, f))
  return sections.find((s) => holds(s.data)) ?? sections.find((s) => holds(s.text)) ?? null
}

/** A node that is a table, or a block whose body is one: what counts as a section's data. */
const isDataNode = (n: PNode): boolean => n.type === 'table' || (n.type === 'block' && n.fields?.blockType === 'dataTable')

/**
 * What a data node offers as EVIDENCE: the text of its table's body cells and nothing else. A
 * caption, a header, a note or a source line is prose around the data (`deepText` puts it in the
 * section's text, where the prose fallback finds it), so a caption saying "Target: +34%" can never
 * make a stat link to a table that does not hold the figure.
 */
const evidenceText = (n: PNode): string => {
  const table =
    n.type === 'table' ? n : ((n.fields?.content as { root?: PNode } | undefined)?.root?.children ?? []).find((c) => c.type === 'table')
  return table
    ? tableRows(table)
        .slice(1)
        .map((r) => r.map(nodeText).join(' '))
        .join('\n')
    : ''
}

const seal = (c: { data: string[]; parts: string[]; section: Section }) => {
  c.section.text = c.parts.join('\n')
  c.section.data = c.data.join('\n')
}

/** Splits at h2s; text before the first h2 belongs to no section. */
export const bodySections = (nodes: PNode[]): Section[] => {
  const heads = nodes.filter(isH2)
  const ids = sectionIds(heads.map(nodeText))
  const out: Section[] = []
  let current: { data: string[]; parts: string[]; section: Section } | null = null
  let h = 0
  for (const node of nodes) {
    if (isH2(node)) {
      if (current) seal(current)
      const title = nodeText(node).trim()
      const section = { data: '', id: ids[h++]!, text: '', title }
      out.push(section)
      current = { data: [], parts: [title], section }
    } else if (!(node.type === 'block' && node.fields?.blockType === 'stats')) {
      // A stat strip's own words are not evidence for the figure it states.
      current?.parts.push(deepText(node))
      if (current && isDataNode(node)) current.data.push(evidenceText(node))
    }
  }
  if (current) seal(current)
  return out
}

/** The items of a stats block: `**value** label`, or null when an item does not have that shape. */
export const statItems = (list: PNode | undefined): { label: PNode[]; value: string }[] | null => {
  if (list?.type !== 'list') return null
  const out: { label: PNode[]; value: string }[] = []
  for (const item of list.children ?? []) {
    const [first, ...rest] = item.children ?? []
    if (!isBoldText(first)) return null
    out.push({ label: rest, value: first!.text!.trim() })
  }
  return out
}

export const STAT_VALUE_MAX = 14
/** A strip holds 1 to 4 items; one stat is a band of its main cell alone. */
export const STATS_MIN = 1
export const STATS_MAX = 4

// ---------------------------------------------------------------- aside, steps, delta

/** `:::aside` text budget: it sits in a margin about 270px wide. */
export const ASIDE_MAX_CHARS = 320
export const STEPS_MIN = 2
export const STEPS_MAX = 5
export const STEP_NAME_MAX = 24
export const DELTA_MIN_ROWS = 2
export const DELTA_MAX_ROWS = 12

export const isCallout = (n: PNode | undefined, variant: string): boolean =>
  n?.type === 'block' && n.fields?.blockType === 'callout' && n.fields.variant === variant

/** The node a margin aside can annotate: a paragraph or a list, never a heading or another block. */
export const canCarryAside = (n: PNode | undefined): boolean => n?.type === 'paragraph' || n?.type === 'list'

/**
 * True when the node at `index` is a quotation or the attribution paragraph a quotation consumed
 * (`pullQuoteCaption`): an aside cannot annotate either, and the page would not render it as
 * glossing the paragraph it seems to follow.
 */
export const pointsAtQuote = (nodes: PNode[], index: number): boolean => {
  const node = nodes[index]
  if (node?.type === 'quote') return true
  return node?.type === 'paragraph' && nodes[index - 1]?.type === 'quote' && pullQuoteCaption(node) !== null
}

/**
 * The shape of an aside's body: `shape` is true for one or two paragraphs and nothing else (no
 * list, heading, quote or table); `chars` is the length of their text, the margin's budget.
 */
export const asideFits = (root: PNode | undefined): { chars: number; shape: boolean } => {
  const kids = root?.children ?? []
  return {
    chars: kids.reduce((n, k) => n + nodeText(k).trim().length, 0),
    shape: kids.length >= 1 && kids.length <= 2 && kids.every((k) => k.type === 'paragraph'),
  }
}

export type StepItem = { name: string | null; rest: PNode[] }

/**
 * The items of a steps block's list: `1. **Name.** text`. `name` is the bold lead-in without its
 * trailing `.` or `:` (the ledger's rule) and null when the item does not open with one followed by
 * text; `rest` is what follows the name, its first text trimmed. Null when the node is not an
 * ordered list, or an item holds a nested list.
 */
export const stepItems = (list: PNode | undefined): StepItem[] | null => {
  if (list?.type !== 'list' || list.listType !== 'number') return null
  const out: StepItem[] = []
  for (const item of list.children ?? []) {
    if ((item.children ?? []).some((c) => c.type === 'list')) return null
    const rest = (item.children ?? [])
      .slice(1)
      .map((c, j) => (j === 0 && c.type === 'text' ? { ...c, text: (c.text ?? '').trimStart() } : c))
    out.push({ name: ledgerKey(item), rest })
  }
  return out
}

const DELTA_CELL = /^[+\u2212-]\d+(\.\d+)?%$/

/**
 * A `:::delta` table's columns. Column 2 is "before" and column 3 "after", both numeric in every
 * row (`numeric`); `deltaCol` is the first later column whose every body cell reads like `+31%`
 * as typed, or null. The delta is never computed: the table's own text is printed.
 */
export const deltaColumns = (table: PNode): { deltaCol: number | null; numeric: boolean; rows: number } => {
  const [head = [], ...body] = tableRows(table)
  const numbers = numericColumns(table)
  const deltaCol = head.findIndex((_, c) => c > 2 && body.length > 0 && body.every((r) => DELTA_CELL.test(nodeText(r[c]).trim())))
  return { deltaCol: deltaCol < 0 ? null : deltaCol, numeric: head.length >= 3 && !!numbers[1] && !!numbers[2], rows: body.length }
}

export type DeltaDomain = { max: number; min: number; ticks: number[] }

/**
 * The axis of a before/after dot plot: the data's minimum and maximum padded by 8% each side, then
 * rounded out to a nice step (1, 2 or 5 times a power of ten) picked to give 3 to 7 ticks (the smallest step that fits, so 45 to 75 by 5 rather than 40 to 80 by 10). A dot
 * plot encodes position, not length, so the axis needs no zero baseline.
 */
export const deltaDomain = (values: number[]): DeltaDomain => {
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const pad = (hi - lo) * 0.08 || Math.max(Math.abs(hi) * 0.08, 1)
  const [from, to] = [lo - pad, hi + pad]
  const exp0 = Math.floor(Math.log10((to - from) / 6))
  let best: DeltaDomain | null = null
  for (let exp = exp0; exp <= exp0 + 2 && !best; exp++) {
    for (const mult of [1, 2, 5]) {
      const step = mult * 10 ** exp
      const min = Math.floor(from / step) * step
      const max = Math.ceil(to / step) * step
      const intervals = Math.round((max - min) / step)
      if (intervals <= 6 && intervals >= 2) {
        const decimals = Math.max(0, -exp)
        best = {
          max: Number(max.toFixed(decimals)),
          min: Number(min.toFixed(decimals)),
          ticks: Array.from({ length: intervals + 1 }, (_, i) => Number((min + i * step).toFixed(decimals))),
        }
        break
      }
    }
  }
  return best ?? { max: hi + pad, min: lo - pad, ticks: [lo - pad, hi + pad] }
}

/** A value's position on the axis, in percent with two decimals. */
export const deltaPercent = (value: number, d: DeltaDomain): number => Number((((value - d.min) / (d.max - d.min)) * 100).toFixed(2))

// ---------------------------------------------------------------- sources, reading time

export type SourceLink = { host: string; text: string; url: string }

/** Every external link in reading order, first occurrence wins; same-site links drop out. */
export const collectSources = (root: PNode, siteHost: string): SourceLink[] => {
  const seen = new Set<string>()
  const out: SourceLink[] = []
  const strip = (h: string) => h.replace(/^www\./, '')
  const walk = (n: PNode) => {
    if (n.type === 'link' && typeof n.fields?.url === 'string' && n.fields.linkType !== 'internal') {
      const url = n.fields.url
      try {
        const u = new URL(url)
        if ((u.protocol === 'https:' || u.protocol === 'http:') && strip(u.host) !== strip(siteHost) && !seen.has(url)) {
          seen.add(url)
          out.push({ host: strip(u.host), text: nodeText(n).trim() || url, url })
        }
      } catch {
        // relative or malformed: not an external source
      }
    }
    if (n.type === 'block') walk(((n.fields?.content as { root?: PNode } | undefined)?.root ?? {}) as PNode)
    for (const c of n.children ?? []) walk(c)
  }
  walk(root)
  return out
}

/** Sources render only from this many links. */
export const SOURCES_MIN = 3

/** The contents column renders only from this many sections: one or two entries are not a map. */
export const TOC_MIN = 3

export const countWords = (root: PNode): number => (deepText(root).match(/\S+/g) ?? []).length

export const readingMinutes = (words: number): number => Math.max(1, Math.ceil(words / 230))

// ---------------------------------------------------------------- outline

export type PostOutline = {
  /** The leading stats block, hoisted into the hero; null when the body does not open with one. */
  hoisted: PNode | null
  minutes: number
  /** Nodes the body renders (the hoisted stats removed). */
  nodes: PNode[]
  sections: Section[]
  sources: SourceLink[]
  toc: { id: string; title: string }[]
  /** FAQ items, for JSON-LD: only when the rule produced at least two. */
  faq: { answer: string; question: string }[]
}

/** Everything the page shell needs that is derived from the body, in one pass. */
export const postOutline = (root: PNode | undefined, siteHost: string): PostOutline => {
  const all = root?.children ?? []
  const first = all[0]
  const hoisted = first?.type === 'block' && first.fields?.blockType === 'stats' ? first : null
  const nodes = hoisted ? all.slice(1) : all
  const sections = bodySections(nodes)
  const faq = faqItems(nodes)
  return {
    faq: faq.length >= 2 ? faq : [],
    hoisted,
    minutes: readingMinutes(root ? countWords(root) : 0),
    nodes,
    sections,
    sources: root ? collectSources(root, siteHost) : [],
    toc: sections.map((s) => ({ id: s.id, title: s.title })),
  }
}

/** The FAQ items under the first FAQ heading, as plain text. */
export const faqItems = (nodes: PNode[]): { answer: string; question: string }[] => {
  const at = nodes.findIndex(isFaqHeading)
  if (at < 0) return []
  return readFaq(nodes, at).items.map((i) => ({
    answer: i.answer
      .map((n) => deepText(n))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim(),
    question: i.question,
  }))
}

// ---------------------------------------------------------------- magazine devices

/**
 * Characters a lead needs for three full lines at the widest measure it ever has (1100 to 1239px,
 * where the body column is wider than the 34em cap: about 73 characters a line at the lead's size).
 * A shorter lead would set the cap three lines deep over two, which hangs the letter below the text.
 */
export const DROP_CAP_MIN_CHARS = 160

/**
 * The lead gets a drop cap only when its first character is a letter and it is long enough to set
 * three lines: a lead that opens with a digit, a quote mark, inline code or a link has none
 * (`2.4 million...` would read as a stray "2"), and a short one has none (`DROP_CAP_MIN_CHARS`).
 * Looks at the first inline child only, so a link or a code span never qualifies.
 */
export const hasDropCap = (lead: PNode): boolean => {
  const first = lead.children?.[0]
  return (
    first?.type === 'text' &&
    !(Number(first.format ?? 0) & 16) &&
    /^\p{L}/u.test(first.text ?? '') &&
    nodeText(lead).trim().length >= DROP_CAP_MIN_CHARS
  )
}

/**
 * Where the end mark goes: the body's last block before the FAQ (or the last block). A paragraph
 * carries the mark itself (`'paragraph'`, with its index); any other block gets the mark alone on a
 * line after it (`'alone'`). The FAQ is end matter, never the story, so the mark never follows it.
 * Callers pass the top-level nodes; `null` for an empty body.
 */
export const endMarkAt = (nodes: PNode[]): { at: number; on: 'alone' | 'paragraph' } | null => {
  const faq = nodes.findIndex(isFaqHeading)
  let last = (faq < 0 ? nodes.length : faq) - 1
  // A margin aside glosses the paragraph before it: the story ends on that paragraph, not on the gloss.
  if (isCallout(nodes[last], 'aside') && nodes[last - 1]?.type === 'paragraph') last -= 1
  const node = nodes[last]
  if (!node) return null
  // A pull-quote attribution is part of the quote, not the story's last paragraph.
  if (node.type === 'paragraph' && nodeText(node).trim() && !(last > 0 && nodes[last - 1]!.type === 'quote' && pullQuoteCaption(node))) {
    return { at: last, on: 'paragraph' }
  }
  return { at: last, on: 'alone' }
}

/**
 * The note and source lines under a data table: the paragraphs after the block's table that open
 * `Note: ` or `Source: `, each at most once, as inline nodes with the words printed as typed.
 * The write side (docs/content-blocks.md) decides what may be stored; this only reads it.
 */
export const dataLines = (root: PNode | undefined): { note: PNode | null; source: PNode | null } => {
  const kids = root?.children ?? []
  const after = kids.slice(kids.findIndex((n) => n.type === 'table') + 1)
  const pick = (word: 'Note' | 'Source') => after.find((n) => n.type === 'paragraph' && dataLineWord(nodeText(n)) === word) ?? null
  return { note: pick('Note'), source: pick('Source') }
}

// ---------------------------------------------------------------- delta units

export type DeltaCell = {
  /** The unit as typed (`ms`, `s`, `%`, `x`, a currency sign, or '' for a bare number). */
  raw: string
  /** The unit after normalisation: `ms` becomes `s`. A currency sign stays itself, so `$10` and `\u20ac12` never share a unit. */
  unit: string
  /** The value in the normalised unit (900ms is 0.9, `1 200 ms` is 1.2). */
  value: number
}

/**
 * The one reader of a `:::delta` before or after cell, used by the write rule and by the plot, so the table and the
 * plot can never disagree about a unit: the whole cell is read once (`parseNumericCell`), so a currency sign is the
 * cell's unit and grouping spaces are part of the number (`1 200 ms` is 1.2 s). `ms` is normalised to `s` (`1.2s`
 * against `900ms` is 1.2 against 0.9, not 1.2 against 900). Null when the cell is not numeric.
 */
export const parseDeltaCell = (text: string): DeltaCell | null => {
  const cell = parseNumericCell(text)
  if (!cell) return null
  return cell.raw === 'ms' ? { raw: cell.raw, unit: 's', value: cell.value / 1000 } : { raw: cell.raw, unit: cell.raw, value: cell.value }
}

const unitName = (raw: string) => raw || 'no unit'

/**
 * `Delta rule` message when the before and after cells of the table do not share one unit after
 * normalisation (inside a row, or against the first row), else null. Assumes the columns are
 * numeric (`deltaColumns.numeric`).
 */
export const deltaUnitProblem = (table: PNode): string | null => {
  const body = tableRows(table).slice(1)
  let first: { raw: string; row: string; unit: string } | null = null
  for (const r of body) {
    const row = nodeText(r[0]).trim()
    const [before, after] = [parseDeltaCell(nodeText(r[1])), parseDeltaCell(nodeText(r[2]))]
    if (!before || !after) continue
    if (before.unit !== after.unit)
      return `Delta rule: "before" and "after" must be in one unit; row "${row}" has ${unitName(before.raw)} and ${unitName(after.raw)}.`
    if (!first) first = { raw: before.raw, row, unit: before.unit }
    else if (before.unit !== first.unit)
      return `Delta rule: every row must be in one unit; row "${row}" has ${unitName(before.raw)} and row "${first.row}" has ${unitName(first.raw)}.`
  }
  return null
}

// ---------------------------------------------------------------- note and source lines

export const DATA_LINE_MAX = 240

const INLINE_CODE = 16

/** Every inline descendant of `kids` in reading order, a link's own children included. */
const walkInline = (kids: PNode[], visit: (n: PNode) => string | null): string | null => {
  for (const n of kids) {
    const problem = visit(n) ?? (n.type === 'link' || n.type === 'autolink' ? walkInline(n.children ?? [], visit) : null)
    if (problem) return problem
  }
  return null
}

const LINE_BREAK = 'Data rule: a note or source line is one line; it cannot contain a line break.'
const PLAIN_ONLY = 'Data rule: a note or source line is plain text, links and inline code: no bold or italic.'

/**
 * The rule for what may follow a data block's table: nothing, a `Note: ` line, a `Source: ` line, or a Note then a
 * Source, each one paragraph of one line of at most 240 characters. A line is plain text, links and inline code and
 * nothing else: no bold and no italic (SYNTAX.md says "plain text, links and inline code"), at ANY depth, so bold
 * inside a link is refused like bold beside one. Returns the 400 message that names the rule, or null.
 */
export const dataTailProblem = (rest: PNode[]): string | null => {
  const words = rest.map((n) => (n.type === 'paragraph' ? dataLineWord(nodeText(n)) : undefined))
  const order = words.join(',')
  if (!['', 'Note', 'Source', 'Note,Source'].includes(order) || words.some((w) => !w)) {
    return 'Data rule: after the table a data block holds only a "Note: " line and then a "Source: " line, one each.'
  }
  for (const n of rest) {
    const kids = n.children ?? []
    if (walkInline(kids, (c) => (c.type === 'linebreak' ? LINE_BREAK : null))) return LINE_BREAK
    const chars = nodeText(n).length
    if (chars > DATA_LINE_MAX)
      return `Data rule: a note or source line is one line of at most ${DATA_LINE_MAX} characters; this one is ${chars}.`
    const plain = walkInline(kids, (c) => {
      if (c.type === 'text') return Number(c.format ?? 0) & ~INLINE_CODE ? PLAIN_ONLY : null
      return c.type === 'link' || c.type === 'autolink' ? null : PLAIN_ONLY
    })
    if (plain) return plain
  }
  return null
}

// ---------------------------------------------------------------- pull quote

export const PULL_MAX_CHARS = 200

/** Quotes and dashes folded, whitespace collapsed: the form a pull quote is compared to its source in. */
export const normalizeQuote = (text: string): string =>
  text
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()

const W = '[\\p{L}\\p{M}\\p{N}_]'
/** Apostrophes and the hyphen that join the two halves of one word (`don’t`, `well-known`); an em or en dash does not. */
const JOINER = "['\u2019\u02bc\u2018\u2010\u2011-]"
const WORD_BEFORE = new RegExp(`${W}$`, 'u')
const WORD_AFTER = new RegExp(`^${W}`, 'u')
const JOINED_BEFORE = new RegExp(`${W}${JOINER}$`, 'u')
const JOINED_AFTER = new RegExp(`^${JOINER}${W}`, 'u')

/** Whether the position `at` of the ORIGINAL text falls inside one word: between two word characters, or across a joiner between them. */
const cutsWord = (text: string, at: number): boolean => {
  const before = text.slice(0, at)
  const after = text.slice(at)
  return (
    (WORD_BEFORE.test(before) && (WORD_AFTER.test(after) || JOINED_AFTER.test(after))) ||
    (JOINED_BEFORE.test(before) && WORD_AFTER.test(after))
  )
}

const foldChar = (ch: string): string =>
  /[\u2018\u2019\u02bc]/.test(ch) ? "'" : /[\u201c\u201d]/.test(ch) ? '"' : /[\u2010-\u2015\u2212]/.test(ch) ? '-' : ch

/** `normalizeQuote` with, for every character of the result, where it starts and ends in the original. */
const fold = (text: string): { from: number[]; s: string; to: number[] } => {
  let s = ''
  const from: number[] = []
  const to: number[] = []
  let i = 0
  let space = false
  for (const ch of text) {
    const end = i + ch.length
    if (/\s/.test(ch)) {
      if (s && !space) {
        s += ' '
        from.push(i)
        to.push(end)
      } else if (space) to[to.length - 1] = end
      space = true
    } else {
      space = false
      const f = foldChar(ch)
      s += f
      for (let k = 0; k < f.length; k++) {
        from.push(i)
        to.push(end)
      }
    }
    i = end
  }
  if (space) {
    s = s.slice(0, -1)
    from.pop()
    to.pop()
  }
  return { from, s, to }
}

/**
 * Whether `needle` occurs in `haystack` as whole words, both ORIGINAL texts: quotes, dashes and whitespace are folded
 * to compare, but each cut of a match is judged against the source characters, so `We don\u2019` is not in `We don\u2019t.`
 * (the apostrophe is inside `don\u2019t`), `safe.` is not in `This is unsafe.`, `Production is safe.` IS in
 * `A warning\u2014Production is safe.` (an em dash separates words) and a hyphen between letters joins them.
 */
export const containsWords = (haystack: string, needle: string): boolean => {
  const h = fold(haystack)
  const n = fold(needle).s
  if (!n) return false
  for (let m = h.s.indexOf(n); m !== -1; m = h.s.indexOf(n, m + 1)) {
    const start = h.from[m] as number
    const end = h.to[m + n.length - 1] as number
    if (!cutsWord(haystack, start) && !cutsWord(haystack, end)) return true
  }
  return false
}

/** Every paragraph, list item and callout paragraph or item of the body outside any `:::pull`, as one ORIGINAL text each (`containsWords` folds and judges boundaries itself). */
export const quotableTexts = (nodes: PNode[]): string[] => {
  const out: string[] = []
  const take = (n: PNode) => {
    if (n.type === 'paragraph') out.push(nodeText(n))
    else if (n.type === 'list') for (const li of n.children ?? []) out.push(nodeText(li))
  }
  for (const n of nodes) {
    if (n.type === 'block' && n.fields?.blockType === 'callout' && n.fields.variant !== 'pull') {
      for (const c of (n.fields.content as { root?: PNode } | undefined)?.root?.children ?? []) take(c)
    } else take(n)
  }
  return out
}

/**
 * The write rules of `:::pull`, for the pull block at `nodes[index]`: no label, one paragraph of
 * plain text (italic only), at most 200 characters, between paragraphs (not first, not right
 * after an h2), and its text word for word in the body's own words. That last rule makes
 * "nothing is invented" structural: a pull quote cannot say anything the article does not.
 */
export const pullProblem = (nodes: PNode[], index: number): string | null => {
  const f = nodes[index]!.fields as { content?: { root?: PNode }; title?: unknown }
  if (typeof f.title === 'string' && f.title.trim()) return 'Pull rule: a :::pull has no label; its text is the quote.'
  const kids = f.content?.root?.children ?? []
  const para = kids[0]
  const plain = (para?.children ?? []).every((c) => c.type === 'text' && !(Number(c.format ?? 0) & ~2))
  if (kids.length !== 1 || para?.type !== 'paragraph' || !plain) {
    return 'Pull rule: a :::pull holds one paragraph of plain text (italic allowed; no bold, link, code or line break).'
  }
  const text = normalizeQuote(nodeText(para))
  if (!text) return 'Pull rule: a :::pull needs its quote.'
  if (text.length > PULL_MAX_CHARS) return `Pull rule: a pull quote is at most ${PULL_MAX_CHARS} characters; this one is ${text.length}.`
  if (index === 0 || isH2(nodes[index - 1])) return 'Pull rule: a pull quote sits between paragraphs, not at the top of a section.'
  const others = nodes.filter((_, i) => i !== index)
  // Whole words, not a substring: a pull of `safe.` must not match `This is unsafe.` and reverse the article's meaning.
  if (!quotableTexts(others).some((t) => containsWords(t, nodeText(para)))) {
    return `Pull rule: a :::pull repeats a sentence of this article word for word; "${text}" is not in the body.`
  }
  return null
}
