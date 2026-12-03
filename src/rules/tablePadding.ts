/**
 * The legacy padded table. The markdown importer this package inherited stored every GFM cell with the one space of
 * padding beside each pipe (`| A |` -> " A "; `| **A** |` -> " ", bold "A", " "), and the sites render it trimmed. Those
 * documents exist in databases, so they must stay editable. The importer here consumes the padding (`consumeCellPadding`),
 * so a table is recognised as legacy only when EVERY cell has exactly one space at both edges: uniform padding is the
 * importer's signature; a table authored in the admin does not look like that, and a mixed table (some cells padded, some
 * not) is not legacy, so an authored edge space still fails closed. Known ambiguity: an admin table in which every single
 * cell deliberately has exactly one edge space on both sides reads as legacy.
 */
type Run = { text?: unknown; type?: string }
type Node = { children?: Node[]; text?: unknown; type?: string }

const runsOf = (cell: Node): Run[] => (cell.children?.[0]?.children as Run[] | undefined) ?? []

const padded = (cell: Node): boolean => {
  const runs = runsOf(cell)
  const first = runs[0]
  const last = runs.at(-1)
  return (
    first?.type === 'text' &&
    typeof first.text === 'string' &&
    /^ (?! )/.test(first.text) &&
    last?.type === 'text' &&
    typeof last.text === 'string' &&
    /(?<! ) $/.test(last.text) &&
    // a lone " " run is both edges of nothing: it needs a neighbour
    !(runs.length === 1 && first.text === ' ')
  )
}

const cellsOf = (table: Node): Node[] => (table.children ?? []).flatMap((r) => r.children ?? [])

export const isLegacyPaddedTable = (table: Node): boolean => {
  const cells = cellsOf(table)
  return cells.length > 0 && cells.every(padded)
}

/** The table with the one padding space removed from each cell edge (a run left empty is dropped). Mutates a copy. */
export const unpadTable = <T extends Node>(table: T): T => {
  const copy = JSON.parse(JSON.stringify(table)) as T
  for (const cell of cellsOf(copy)) {
    const para = cell.children?.[0]
    if (!para?.children) continue
    const runs = para.children as Run[]
    const first = runs[0] as Run
    const last = runs.at(-1) as Run
    first.text = String(first.text).slice(1)
    last.text = String(last.text).slice(0, -1)
    para.children = runs.filter((r) => !(r.type === 'text' && r.text === '')) as Node[]
  }
  return copy
}
