/**
 * The content of a Lexical tree with the noise removed, for comparing a stored body with the same body after a trip
 * through markdown: node ids, versions, direction, indent and style are generated or cosmetic; adjacent text runs of the
 * same format are one run (the importer merges them); an empty title is no title. What is left is what a reader sees
 * and what the page renders from: text, its marks, structure, block fields, link targets, upload references.
 */
type Raw = {
  backgroundColor?: unknown
  children?: Raw[]
  colSpan?: number
  colWidths?: unknown
  frozenColumnCount?: unknown
  frozenRowCount?: unknown
  height?: unknown
  rowSpan?: number
  rowStriping?: unknown
  verticalAlign?: unknown
  fields?: Record<string, unknown>
  format?: number | string
  headerState?: number
  listType?: string
  relationTo?: string
  tag?: string
  text?: string
  type?: string
  value?: unknown
}

type Sem = { [k: string]: unknown }

const blank = (v: unknown) => v === undefined || v === null || v === ''
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id?: unknown }).id : v)

const fieldsOf = (f: Record<string, unknown> | undefined): Sem => {
  const out: Sem = {}
  for (const [k, v] of Object.entries(f ?? {})) {
    if (k === 'id' || k === 'blockName') continue
    if (k === 'content' && v && typeof v === 'object') out[k] = node((v as { root?: Raw }).root)
    else if (k === 'doc' && v && typeof v === 'object') {
      const d = v as { relationTo?: string; value?: unknown }
      out[k] = { relationTo: d.relationTo, value: idOf(d.value) }
    } else if (!blank(v) && v !== false) out[k] = v
  }
  return out
}

const node = (n: Raw | undefined): Sem | null => {
  if (!n) return null
  const out: Sem = { type: n.type }
  if (n.type === 'text') {
    out.text = n.text
    out.format = Number(n.format ?? 0)
    return out
  }
  if (n.tag) out.tag = n.tag
  if (n.listType) out.listType = n.listType
  if (n.headerState !== undefined) out.headerState = n.headerState
  // Persisted table formatting: what the installed @lexical/table nodes put in exportJSON (table: colWidths and the frozen
  // counts and striping; row: height; cell: verticalAlign, backgroundColor, colSpan, rowSpan). A save that would drop any
  // of it is not lossless. Read from the node classes, not guessed (see test/semantic.spec.ts).
  if (n.type === 'table') {
    if (Array.isArray(n.colWidths) && n.colWidths.length) out.colWidths = n.colWidths
    for (const k of ['frozenColumnCount', 'frozenRowCount', 'rowStriping'] as const) if (n[k]) out[k] = n[k]
  } else if (n.type === 'tablerow') {
    if (!blank(n.height)) out.height = n.height
  } else if (n.type === 'tablecell') {
    if (!blank(n.backgroundColor)) out.backgroundColor = n.backgroundColor
    if (!blank(n.verticalAlign)) out.verticalAlign = n.verticalAlign
    if (n.colSpan && n.colSpan !== 1) out.colSpan = n.colSpan
    if (n.rowSpan && n.rowSpan !== 1) out.rowSpan = n.rowSpan
  }
  if (n.relationTo) out.relationTo = n.relationTo
  if (n.value !== undefined) out.value = idOf(n.value)
  if (n.fields) out.fields = fieldsOf(n.fields)
  if (typeof n.format === 'string' && n.format && n.format !== 'left' && n.format !== 'start') out.align = n.format
  const kids: Sem[] = []
  for (const c of n.children ?? []) {
    const s = node(c)
    if (!s) continue
    const last = kids.at(-1)
    if (s.type === 'text' && last?.type === 'text' && last.format === s.format) last.text = `${last.text}${s.text}`
    else kids.push(s)
  }
  // The importer keeps one space of padding around a cell's text (`| A |` imports as " A "), and the renderer trims it:
  // a hand-built cell "A" and its re-import " A " are the same content.
  if (n.type === 'tablecell') {
    for (const para of kids) {
      const runs = (para.children as Sem[] | undefined) ?? []
      const first = runs[0]
      const last = runs.at(-1)
      if (first?.type === 'text') first.text = String(first.text).trimStart()
      if (last?.type === 'text') last.text = String(last.text).trimEnd()
    }
  }
  if (kids.length) out.children = kids
  return out
}

export const semanticTree = (root: unknown): Sem | null => node(root as Raw)

/** JSON with object keys sorted at every depth: equality by key, never by the order a database returned them in (arrays keep theirs). */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, val) =>
    val && typeof val === 'object' && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
      : val,
  )

/** Whether two Lexical roots hold the same content (ids and cosmetic attributes ignored; key order irrelevant). */
export const sameContent = (a: unknown, b: unknown): boolean => canonical(semanticTree(a)) === canonical(semanticTree(b))
