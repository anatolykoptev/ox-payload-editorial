import { getEnabledNodes, type SanitizedServerEditorConfig } from '@payloadcms/richtext-lexical'
import { createHeadlessEditor } from '@payloadcms/richtext-lexical/lexical/headless'

/**
 * Whether a stored body and the same body after a trip through markdown hold the same content. It FAILS CLOSED: whole
 * nodes are compared by value (keys sorted, arrays in order), so a field nobody anticipated makes the trees differ.
 * Only these are not compared, each because it is regenerated, never authored:
 */
export const IGNORED_KEYS: readonly string[] = [
  // Random ids minted on every import (block and upload nodes, block fields); two imports of the same text never agree.
  'id',
  // The serialisation version of a node class: rewritten by `toJSON` of the installed class, no author can set it.
  'version',
]

type Json = null | boolean | number | string | Json[] | { [k: string]: Json }
type Obj = { [k: string]: Json }

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * The stored tree as the importer would have produced it: parsed into the SAME headless editor the markdown importer
 * (`convertMarkdownToLexical`: `createHeadlessEditor({ nodes: getEnabledNodes })`, then `getEditorState().toJSON()`) uses,
 * so both sides are serialised by the real node classes and a default that is absent in one and present in the other
 * needs no list. Null when the editor cannot parse the tree (an unknown node type).
 */
export const normaliseStored = (editorConfig: SanitizedServerEditorConfig, root: unknown): Obj | null => {
  try {
    const editor = createHeadlessEditor({ nodes: getEnabledNodes({ editorConfig }) })
    editor.setEditorState(editor.parseEditorState(JSON.stringify({ root })), { tag: 'history-merge' })
    const out = (editor.getEditorState().toJSON() as unknown as { root: Obj }).root
    return nested(editorConfig, out)
  } catch {
    return null
  }
}

/**
 * A block keeps the body of its own rich-text field (`fields.content.root`) as plain JSON that the outer editor does not
 * parse. Those nested editors register a subset of the outer nodes, so the same headless editor serialises them too:
 * both sides then carry the node classes' own shape, nested or not. Unparseable nested content makes the whole tree null.
 */
const nested = (editorConfig: SanitizedServerEditorConfig, node: Json): Obj | null => {
  const walk = (v: Json): Json => {
    if (Array.isArray(v)) return v.map(walk)
    if (!isObj(v)) return v
    const out: Obj = {}
    for (const [k, x] of Object.entries(v)) {
      if (k === 'fields' && isObj(x) && isObj(x.content) && isObj(x.content.root)) {
        const inner = normaliseStored(editorConfig, x.content.root)
        if (!inner) throw new Error('unparseable nested content')
        out[k] = { ...(walk(x) as Obj), content: { ...x.content, root: inner } }
      } else out[k] = walk(x)
    }
    return out
  }
  return walk(node) as Obj
}

/** The first key of `raw` (outside `IGNORED_KEYS`) that `norm` does not have: what a node class would silently drop. */
const droppedKey = (raw: Json, norm: Json, path: string): string | null => {
  if (Array.isArray(raw)) {
    if (!Array.isArray(norm)) return path
    for (let i = 0; i < raw.length; i++) {
      const d = droppedKey(raw[i] as Json, norm[i] as Json, `${path}[${i}]`)
      if (d) return d
    }
    return null
  }
  if (isObj(raw)) {
    if (!isObj(norm)) return path
    for (const k of Object.keys(raw).sort()) {
      if (IGNORED_KEYS.includes(k)) continue
      if (!(k in norm)) return `${path}.${k}`
      const d = droppedKey(raw[k] as Json, norm[k] as Json, `${path}.${k}`)
      if (d) return d
    }
  }
  return null
}

/**
 * Normalisation that provably keeps content, applied to both sides: adjacent text runs identical but for their text
 * are one run (the importer merges them); an unset or null value is the same as an absent key; an upload's populated document is its id (the reference); a default left-to-right `direction` is the same as none (a node renders a
 * `dir` attribute only when `direction` is non-null, and `updateFromJSON` copies it as stored, so it is NOT recomputed
 * on load: only the default is folded, `rtl` stays a difference); at most ONE U+0020 is removed from each edge of a
 * table cell (the transformer's padding); no other trimming.
 */
const canon = (v: Json, inFields = false): Json => {
  if (Array.isArray(v)) {
    const out: Json[] = []
    for (const item of v) {
      const c = canon(item)
      const last = out.at(-1)
      if (isObj(c) && c.type === 'text' && isObj(last) && last.type === 'text') {
        const { text: a, ...restA } = last
        const { text: b, ...restB } = c
        if (JSON.stringify(sorted(restA)) === JSON.stringify(sorted(restB))) {
          last.text = `${a}${b}`
          continue
        }
      }
      out.push(c)
    }
    return out
  }
  if (!isObj(v)) return v
  const out: Obj = {}
  for (const k of Object.keys(v).sort()) {
    if (IGNORED_KEYS.includes(k)) continue
    const x = v[k] as Json | undefined
    // An unset field is `undefined`, `null` or absent depending on who serialised it (an in-memory node, the database, Payload's
    // read); JSON cannot tell them apart, so none of them is a value. In the data of a block, link or upload (`fields`) the
    // empty string is Payload's default for an empty text field and is the same as unset; elsewhere '' is a real value.
    if (x === undefined || x === null || (inFields && x === '')) continue
    if (k === 'direction' && x === 'ltr') continue
    out[k] =
      k === 'value' && isObj(x) && 'id' in x && (v.type === 'upload' || v.type === 'relationship')
        ? (x.id as Json)
        : canon(x, k === 'fields')
  }
  if (v.type === 'tablecell') trimCellEdges(out)
  return out
}

const sorted = (o: Obj): Obj => Object.fromEntries(Object.entries(o).sort(([x], [y]) => (x < y ? -1 : 1))) as Obj

const trimCellEdges = (cell: Obj) => {
  for (const para of (cell.children as Json[] | undefined) ?? []) {
    const runs = isObj(para) ? ((para.children as Json[] | undefined) ?? []) : []
    const first = runs[0]
    const last = runs.at(-1)
    if (isObj(first) && first.type === 'text' && typeof first.text === 'string' && first.text.startsWith(' '))
      first.text = first.text.slice(1)
    if (isObj(last) && last.type === 'text' && typeof last.text === 'string' && last.text.endsWith(' ')) last.text = last.text.slice(0, -1)
  }
}

/** The path of the first difference between two canonical trees, or null. Path only: never a value. */
const firstDiff = (a: Json, b: Json, path: string): string | null => {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return path
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (i >= a.length || i >= b.length) return `${path}[${i}]`
      const d = firstDiff(a[i] as Json, b[i] as Json, `${path}[${i}]`)
      if (d) return d
    }
    return null
  }
  if (isObj(a) || isObj(b)) {
    if (!isObj(a) || !isObj(b)) return path
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      if (!(k in a) || !(k in b)) return `${path}.${k}`
      const d = firstDiff(a[k] as Json, b[k] as Json, `${path}.${k}`)
      if (d) return d
    }
    return null
  }
  return a === b ? null : path
}

const nestedOrNull = (editorConfig: SanitizedServerEditorConfig, root: unknown): Obj | null => {
  try {
    return nested(editorConfig, root as Json)
  } catch {
    return null
  }
}

/**
 * The path of the first difference between the stored root and the re-imported root, or null when they hold the same
 * content. `$` is the root; an unparseable stored tree is `$` too.
 */
export const firstDifference = (editorConfig: SanitizedServerEditorConfig, stored: unknown, reimported: unknown): string | null => {
  const norm = normaliseStored(editorConfig, stored)
  if (!norm) return '$'
  // A key the node classes drop on parse is data the round trip would delete: stop before comparing what is left.
  // Both sides go through `canon` first so a merge Lexical performs itself (adjacent text) cannot misalign the arrays.
  const dropped = droppedKey(canon(stored as Json), canon(norm), '$')
  if (dropped) return dropped
  const other = nestedOrNull(editorConfig, reimported)
  if (!other) return '$'
  return firstDiff(canon(norm), canon(other), '$')
}
