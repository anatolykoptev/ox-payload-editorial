import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { DataTableBlock, DataTableView } from '../src/components/DataTable.js'
import type { PNode } from '../src/rules/postRules.js'

const cell = (s: string, header = 0): PNode => ({
  children: [{ children: [{ format: 0, text: ` ${s} `, type: 'text' }], type: 'paragraph' }],
  headerState: header,
  type: 'tablecell',
})
const table = (rows: string[][]): PNode => ({
  children: rows.map((r, i) => ({ children: r.map((c) => cell(c, i === 0 ? 1 : 0)), type: 'tablerow' })),
  type: 'table',
})

/**
 * The bars scale. Falsification: in src/components/DataTable.tsx `widths`, divide by the
 * row's own value instead of the column maximum (`(v / v) * 100`): "widths are the share of the
 * column maximum" goes RED (every bar 100%).
 */
describe('DataTable bars', () => {
  const html = renderToStaticMarkup(
    <DataTableView
      caption="Result sizes"
      table={table([
        ['Source', 'Median', 'Range'],
        ['Hosted', '26,469', '24,822 to 26,927'],
        ['Raw', '4,319', '3,510 to 4,616'],
        ['Filtered', '1,471', '1,113 to 1,594'],
      ])}
      variant="bars"
    />,
  )
  it('widths are the share of the column maximum', () => {
    expect([...html.matchAll(/--ed-w:([\d.]+%)/g)].map((m) => m[1])).toEqual(['100%', '16.32%', '5.56%'])
  })
  it('only the maximum row is .ed-max, the track is aria-hidden and the number is printed', () => {
    expect(html.match(/ed-max/g)).toHaveLength(1)
    expect(html).toContain('aria-hidden="true" class="ed-bar-track"')
    expect(html).toContain('26,469')
    expect(html).toContain('<table')
  })
  it('trims the importer padding from cells', () => {
    expect(html).toContain('>Hosted<')
  })
})

describe('DataTable table', () => {
  it('a five-column table spans full, three or four columns the wide span, two the text column, and numeric columns get .num', () => {
    const wide = renderToStaticMarkup(
      <DataTableView
        table={table([
          ['a', 'b', 'c', 'd', 'e'],
          ['1', '2', '3', '4', '5'],
        ])}
        variant="table"
      />,
    )
    const mid = renderToStaticMarkup(
      <DataTableView
        table={table([
          ['Server', 'Tools', 'Note'],
          ['x', '13', 'words'],
        ])}
        variant="table"
      />,
    )
    const narrow = renderToStaticMarkup(
      <DataTableView
        table={table([
          ['Server', 'Tools'],
          ['x', '13'],
        ])}
        variant="table"
      />,
    )
    expect(wide).toContain('ed-data ed-table ed-full')
    expect(mid).toContain('ed-data ed-table ed-wide')
    expect(narrow).toContain('ed-data ed-table ed-text')
    expect(narrow).toContain('class="ed-num"')
  })
  it('a Total row gets tr.total and a caption is a figcaption', () => {
    const html = renderToStaticMarkup(
      <DataTableView
        caption="Tokens"
        table={table([
          ['S', 'T'],
          ['a', '1'],
          ['Total', '2'],
        ])}
        variant="table"
      />,
    )
    expect(html).toContain('<tr class="ed-total">')
    expect(html).toContain('<figcaption class="ed-caption">Tokens</figcaption>')
  })
})

/**
 * `:::delta`. Falsification: in src/blocks/DataTable/Component.tsx `Delta`, print `size`-derived text
 * instead of the table's own delta cells (compute `after / before`): "prints the delta text as typed"
 * goes RED (69.0 / 51.7 rounds to +33%, the typed figure is +34%).
 */
describe('DataTable delta', () => {
  const rows = [
    ['Prompt', 'Main', 'Change', 'Change vs main', 'Off'],
    ['a-1', '49.9', '65.5', '+31%', '49.7'],
    ['a-3', '51.7', '69.0', '+34%', '51.5'],
  ]
  const html = renderToStaticMarkup(<DataTableView caption="Speed, units per second" table={table(rows)} variant="delta" />)
  it('prints the delta text as typed, never computed (69.0 over 51.7 would round to +33%)', () => {
    expect(html).toContain('<span class="ed-delta-val">+31%</span>')
    expect(html).toContain('<span class="ed-delta-val ed-max">+34%</span>')
    expect(html).not.toContain('+33%')
  })
  it('draws a plot that is aria-hidden and keeps the whole table, all columns, visible under it', () => {
    expect(html).toContain('<div aria-hidden="true" class="ed-delta-plot">')
    expect(html.split('<table')[1]).toContain('Off')
    expect(html.match(/<th [^>]*scope="col"/g)).toHaveLength(5)
    expect(html).toContain('ed-data ed-delta ed-wide')
  })
  it('sets each row on the axis as two percentages, ring left of dot for a gain', () => {
    // axis 45..75 by 5 (49.9 to 69.0 padded is 48.4..70.5): 49.9 -> 16.33%, 65.5 -> 68.33%
    expect(html).toContain('--ed-a:16.33%')
    expect(html).toContain('--ed-b:68.33%')
    expect([...html.matchAll(/<span style="--ed-x:[\d.]+%">([^<]*)<\/span>/g)].map((m) => m[1])).toEqual([
      '45',
      '50',
      '55',
      '60',
      '65',
      '70',
      '75',
    ])
  })
  it('puts the delta column header over the deltas', () => {
    expect(html).toContain('<span class="ed-delta-col-head">Change vs main</span>')
  })
})

/**
 * Endpoint values and the note and source lines. Falsification: in `Delta`, label every row (drop
 * the `labelled.has(i)` guard): "labels the first row and the largest delta only" goes RED. In
 * `DataTableBlock`, drop `lines={dataLines(...)}`: "prints Note and Source under the figure" goes RED.
 */
describe('DataTable delta endpoints and lines', () => {
  const rows = [
    ['Prompt', 'Main', 'Change', 'Change vs main'],
    ['a-1', '49.9', '65.5', '+31%'],
    ['a-2', '50.1', '60.0', '+20%'],
    ['a-3', '51.7', '69.0', '+34%'],
  ]
  const html = renderToStaticMarkup(<DataTableView table={table(rows)} variant="delta" />)
  it('labels the first row and the largest delta only, before left of the ring and after right of the dot', () => {
    const ends = [...html.matchAll(/<b class="ed-delta-end" data-end="(\w+)" data-side="(\w)"[^>]*>([^<]*)<\/b>/g)].map((m) =>
      m.slice(1).join(' '),
    )
    expect(ends).toEqual(['before l 49.9', 'after r 65.5', 'before l 51.7', 'after r 69.0'])
  })
  it('a loss puts the values the other way round: after on the left', () => {
    const down = renderToStaticMarkup(
      <DataTableView
        table={table([
          ['P', 'Main', 'Change', 'Delta'],
          ['a', '9.0', '5.0', '-44%'],
          ['b', '8.0', '6.0', '-25%'],
        ])}
        variant="delta"
      />,
    )
    expect(down).toContain('data-end="before" data-side="r"')
    expect(down).toContain('data-end="after" data-side="l"')
  })
  const line = (text: string): PNode => ({ children: [{ format: 0, text, type: 'text' }], type: 'paragraph' })
  it('prints Note and Source under the figure, in that order, as typed', () => {
    const root = {
      children: [
        table([
          ['A', 'B'],
          ['x', '1'],
        ]),
        line('Source: the harness'),
        line('Note: five runs'),
      ],
      type: 'root',
    }
    const out = renderToStaticMarkup(<DataTableBlock content={{ root }} title="T" variant="table" />)
    expect(out).toContain('<div class="ed-lines"><p>Note: five runs</p><p>Source: the harness</p></div>')
    expect(out.indexOf('</table>')).toBeLessThan(out.indexOf('ed-lines'))
  })
  it('a block with no note or source draws no lines', () => {
    const root = {
      children: [
        table([
          ['A', 'B'],
          ['x', '1'],
        ]),
        line('Some other paragraph'),
      ],
      type: 'root',
    }
    expect(renderToStaticMarkup(<DataTableBlock content={{ root }} variant="table" />)).not.toContain('ed-lines')
  })
})

describe('DataTable delta units', () => {
  const html = (rows: string[][]) =>
    renderToStaticMarkup(<DataTableView table={table([['Prompt', 'Main', 'Change', 'Delta'], ...rows])} variant="delta" />)
  // Mutation: in `Delta`, read the cells with `cellNumber` again (raw 900 against 1.2).
  it('plots 1.2s against 900ms on one axis in seconds: the after dot sits LEFT of the before ring', () => {
    const out = html([
      ['a', '1.2s', '900ms', '-25%'],
      ['b', '1.1s', '1.0s', '-9%'],
    ])
    const a = Number(/--ed-a:([\d.]+)%/.exec(out)![1])
    const b = Number(/--ed-b:([\d.]+)%/.exec(out)![1])
    expect(b).toBeLessThan(a)
    expect(out).toMatch(/<span style="--ed-x:[\d.]+%">0\.9s<\/span>/)
  })
  it('a column that is all ms is drawn in ms', () => {
    const out = html([
      ['a', '900ms', '800ms', '-11%'],
      ['b', '700ms', '600ms', '-14%'],
    ])
    expect(out).toMatch(/<span style="--ed-x:[\d.]+%">\d+ms<\/span>/)
  })
})
