import { DIRECTIVE_NAMES } from '../registry.js'
import {
  ASIDE_MAX_CHARS,
  asideFits,
  canCarryAside,
  DELTA_MAX_ROWS,
  DELTA_MIN_ROWS,
  dataTailProblem,
  deltaColumns,
  deltaUnitProblem,
  nodeText,
  numericColumns,
  type PNode,
  pointsAtQuote,
  pullProblem,
  STAT_VALUE_MAX,
  STATS_MAX,
  STATS_MIN,
  STEP_NAME_MAX,
  STEPS_MAX,
  STEPS_MIN,
  statItems,
  stepItems,
} from './postRules.js'
import { isLegacyPaddedTable } from './tablePadding.js'

/**
 * Structural rules for the post template's blocks and tables, shared by the two directions of the
 * markdown companion: `isMarkdownSafe` (read: a body that breaks one cannot round-trip, so its
 * `markdown` is null) and `assertPostBlocks` (write: the converted tree is checked and a violation
 * is a 400 that names the rule). Each message is the rule as an agent should read it.
 */

/** Every directive name, from the registry: the stray-directive message lists them all. */
const QUOTED_NAMES = DIRECTIVE_NAMES.map((n) => `\`:::${n}\``)
const NAME_LIST = `${QUOTED_NAMES.slice(0, -1).join(', ')} or ${QUOTED_NAMES.at(-1)}`

const lineStartsDirective = (text: string) => text.split('\n').some((l) => l.startsWith(':::'))

/** A paragraph's text with line breaks as newlines: the lines export will write. */
const paragraphLines = (p: PNode): string => (p.children ?? []).map((c) => (c.type === 'linebreak' ? '\n' : nodeText(c))).join('')

/** A paragraph with a line that opens with `:::` would re-import as a directive (or a stray one). */
export const directiveLikeParagraph = (node: PNode): string | null =>
  node.type === 'paragraph' && lineStartsDirective(paragraphLines(node)) ? paragraphLines(node) : null

type Cell = PNode & { colSpan?: number; rowSpan?: number }

const RAGGED =
  'Table rule: a table needs a header row and at least one body row, every row with the same number of cells (a row with a different count splits the table in two; a cell cannot contain a "|", not even inside inline code).'

/** What breaks a table in markdown, or null. First problem wins. */
export const tableProblem = (table: PNode): string | null => {
  const rows = (table.children ?? []).map((r) => (r.children ?? []) as Cell[])
  if (rows.length < 2) return RAGGED
  const legacy = isLegacyPaddedTable(table)
  const width = rows[0]!.length
  if (rows.some((r) => r.length !== width)) return RAGGED
  for (const [r, row] of rows.entries()) {
    for (const cell of row) {
      if ((cell.colSpan ?? 1) > 1 || (cell.rowSpan ?? 1) > 1) return 'Table rule: merged cells (colSpan/rowSpan) have no markdown form.'
      if (r === 0 && cell.headerState !== 1) return RAGGED
      if (r > 0 && cell.headerState !== 0) return 'Table rule: only the first row is a header; header columns have no markdown form.'
      const kids = cell.children ?? []
      if (kids.length !== 1 || kids[0]!.type !== 'paragraph') return 'Table rule: a cell holds one paragraph of text.'
      const para = kids[0]!
      if ((para.children ?? []).some((c) => c.type === 'linebreak')) return 'Table rule: a cell cannot contain a line break.'
      const urls = (para.children ?? []).filter((c) => c.type === 'link').map((c) => String(c.fields?.url ?? ''))
      if ([nodeText(para), ...urls].some((t) => t.includes('|') || t.includes('\n'))) {
        return 'Table rule: a cell cannot contain "|" (not even inside inline code or a link address) or a newline.'
      }
      const runs = para.children ?? []
      const [head, tail] = [runs[0], runs.at(-1)]
      if (
        !legacy &&
        ((head?.type === 'text' && /^[ \t]/.test(head.text ?? '')) || (tail?.type === 'text' && /[ \t]$/.test(tail.text ?? '')))
      ) {
        return 'Table rule: a cell cannot start or end with a space (GFM drops it: it would not survive markdown).'
      }
      if (!nodeText(para).trim()) {
        return r === 0
          ? 'Table rule: header cells need a name (a screen reader announces them); give the corner cell a word such as "Cost".'
          : 'Table rule: cells cannot be empty; write "none" or "n/a".'
      }
    }
  }
  return null
}

/** The nested editors cannot hold a block, a heading or another directive. */
const nestedProblem = (root: PNode): string | null => {
  for (const child of root.children ?? []) {
    if (child.type === 'block') return 'Directive rule: directives do not nest.'
    const lines = directiveLikeParagraph(child)
    if (lines !== null) {
      return `Directive rule: directives do not nest, and each \`:::name\` needs its own closing \`:::\` line; found "${lines.split('\n').find((l) => l.startsWith(':::'))}" inside a directive.`
    }
  }
  return null
}

type BlockFields = {
  blockType?: string
  content?: { root?: PNode }
  title?: unknown
  variant?: string
}

/** Read-side: what makes this block's markdown not round-trip. Null when it will. */
export const blockUnsafe = (fields: BlockFields | undefined): string | null => {
  if (!fields) return 'no fields'
  const { title } = fields
  if (title != null) {
    if (typeof title !== 'string') return 'title is not text'
    if (title.includes('\n') || title.startsWith(':::') || title !== title.trim()) return 'title is not a clean single line'
  }
  const root = fields.content?.root
  if (!root) return 'no content'
  const nested = nestedProblem(root)
  if (nested) return nested
  if (fields.blockType === 'dataTable') {
    const [only, ...rest] = root.children ?? []
    if (only?.type !== 'table') return 'a data table holds one table first'
    // After the table: at most a Note line and a Source line (`dataTailProblem`): the same rule the write side applies.
    if (dataTailProblem(rest)) return 'a data table holds one table, then at most a Note and a Source line'
  }
  return null
}

/** Write-side: the converted tree of a whole body. Returns the first rule broken, or null. */
export const postBlockProblem = (root: PNode): string | null => {
  const visitTables = (n: PNode): string | null => {
    if (n.type === 'table') return tableProblem(n)
    for (const c of n.children ?? []) {
      const p = visitTables(c)
      if (p) return p
    }
    return null
  }
  const nodes = root.children ?? []
  for (const [index, node] of nodes.entries()) {
    const stray = directiveLikeParagraph(node)
    if (stray !== null) {
      return `Directive rule: "${stray.split('\n').find((l) => l.startsWith(':::'))}" did not become a block. Open with ${NAME_LIST} and close with a bare \`:::\` line; directives do not nest and cannot hold a code fence.`
    }
    if (node.type === 'table') {
      const p = tableProblem(node)
      if (p) return p
    }
    if (node.type !== 'block') continue
    const f = node.fields as BlockFields | undefined
    if (f?.blockType !== 'callout' && f?.blockType !== 'stats' && f?.blockType !== 'dataTable') continue
    const inner = f.content?.root
    if (!inner) return `Directive rule: :::${f.variant ?? f.blockType} has no body.`
    const nested = nestedProblem(inner)
    if (nested) return nested
    if (f.blockType === 'callout' && f.variant === 'aside') {
      const { chars, shape } = asideFits(inner)
      if (!shape) return 'Aside rule: a :::aside holds one or two paragraphs, no list.'
      if (chars > ASIDE_MAX_CHARS)
        return `Aside rule: an aside is at most ${ASIDE_MAX_CHARS} characters of text so it fits the margin; this one is ${chars}.`
      if (!canCarryAside(nodes[index - 1])) {
        return 'Aside rule: an aside follows the paragraph or list it annotates; it cannot open a section or follow a heading or another block.'
      }
      if (pointsAtQuote(nodes, index - 1)) {
        return 'Aside rule: an aside cannot follow a quotation or its attribution; it annotates a paragraph or list of the article.'
      }
    }
    if (f.blockType === 'callout' && f.variant === 'pull') {
      const problem = pullProblem(nodes, index)
      if (problem) return problem
    }
    if (f.blockType === 'callout' && f.variant === 'steps') {
      const [list, ...rest] = inner.children ?? []
      const items = stepItems(list)
      if (!items || rest.length) return 'Steps rule: a :::steps block holds one numbered list and nothing else.'
      if (items.length < STEPS_MIN || items.length > STEPS_MAX)
        return `Steps rule: ${STEPS_MIN} to ${STEPS_MAX} steps; got ${items.length}.`
      if (items.some((i) => i.name === null)) return 'Steps rule: every step opens with a **bold name** followed by its text.'
      const long = items.find((i) => i.name!.length > STEP_NAME_MAX)
      if (long) return `Steps rule: a step name is at most ${STEP_NAME_MAX} characters; "${long.name}" is ${long.name!.length}.`
    }
    if (f.blockType === 'stats') {
      const [list, ...rest] = inner.children ?? []
      const items = statItems(list)
      if (!items || rest.length) return 'Stats rule: a :::stats block holds one `-` list of `**value** label` items and nothing else.'
      if (items.length < STATS_MIN || items.length > STATS_MAX)
        return `Stats rule: a stat strip holds ${STATS_MIN} to ${STATS_MAX} items; got ${items.length}.`
      const long = items.find((i) => i.value.length > STAT_VALUE_MAX)
      if (long) return `Stats rule: a stat value is at most ${STAT_VALUE_MAX} characters; "${long.value}" is ${long.value.length}.`
      if (items.some((i) => !i.label.some((c) => nodeText(c).trim()))) return 'Stats rule: every stat needs a label after its **value**.'
    }
    if (f.blockType === 'dataTable') {
      const [table, ...rest] = inner.children ?? []
      if (table?.type !== 'table') return `Table rule: :::${f.variant} opens with one table.`
      const p = visitTables(table)
      if (p) return p
      const tail = dataTailProblem(rest)
      if (tail) return tail
      if (f.variant === 'delta') {
        const { numeric, rows } = deltaColumns(table)
        if (!numeric) return 'Delta rule: :::delta needs numeric "before" and "after" values in columns 2 and 3 of every row.'
        if (rows < DELTA_MIN_ROWS || rows > DELTA_MAX_ROWS) return `Delta rule: ${DELTA_MIN_ROWS} to ${DELTA_MAX_ROWS} rows; got ${rows}.`
        const units = deltaUnitProblem(table)
        if (units) return units
      }
      if (f.variant === 'bars' && !numericColumns(table).slice(1).some(Boolean)) {
        return 'Bars rule: :::bars needs a column (after the first) that is numeric in every row, like 26,469 or 66%.'
      }
    }
  }
  return null
}
