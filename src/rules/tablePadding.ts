/**
 * MIGRATION HELPER, never called at runtime. An earlier markdown importer stored every GFM cell with one padding space
 * beside each pipe (`| A |` -> " A "; `| **A** |` -> " ", bold "A", " "). Such a document reads `markdown: null` (a stored
 * cell with edge whitespace is not lossless), so a site migrates it once, by explicit document id: read `content`, pass the
 * root through `unpadLegacyTables`, write it back. A table is touched only when EVERY cell has exactly one space at both
 * edges (the importer's signature); anything else is returned unchanged for a human to look at.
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

/** The tree with every uniformly padded table unpadded (see above). Returns a copy. */
export const unpadLegacyTables = <T>(root: T): T => {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk)
    if (!v || typeof v !== 'object') return v
    const o = v as Node
    if (o.type === 'table' && isLegacyPaddedTable(o)) return unpadTable(o)
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, walk(x)]))
  }
  return walk(root) as T
}
