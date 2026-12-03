import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { TABLE_DIVIDER, TABLE_ROW, tableLineClass } from '../src/markdown/markdownCompanion.js'

describe("the table line classification is the installed transformer's own", () => {
  // Mutation: change either regex in markdownCompanion.ts, or upgrade the transformer without updating them: this goes RED.
  it('TABLE_ROW and TABLE_DIVIDER equal the regexes in the installed markdownTransformer source', () => {
    // Payload 3 keeps the transformer under `experimental_table`, Payload 4 under `table`: read whichever the host has.
    const dist = '../node_modules/@payloadcms/richtext-lexical/dist/features'
    const path = ['experimental_table', 'table']
      .map((dir) => fileURLToPath(new URL(`${dist}/${dir}/markdownTransformer.js`, import.meta.url)))
      .find((candidate) => existsSync(candidate))
    expect(path, 'the installed markdownTransformer source').toBeDefined()
    const src = readFileSync(path as string, 'utf8')
    expect(src).toContain(`const TABLE_ROW_REG_EXP = ${TABLE_ROW.toString()};`)
    expect(src).toContain(`const TABLE_ROW_DIVIDER_REG_EXP = ${TABLE_DIVIDER.toString()};`)
  })
  it('classifies header/data rows, dividers and non-rows', () => {
    expect(tableLineClass('| A | B |')).toBe('row')
    expect(tableLineClass('|  --  |')).toBe('row')
    expect(tableLineClass('| --- | :-: |')).toBe('divider')
    expect(tableLineClass('|--|')).toBe('divider')
    expect(tableLineClass('||')).toBe('none')
    expect(tableLineClass('plain')).toBe('none')
  })
})
