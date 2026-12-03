import { editorConfigFactory, getEnabledNodes } from '@payloadcms/richtext-lexical'
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { firstDifference, IGNORED_KEYS, normaliseStored } from '../src/markdown/semantic.js'
import { bootPayload } from './helpers/payload.js'

type Json = null | boolean | number | string | Json[] | { [k: string]: Json }

let payload: Payload
let editorConfig: ReturnType<typeof editorConfigFactory.fromField>
beforeAll(async () => {
  payload = await bootPayload()
  const field = payload.collections.posts.config.flattenedFields.find((f) => f.name === 'content')
  // biome-ignore lint/suspicious/noExplicitAny: the flattened richText field
  editorConfig = editorConfigFactory.fromField({ field: field as any })
})
afterAll(async () => {
  await payload?.destroy()
})

const t = (text: string, format = 0) => ({ detail: 0, format, mode: 'normal', style: '', text, type: 'text', version: 1 })
const el = (type: string, children: unknown[], extra: Record<string, unknown> = {}) => ({
  children,
  direction: null,
  format: '',
  indent: 0,
  type,
  version: 1,
  ...extra,
})
const p = (...c: unknown[]) => el('paragraph', c, { textFormat: 0, textStyle: '' })
const cell = (s: string, extra: Record<string, unknown> = {}) =>
  el('tablecell', [p(t(s))], { backgroundColor: null, colSpan: 1, headerState: 0, rowSpan: 1, ...extra })
const rootOf = (...c: unknown[]) => el('root', c)

/** A stored body that uses every node type the editor registers that an author can place (see `UNCOVERED`). */
const fixture = () =>
  rootOf(
    el('heading', [t('A heading')], { tag: 'h2' }),
    p(
      t('Plain '),
      t('bold', 1),
      t(' '),
      t('italic', 2),
      t(' '),
      t('code', 16),
      t(' '),
      el('link', [t('link')], { fields: { linkType: 'custom', newTab: false, url: 'https://example.test' } }),
      { type: 'linebreak', version: 1 },
    ),
    el('quote', [t('A quotation')]),
    el('list', [el('listitem', [t('one')], { value: 1 }), el('listitem', [t('two')], { value: 2 })], {
      listType: 'bullet',
      start: 1,
      tag: 'ul',
    }),
    el('list', [el('listitem', [t('first')], { value: 1 }), el('listitem', [t('second')], { value: 2 })], {
      listType: 'number',
      start: 1,
      tag: 'ol',
    }),
    { type: 'horizontalrule', version: 1 },
    el(
      'table',
      [
        el(
          'tablerow',
          [cell('A', { headerState: 1, backgroundColor: '#ffcc00', verticalAlign: 'middle', width: 120 }), cell('B', { headerState: 1 })],
          { height: 40 },
        ),
        el('tablerow', [cell('x'), cell('1')]),
      ],
      { colWidths: [120, 300], frozenRowCount: 1, rowStriping: true },
    ),
    {
      fields: {
        blockName: '',
        blockType: 'callout',
        content: { root: rootOf(p(t('Inside a callout'))) },
        id: 'b1',
        title: 'Label',
        variant: 'note',
      },
      format: '',
      type: 'block',
      version: 2,
    },
    { fields: { blockName: '', blockType: 'code', code: 'echo hi', id: 'c1', language: 'bash' }, format: '', type: 'block', version: 2 },
    { fields: { alt: 'A chart', caption: 'Cap' }, format: '', id: 'u1', relationTo: 'media', type: 'upload', value: 1, version: 3 },
  )

/** Registered node types the fixture deliberately leaves out, each with its reason. */
const UNCOVERED: Record<string, string> = {
  autolink: 'only the browser editor creates it (typing a bare URL); a link node covers the link fields',
  extended: 'an internal base-class entry, not a document node',
  inlineBlock: 'the editorial editor registers no inline blocks',
  relationship: 'the editorial editor registers no relationship feature',
  overflow: 'a character-limit marker, never stored',
  unknown: 'the fallback for a type no feature registers',
  'paragraph-extra': 'n/a',
}

const scalarPaths = (v: Json, path: (string | number)[] = []): (string | number)[][] => {
  if (Array.isArray(v)) return v.flatMap((x, i) => scalarPaths(x, [...path, i]))
  if (v && typeof v === 'object')
    return Object.entries(v).flatMap(([k, x]) => (['id', 'version'].includes(k) ? [] : scalarPaths(x, [...path, k])))
  return [path]
}
const get = (v: Json, path: (string | number)[]) => path.reduce<Json>((acc, k) => (acc as never)[k], v)
const setAt = (v: Json, path: (string | number)[], val: Json) => {
  const copy = JSON.parse(JSON.stringify(v)) as Json
  const parent = get(copy, path.slice(0, -1)) as never
  parent[path.at(-1) as never] = val as never
  return copy
}
const perturb = (x: Json): Json =>
  typeof x === 'string' ? `${x}~` : typeof x === 'number' ? x + 1 : typeof x === 'boolean' ? !x : 'perturbed'

describe('the comparison fails closed (redesign after the review of #5)', () => {
  it('the fixture uses every node type the editor registers, apart from the documented ones', () => {
    const registered = getEnabledNodes({ editorConfig }).map((n) => (n as { getType(): string }).getType())
    const used = new Set<string>()
    const walk = (n: Json) => {
      if (Array.isArray(n)) return n.forEach(walk)
      if (n && typeof n === 'object') {
        if (typeof n.type === 'string') used.add(n.type)
        Object.values(n).forEach(walk)
      }
    }
    walk(fixture() as unknown as Json)
    const missing = registered.filter((type) => !used.has(type) && !(type in UNCOVERED))
    expect(missing).toEqual([])
  })

  it('the fixture is the same content as itself once normalised (the property below is not vacuous)', () => {
    const norm = normaliseStored(editorConfig, fixture())
    expect(firstDifference(editorConfig, fixture(), norm)).toBeNull()
  })

  // Mutation: add 'width' (or any authored key) to IGNORED_KEYS in semantic.ts.
  it('PROPERTY: changing any scalar whose key is not ignored is detected, unless the node class regenerates that very field', () => {
    const stored = fixture() as unknown as Json
    const reference = normaliseStored(editorConfig, stored) as unknown as Json
    const paths = scalarPaths(stored)
    expect(paths.length).toBeGreaterThan(100)
    const unexplained: string[] = []
    let regenerated = 0
    for (const path of paths) {
      const changed = setAt(stored, path, perturb(get(stored, path)))
      if (firstDifference(editorConfig, changed, reference) !== null) continue
      // Undetected: legitimate only when the installed node class overwrites the perturbed value with its own (a list item's
      // `value`, an element's derived `textFormat`): the perturbation does not survive normalisation. A value that survives
      // (cell `width`) or a field the class drops (absent from its output) must never be undetected.
      const after = normaliseStored(editorConfig, changed)
      let rewritten: boolean
      try {
        const value = get(after as unknown as Json, path)
        rewritten = value !== undefined && value !== get(changed, path)
      } catch {
        rewritten = false // the key is gone: the class dropped it
      }
      if (rewritten) regenerated++
      else unexplained.push(path.join('.'))
    }
    expect(unexplained).toEqual([])
    expect(regenerated).toBeGreaterThan(0)
  })

  it('an unanticipated field is a difference, never silently dropped (cell width, a made-up key)', () => {
    const base = fixture()
    const reference = normaliseStored(editorConfig, base)
    const withKey = JSON.parse(JSON.stringify(base))
    withKey.children[0].madeUpField = 'x'
    expect(firstDifference(editorConfig, withKey, reference)).toBe('$.children[0].madeUpField')
  })

  it('only ids and versions are ignored, and each is regenerated, not authored', () => {
    expect([...IGNORED_KEYS]).toEqual(['id', 'version'])
    const reference = normaliseStored(editorConfig, fixture())
    const other = JSON.parse(JSON.stringify(fixture()))
    other.children.at(-1).id = 'another'
    other.children.at(-3).fields.id = 'another'
    expect(firstDifference(editorConfig, other, reference)).toBeNull()
  })

  it('object key order is irrelevant, array order is not', () => {
    const a = rootOf(p(el('link', [t('x')], { fields: { linkType: 'custom', newTab: false, url: 'https://e.test' } })))
    const b = rootOf(p(el('link', [t('x')], { fields: { url: 'https://e.test', newTab: false, linkType: 'custom' } })))
    expect(firstDifference(editorConfig, a, normaliseStored(editorConfig, b))).toBeNull()
    const w = (c: number[]) =>
      rootOf(el('table', [el('tablerow', [cell('A', { headerState: 1 })]), el('tablerow', [cell('x')])], { colWidths: c }))
    expect(firstDifference(editorConfig, w([1, 2]), normaliseStored(editorConfig, w([2, 1])))).toContain('colWidths[0]')
  })

  it('table cell text is compared exactly: no trimming at all in the comparator', () => {
    const tbl = (s: string) => rootOf(el('table', [el('tablerow', [cell(s, { headerState: 1 })]), el('tablerow', [cell('x')])]))
    const ref = (s: string) => normaliseStored(editorConfig, tbl(s))
    // Mutation: trim cell edges again in the comparator (semantic.ts `canon`).
    for (const other of [' A', 'A ', ' A ', '\u00a0A', 'A  b'])
      expect(firstDifference(editorConfig, tbl('A'), ref(other)), other).not.toBeNull()
    expect(firstDifference(editorConfig, tbl('A'), ref('A'))).toBeNull()
  })

  it('adjacent same-format text merges; different formats do not; rtl direction is content', () => {
    const a = rootOf(p(t('ab')))
    expect(firstDifference(editorConfig, rootOf(p(t('a'), t('b'))), normaliseStored(editorConfig, a))).toBeNull()
    expect(firstDifference(editorConfig, rootOf(p(t('a'), t('b', 1))), normaliseStored(editorConfig, a))).not.toBeNull()
    expect(firstDifference(editorConfig, rootOf({ ...p(t('ab')), direction: 'ltr' }), normaliseStored(editorConfig, a))).toBeNull()
    expect(firstDifference(editorConfig, rootOf({ ...p(t('ab')), direction: 'rtl' }), normaliseStored(editorConfig, a))).not.toBeNull()
  })

  it('the difference is reported as a path, never as content', () => {
    const path = firstDifference(editorConfig, rootOf(p(t('secret words'))), normaliseStored(editorConfig, rootOf(p(t('other words')))))
    expect(path).toBe('$.children[0].children[0].text')
  })
})

describe('explicit ltr equals none only without a strong RTL character (review of #6)', () => {
  const dir = (text: string, direction: string | null) => rootOf({ ...p(t(text)), direction })
  // Mutation: fold `ltr` unconditionally again (drop the `!hasRtl(v)` condition).
  it('Latin-only: ltr is the same as none', () => {
    expect(firstDifference(editorConfig, dir('Plain words', 'ltr'), normaliseStored(editorConfig, dir('Plain words', null)))).toBeNull()
  })
  it.each([
    ['Arabic and Latin', '\u0645\u0631\u062d\u0628\u0627 ABC'],
    ['Hebrew', '\u05e9\u05dc\u05d5\u05dd'],
    ['Syriac', '\u0710\u0712'],
  ])('%s: an explicit ltr is content and must match exactly', (_n, text) => {
    expect(firstDifference(editorConfig, dir(text, 'ltr'), normaliseStored(editorConfig, dir(text, null)))).toBe('$.children[0].direction')
    expect(firstDifference(editorConfig, dir(text, 'ltr'), normaliseStored(editorConfig, dir(text, 'ltr')))).toBeNull()
  })
})
