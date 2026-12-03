/**
 * The content of a Lexical tree with the noise removed, for comparing a stored body with the same body after a trip
 * through markdown: node ids, versions, direction, indent and style are generated or cosmetic; adjacent text runs of the
 * same format are one run (the importer merges them); an empty title is no title. What is left is what a reader sees
 * and what the page renders from: text, its marks, structure, block fields, link targets, upload references.
 */
type Raw = {
  children?: Raw[]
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
  if (kids.length) out.children = kids
  return out
}

export const semanticTree = (root: unknown): Sem | null => node(root as Raw)

/** Whether two Lexical roots hold the same content (ids and cosmetic attributes ignored). */
export const sameContent = (a: unknown, b: unknown): boolean => JSON.stringify(semanticTree(a)) === JSON.stringify(semanticTree(b))
