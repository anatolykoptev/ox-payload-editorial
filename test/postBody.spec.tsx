import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PostBody } from '../src/components/PostBody.js'
import { type PostMedia, unresolvedUploadIds } from '../src/media.js'
import { type PNode, postOutline } from '../src/rules/postRules.js'

const t = (text: string): PNode => ({ format: 0, text, type: 'text' })
const p = (...children: PNode[]): PNode => ({ children, type: 'paragraph' })
const h = (tag: string, s: string): PNode => ({ children: [t(s)], tag, type: 'heading' })
const upload = (value: unknown): PNode & { relationTo: string; value: unknown } => ({
  fields: { alt: 'A chart', caption: 'Result sizes' },
  relationTo: 'media',
  type: 'upload',
  value,
})
const render = (nodes: PNode[], media?: Map<number | string, PostMedia>) =>
  renderToStaticMarkup(
    <PostBody media={media} nodes={nodes} sections={postOutline({ children: nodes, type: 'root' }, 'site.test').sections} />,
  )

/**
 * Falsification: in src/components/PostBody.tsx `UploadFigure`, drop the `media.get(...)`
 * lookup (use only `node.value` when it is an object): "a published figure ..." goes RED, and the
 * live page would silently drop every markdown figure (published reads are depth 0).
 */
describe('figure', () => {
  const doc: PostMedia = { height: 10, id: 7, mimeType: 'image/png', url: '/media/a.png', width: 20 }
  it('a published figure (value is an id) renders through the resolved media map', () => {
    const html = render([p(t('lead')), upload(7)], new Map([[7, doc]]))
    expect(html).toContain('<img alt="A chart"')
    expect(html).toContain('src="/media/a.png"')
    expect(html).toContain('<figcaption>Result sizes</figcaption>')
  })
  it('a populated upload (draft read) renders without the map', () => {
    expect(render([upload(doc)])).toContain('src="/media/a.png"')
  })
  it('an unresolved id and a non-image document draw nothing', () => {
    expect(render([upload(7)])).not.toContain('<img')
    expect(render([upload(7)], new Map([[7, { ...doc, mimeType: 'application/pdf' }]]))).not.toContain('<img')
  })
  it('finds the ids a depth-0 read leaves unresolved, only those', () => {
    const root: PNode = { children: [upload(7), upload(doc), upload('9'), p(t('x'))], type: 'root' }
    expect(unresolvedUploadIds(root)).toEqual([7, '9'])
  })
})

describe('ids and attribution', () => {
  it('an h3 never repeats an h2 id or another h3 id', () => {
    const html = render([p(t('lead')), h('h2', 'Results'), h('h3', 'Results'), h('h3', 'Results'), h('h2', 'Post'), h('h3', 'Post')])
    const ids = [...html.matchAll(/<h[23] id="([^"]+)"/g)].map((m) => m[1])
    expect(ids).toEqual(['results', 'results-2', 'results-3', 'post-2', 'post-3'])
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('a pull quote keeps a link in its attribution', () => {
    const quote: PNode = { children: [t('One line.')], type: 'quote' }
    const cap = p(t('— Cloudflare, '), {
      children: [t('Code Mode')],
      fields: { linkType: 'custom', url: 'https://example.test/cm' },
      type: 'link',
    })
    const html = render([p(t('lead')), quote, cap])
    expect(html).toContain('<figcaption>Cloudflare, <a href="https://example.test/cm">Code Mode</a></figcaption>')
  })
})

const bold = (s: string): PNode => ({ format: 1, text: s, type: 'text' })
const li = (...children: PNode[]): PNode => ({ children, type: 'listitem' })
const calloutBlock = (variant: string, title: string | undefined, ...kids: PNode[]): PNode => ({
  fields: { blockType: 'callout', content: { root: { children: kids, type: 'root' } }, title, variant },
  type: 'block',
})

/**
 * The aside and steps renderers. Falsification: in PostBody.tsx `place`, return before wrapping (always
 * `out.push(...rendered)`): "an aside after a paragraph shares an .ed-annotated wrapper" goes RED and the
 * aside would fall out of the margin track.
 */
describe('aside and steps', () => {
  const aside = calloutBlock('aside', 'Row', p(t('A row is one position.')))
  it('an aside after a paragraph shares an .ed-annotated wrapper, paragraph first', () => {
    const html = render([p(t('lead')), p(t('The verify step.')), aside, p(t('After.'))])
    expect(html).toContain('<div class="ed-annotated ed-wide"><p>The verify step.</p><aside aria-label="Row" class="ed-callout ed-aside">')
    expect(html.match(/class="ed-annotated/g)).toHaveLength(1)
    expect(html.indexOf('The verify step.')).toBeLessThan(html.indexOf('A row is one position.'))
  })
  it('an aside after the lead paragraph is grouped with it', () => {
    expect(render([p(t('The lead.')), aside])).toContain('<div class="ed-annotated ed-wide"><p class="ed-lead ed-end">The lead.</p><aside')
  })
  it('an aside that follows a heading is not grouped (it renders inline)', () => {
    const html = render([p(t('lead')), h('h2', 'Section'), aside])
    expect(html).not.toContain('ed-annotated')
    expect(html).toContain('<aside aria-label="Row" class="ed-callout ed-aside">')
  })
  it('steps are one <ol> of real <li>s with drawn, aria-hidden ordinals and the label as the caption', () => {
    const steps = calloutBlock('steps', 'How it works', {
      children: [
        li(bold('Draft.'), t(' A model guesses.')),
        li(bold('Verify.'), t(' The big one checks.')),
        li(bold('Keep:'), t(' It keeps some.')),
      ],
      listType: 'number',
      type: 'list',
    })
    const html = render([p(t('lead')), steps])
    expect(html.match(/<ol class="ed-steps"/g)).toHaveLength(1)
    expect(html.match(/<li>/g)).toHaveLength(3)
    expect(html).toContain('<span aria-hidden="true" class="ed-step-n">1</span><strong class="ed-step-name">Draft</strong>')
    expect(html).toContain('<strong class="ed-step-name">Keep</strong>')
    expect(html).toContain('<figcaption class="ed-caption">How it works</figcaption>')
    expect(html).toContain('--ed-steps:3')
  })
})

/**
 * The drop cap and the end mark. Falsification: in `PostBody`, drop `hasDropCap(n)` from the lead's class
 * (or `i === ctx.end` from the paragraph's): "a lead that opens with a letter..." and "the end mark
 * rides on the last paragraph before the FAQ" go RED.
 */
describe('drop cap and end mark', () => {
  const code = (x: string): PNode => ({ format: 16, text: x, type: 'text' })
  const link = (x: string): PNode => ({ children: [t(x)], fields: { linkType: 'custom', url: 'https://example.test' }, type: 'link' })
  it('a lead that opens with a letter gets the drop cap; a digit, a quote mark, code or a link do not', () => {
    const lead = `Structured output is faster.${' It is measurably so.'.repeat(8)}`
    expect(render([p(t(lead))])).toContain('class="ed-lead ed-drop ed-end"')
    expect(render([p(t('Structured output is faster.'))])).not.toContain('ed-drop')
    const pad =
      ' and the sentence runs on for long enough to set three full lines at the widest measure of the page, so only the opening can decide.'
    for (const lead of [
      p(t(`2.4 million rows${pad}`)),
      p(t(`\u201CQuoted\u201D opening${pad}`)),
      p(code('mtp'), t(` opens${pad}`)),
      p(link('Linked'), t(` opens${pad}`)),
    ]) {
      expect(render([lead])).not.toContain('ed-drop')
    }
  })
  it('the end mark rides on the last paragraph, not on earlier ones', () => {
    const html = render([p(t('Lead.')), p(t('Middle.')), p(t('Last words.'))])
    expect(html.match(/ed-end/g)).toHaveLength(1)
    expect(html).toContain('<p class="ed-end">Last words.</p>')
  })
  it('the mark rides on the last paragraph before the FAQ and never inside it', () => {
    const faq = [h('h2', 'FAQ'), p({ ...t('Why?'), format: 1 }), p(t('Because.'))]
    const html = render([p(t('Lead.')), p(t('Story end.')), ...faq])
    expect(html).toContain('<p class="ed-end">Story end.</p>')
    expect(html.match(/ed-end/g)).toHaveLength(1)
  })
  it('a body that ends on a non-paragraph block gets the mark alone, after that block, aria-hidden', () => {
    const list: PNode = { children: [{ children: [t('one')], type: 'listitem' }], listType: 'bullet', type: 'list' }
    const html = render([p(t('Lead.')), list])
    expect(html).toContain('<div aria-hidden="true" class="ed-end-alone"></div>')
    expect(html.indexOf('</ul>')).toBeLessThan(html.indexOf('ed-end-alone'))
    expect(html).not.toContain('class="ed-end"')
  })
})

describe(':::pull render', () => {
  const pull: PNode = {
    fields: {
      blockType: 'callout',
      content: {
        root: {
          children: [{ children: [{ format: 2, text: 'One sentence of the article.', type: 'text' }], type: 'paragraph' }],
          type: 'root',
        },
      },
      variant: 'pull',
    },
    type: 'block',
  }
  // Mutation: in components/Callout.tsx, drop the `kind === 'pull'` branch (it falls through to an <aside>).
  it('is an aria-hidden wide figure with the quote in italic and no quote marks of its own', () => {
    const html = render([p(t('Lead.')), p(t('One sentence of the article.')), pull])
    expect(html).toContain(
      '<figure aria-hidden="true" class="ed-pull ed-wide"><blockquote><p><em>One sentence of the article.</em></p></blockquote></figure>',
    )
    expect(html).not.toContain('<aside')
  })
})

describe('a block outside the editorial set', () => {
  const banner: PNode = { fields: { blockType: 'banner', style: 'info' }, type: 'block' }
  // Mutation: in `renderBlock`, return null in the default branch without asking `ctx.other`.
  it('renders nothing by default, and through `renderOtherBlock` when the site supplies one', () => {
    const nodes = [p(t('lead')), banner]
    expect(render(nodes)).not.toContain('banner')
    const html = renderToStaticMarkup(
      <PostBody
        nodes={nodes}
        renderOtherBlock={(type, fields) => <aside data-block={type} data-style={String(fields.style)} />}
        sections={postOutline({ children: nodes, type: 'root' }, 'site.test').sections}
      />,
    )
    expect(html).toContain('<aside data-block="banner" data-style="info"></aside>')
  })
})
