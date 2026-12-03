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

/**
 * Fields the installed node classes fill in when a stored tree lacks them, VERIFIED against the source (each entry names the
 * class line) or by the corpus/tests. A key present only after the headless serialisation is a difference unless it is listed
 * here with exactly that value. Nothing is added without evidence.
 */
export const VERIFIED_DEFAULTS: readonly { key: string; on: string; source: string; value: Json }[] = []

const isVerifiedDefault = (parentType: unknown, key: string, value: Json): boolean =>
  VERIFIED_DEFAULTS.some((d) => d.key === key && d.on === parentType && JSON.stringify(d.value) === JSON.stringify(value))

/**
 * The first path where the raw stored tree and its headless serialisation differ in any scalar or key (both canonical). The
 * serialisation rewrites derived fields (a list item's `value`, a list's `tag`, `textFormat`...): an authored change to one of
 * them would be erased on the next save, so a raw-vs-serialised difference is a difference, unless it is a verified default.
 */
const rawDiff = (raw: Json, norm: Json, path: string, parentType?: unknown): string | null => {
  if (Array.isArray(raw) || Array.isArray(norm)) {
    if (!Array.isArray(raw) || !Array.isArray(norm)) return path
    for (let i = 0; i < Math.max(raw.length, norm.length); i++) {
      if (i >= raw.length || i >= norm.length) return `${path}[${i}]`
      const d = rawDiff(raw[i] as Json, norm[i] as Json, `${path}[${i}]`)
      if (d) return d
    }
    return null
  }
  if (isObj(raw) || isObj(norm)) {
    if (!isObj(raw) || !isObj(norm)) return path
    for (const k of [...new Set([...Object.keys(raw), ...Object.keys(norm)])].sort()) {
      if (!(k in raw)) {
        if (isVerifiedDefault(raw.type ?? parentType, k, norm[k] as Json)) continue
        return `${path}.${k}`
      }
      if (!(k in norm)) return `${path}.${k}`
      const d = rawDiff(raw[k] as Json, norm[k] as Json, `${path}.${k}`, raw.type)
      if (d) return d
    }
    return null
  }
  return raw === norm ? null : path
}

type FoldCtx = { inBlockFields: boolean; parent: Obj }
type Fold = {
  why: string
  /** True: leave this key out of the canonical object. */
  skip?: (key: string, value: Json | undefined, ctx: FoldCtx) => boolean
  /** The canonical value of a key, or undefined to leave it alone. */
  map?: (key: string, value: Json, ctx: FoldCtx) => Json | undefined
  /** True: these two neighbouring array items are one item (the first is extended). */
  merge?: (a: Obj, b: Obj) => boolean
}

/**
 * THE complete list of equivalences, and the rules `canon` EXECUTES: `EQUIVALENCES` is derived from this array and `canon`
 * iterates it, so a rule that is not listed here does not exist. Nothing else is folded, trimmed or defaulted: every other
 * difference (direction, indent, style, widths, whitespace, an unknown field) makes the trees differ. Each has a test in
 * `test/semantic.spec.ts`.
 */
const FOLDS: readonly Fold[] = [
  {
    why: 'null, undefined and an absent key are the same (JSON cannot tell who serialised an unset field)',
    skip: (_k, value) => value === undefined || value === null,
  },
  {
    why: 'a populated upload or relationship `value` is its id (the reference; a read at depth populates it)',
    map: (k, value, { parent }) =>
      k === 'value' && isObj(value) && 'id' in value && (parent.type === 'upload' || parent.type === 'relationship')
        ? (value.id as Json)
        : undefined,
  },
  {
    why: 'adjacent text runs identical in every field but `text` are one run (the importer merges them)',
    merge: (a, b) => {
      if (a.type !== 'text' || b.type !== 'text') return false
      const { text: _a, ...restA } = a
      const { text: _b, ...restB } = b
      return JSON.stringify(sorted(restA)) === JSON.stringify(sorted(restB))
    },
  },
  {
    why: '`id` and `version` are ignored (see IGNORED_KEYS)',
    skip: (k) => IGNORED_KEYS.includes(k),
  },
  {
    why: "on a block node's `fields`, `blockName: ''` is an absent `blockName`: Payload's empty default for the admin-only block label holds no information (a non-empty one stays a difference; '' anywhere else is a value)",
    skip: (k, value, { inBlockFields }) => k === 'blockName' && inBlockFields && value === '',
  },
]

export const EQUIVALENCES: readonly string[] = FOLDS.map((f) => f.why)

const canon = (v: Json, inBlockFields = false): Json => {
  if (Array.isArray(v)) {
    const out: Json[] = []
    for (const item of v) {
      const c = canon(item)
      const last = out.at(-1)
      if (isObj(c) && isObj(last) && FOLDS.some((f) => f.merge?.(last, c))) {
        last.text = `${last.text}${c.text}`
        continue
      }
      out.push(c)
    }
    return out
  }
  if (!isObj(v)) return v
  const out: Obj = {}
  for (const k of Object.keys(v).sort()) {
    const x = v[k] as Json | undefined
    const ctx: FoldCtx = { inBlockFields, parent: v }
    if (FOLDS.some((f) => f.skip?.(k, x, ctx))) continue
    let mapped: Json | undefined
    for (const f of FOLDS) mapped ??= f.map?.(k, x as Json, ctx)
    out[k] = mapped ?? canon(x as Json, v.type === 'block' && k === 'fields')
  }
  return out
}

const sorted = (o: Obj): Obj => Object.fromEntries(Object.entries(o).sort(([x], [y]) => (x < y ? -1 : 1))) as Obj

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
  const dropped = rawDiff(canon(stored as Json), canon(norm), '$')
  if (dropped) return dropped
  // The re-import goes through the same parse as the stored tree, so both carry the node classes' derived fields (textFormat...).
  const other = normaliseStored(editorConfig, reimported)
  if (!other) return '$'
  return firstDiff(canon(norm), canon(other), '$')
}

/** One table node serialised by the site editor's headless editor (the shape the importer stores); for `unpadLegacyTables`. */
export const normaliseTable = (editorConfig: SanitizedServerEditorConfig, table: unknown): Obj => {
  const root = normaliseStored(editorConfig, { children: [table], direction: null, format: '', indent: 0, type: 'root', version: 1 })
  const out = root?.children
  if (!Array.isArray(out) || !isObj(out[0])) throw new Error('normaliseTable: the editor could not parse the table')
  return out[0]
}
