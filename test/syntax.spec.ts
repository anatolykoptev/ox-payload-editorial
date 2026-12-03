import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import { Callout } from '../src/blocks/callout.js'
import { DataTable } from '../src/blocks/dataTable.js'
import { Stats } from '../src/blocks/stats.js'
import { editorialInstructions } from '../src/instructions.js'
import { spaceDirectives } from '../src/markdown/directive.js'
import { CALLOUT_NAMES, CALLOUT_VARIANTS, DATA_TABLE_NAMES, DATA_TABLE_VARIANTS, DIRECTIVE_NAMES } from '../src/registry.js'

const syntax = readFileSync(fileURLToPath(new URL('../SYNTAX.md', import.meta.url)), 'utf8')

/** The directive names SYNTAX.md lists in its marked block. */
const listed = (): string[] => {
  const block = /<!-- directives:start -->([\s\S]*?)<!-- directives:end -->/.exec(syntax)?.[1] ?? ''
  return [...block.matchAll(/`:::([a-z]+)`/g)].map((m) => m[1] as string)
}
/** Every `:::name` SYNTAX.md uses anywhere (examples included), apart from the generic placeholder `:::name`. */
const used = (): string[] => [...new Set([...syntax.matchAll(/:::([a-z]+)/g)].map((m) => m[1] as string))].filter((n) => n !== 'name')

describe('the registry is the one list of directives', () => {
  const options = (block: typeof Callout) =>
    (block.fields.find((f) => 'name' in f && f.name === 'variant') as { options: { value: string }[] }).options.map((o) => o.value)
  // Mutation: hand-write an extra option in blocks/callout.ts or blocks/dataTable.ts.
  it('the admin selects and the directive regexes derive from the tuples', () => {
    expect(options(Callout)).toEqual([...CALLOUT_NAMES])
    expect(options(DataTable)).toEqual([...DATA_TABLE_NAMES])
    expect(Stats.fields.some((f) => 'name' in f && f.name === 'variant')).toBe(false)
    for (const [block, variants] of [
      [Callout, CALLOUT_VARIANTS],
      [DataTable, DATA_TABLE_VARIANTS],
    ] as const) {
      const re = (block.jsx as { customStartRegex: RegExp }).customStartRegex
      for (const v of variants) expect(re.test(`:::${v.name}`), v.name).toBe(true)
      expect(re.test(':::retired'), `${block.slug} accepts a name outside its tuple`).toBe(false)
    }
  })
})

describe('SYNTAX.md and the registry agree in both directions', () => {
  // Mutation: add a variant to the registry without documenting it, or leave a retired name in SYNTAX.md.
  it('the listed directive names are exactly the registry', () => {
    expect([...listed()].sort()).toEqual([...DIRECTIVE_NAMES].sort())
  })
  it('every directive used anywhere in the document is in the registry, and every registry name is used', () => {
    const names = used()
    expect(names.filter((n) => !DIRECTIVE_NAMES.includes(n))).toEqual([])
    expect(DIRECTIVE_NAMES.filter((n) => !names.includes(n))).toEqual([])
  })
  it('the comparison itself detects a retired name (the check is not vacuous)', () => {
    const doc = `${syntax}\n:::retired\nx\n:::\n`
    const names = [...new Set([...doc.matchAll(/:::([a-z]+)/g)].map((m) => m[1] as string))].filter((n) => n !== 'name')
    expect(names.filter((n) => !DIRECTIVE_NAMES.includes(n))).toEqual(['retired'])
  })
})

describe('editorialInstructions is generated from the registry', () => {
  const names = (text: string) => [...text.matchAll(/`:::([a-z]+)`/g)].map((m) => m[1])
  // Mutation: hand-write the directive list in `editorialInstructions`.
  it('lists exactly the registry, in order, with no name of its own', () => {
    expect(names(editorialInstructions())).toEqual([...DIRECTIVE_NAMES])
    expect(editorialInstructions()).toContain('follow SYNTAX.md')
  })
  it('follows the names it is given (the list is derived, not stored)', () => {
    const text = editorialInstructions({
      docs: 'docs/content-blocks.md',
      names: ['alpha', 'delta', 'beta', 'gamma'],
    })
    expect(names(text)).toEqual(['alpha', 'delta', 'beta', 'gamma'])
    expect(text).toContain('docs/content-blocks.md')
    expect(text).not.toContain('finding')
  })
})

describe('spaceDirectives and the data tail', () => {
  // Mutation: in `spaceDirectives`, delete the `inData` branch (the Note joins the table as a ragged row).
  it('puts a Note and a Source line in their own paragraphs inside a data directive, and nowhere else', () => {
    const names = [...DATA_TABLE_NAMES]
    expect(spaceDirectives(':::delta Cap\n| A | B |\n| --- | --- |\n| x | 1 |\nNote: n\nSource: s\n:::', names)).toBe(
      ':::delta Cap\n\n| A | B |\n| --- | --- |\n| x | 1 |\n\nNote: n\n\nSource: s\n\n:::',
    )
    // Outside a data directive (and inside a note) the text is left alone.
    expect(spaceDirectives('Text\nNote: n\nSource: s', names)).toBe('Text\nNote: n\nSource: s')
    expect(spaceDirectives(':::note\nText\nNote: n\n:::', names)).toBe(':::note\n\nText\nNote: n\n\n:::')
  })
})

describe('block defaults derive from the registry (review of #1)', () => {
  const defaultOf = (block: { fields: { name?: string; defaultValue?: unknown }[] }) =>
    block.fields.find((f) => f.name === 'variant')?.defaultValue
  it('the production defaults are the first registry entries', () => {
    expect(defaultOf(Callout as never)).toBe(CALLOUT_VARIANTS[0].name)
    expect(defaultOf(DataTable as never)).toBe(DATA_TABLE_VARIANTS[0].name)
  })
  // Mutation: hand-write `defaultValue: 'finding'` (or 'table') in the block config.
  it('renaming the first variant in the registry renames the admin default', async () => {
    vi.resetModules()
    vi.doMock('../src/registry.js', async (orig) => {
      const real = await orig<typeof import('../src/registry.js')>()
      return {
        ...real,
        CALLOUT_VARIANTS: [{ label: 'Headline', name: 'headline' }, ...real.CALLOUT_VARIANTS.slice(1)],
        DATA_TABLE_VARIANTS: [{ label: 'Grid', name: 'grid' }, ...real.DATA_TABLE_VARIANTS.slice(1)],
      }
    })
    try {
      const callout = await import('../src/blocks/callout.js')
      const dataTable = await import('../src/blocks/dataTable.js')
      expect(defaultOf(callout.Callout as never)).toBe('headline')
      expect(defaultOf(dataTable.DataTable as never)).toBe('grid')
    } finally {
      vi.doUnmock('../src/registry.js')
      vi.resetModules()
    }
  })
})
