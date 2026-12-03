import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { StatsHeroBand } from '../src/components/Stats.js'
import type { PNode, Section } from '../src/rules/postRules.js'

const t = (text: string, format = 0): PNode => ({ format, text, type: 'text' })
const stats = (...items: [string, string][]): { root: PNode } => ({
  root: {
    children: [
      { children: items.map(([v, l]) => ({ children: [t(v, 1), t(` ${l}`)], type: 'listitem' })), listType: 'bullet', type: 'list' },
    ],
    type: 'root',
  },
})
const sections: Section[] = [{ data: 'Result +34%', id: 'benchmarks', text: 'Result +34%', title: 'Benchmarks' }]

/**
 * The hero figure band. Falsification: in src/components/Stats.tsx `StatsHeroBand`, drop
 * `style={figureStyle(fit)}`: "passes the first stat's character count to the stylesheet" goes RED and
 * the figure would be sized from an undefined --ed-ch (the browser drops the declaration: unfitted).
 */
describe('StatsHeroBand', () => {
  const html = renderToStaticMarkup(
    <StatsHeroBand
      content={stats(['+34%', 'faster structured output'], ['49.8 vs 64.1', 'tokens per second'], ['36', 'tests'])}
      sections={sections}
    />,
  )
  it('promotes the first stat to the figure and passes its character count to the stylesheet', () => {
    expect(html).toContain('class="ed-stat-value ed-band-fig" style="--ed-ch:4"')
    expect(html).toContain('>+34%</span>')
    expect(html).toContain('faster structured output')
  })
  it('lists the other stats beside it, each with its own value', () => {
    expect(html.split('class="ed-band-side"')[1]).toContain('49.8<i>vs</i>64.1')
    expect(html.match(/<li>/g)).toHaveLength(2)
  })
  it('links the figure to the section whose data holds it', () => {
    expect(html).toContain('href="#benchmarks"')
  })
  it('a hedge word stays small and a long value switches to wrapping', () => {
    const hedged = renderToStaticMarkup(<StatsHeroBand content={stats(['about 4,450', 'tokens'], ['2', 'x'])} sections={[]} />)
    expect(hedged).toContain('<i class="ed-pre">about</i>4,450')
    expect(hedged).toContain('--ed-ch:11')
    const long = renderToStaticMarkup(<StatsHeroBand content={stats(['about 1,234,567,890', 'ms'], ['2', 'x'])} sections={[]} />)
    expect(long).toContain('ed-band-fig--long')
    expect(long).toContain('--ed-ch:16')
  })
  it('prints one source link per destination: three stats proved by one section show one link', () => {
    const proved: Section[] = [{ data: '+34% 49.8 64.1 36', id: 'benchmarks', text: '', title: 'Benchmarks' }]
    const out = renderToStaticMarkup(
      <StatsHeroBand
        content={stats(['+34%', 'faster structured output'], ['49.8 vs 64.1', 'tokens per second'], ['36', 'tests'])}
        sections={proved}
      />,
    )
    expect(out.match(/class="ed-stat-src"/g)).toHaveLength(1)
    expect(out).toContain('data-side="2"')
  })
  it('stats with different destinations each keep their link; one with none prints none', () => {
    const two: Section[] = [...sections, { data: 'x 177', id: 'other', text: 'x 177', title: 'Other' }]
    const out = renderToStaticMarkup(<StatsHeroBand content={stats(['+34%', 'a'], ['177', 'b'], ['999', 'c'])} sections={two} />)
    expect(out.match(/class="ed-stat-src"/g)).toHaveLength(2)
    expect(out).toContain('href="#benchmarks"')
    expect(out).toContain('href="#other"')
  })
  it('a single stat has no side list', () => {
    const one = renderToStaticMarkup(<StatsHeroBand content={stats(['+34%', 'a'])} sections={sections} />)
    expect(one).toContain('data-side="0"')
    expect(one).not.toContain('ed-band-side')
  })
})
