import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { Figure, MediaBlockView, type MediaDoc } from '../src/components/MediaBlock.js'

const doc: MediaDoc = { alt: 'A chart', height: 10, id: 7, mimeType: 'image/png', url: '/media/a.png', width: 20 }
const richCaption = { root: { children: [{ children: [{ text: 'Rich', type: 'text' }], type: 'paragraph' }], type: 'root' } }

describe('Figure', () => {
  // Mutation: in `Figure`, print `caption ?? doc.caption` without the `typeof ... === 'string'` check.
  it('a media document with a rich-text (object) caption prints no caption and does not throw', () => {
    const html = renderToStaticMarkup(<Figure doc={{ ...doc, caption: richCaption }} />)
    expect(html).toContain('<img alt="A chart"')
    expect(html).not.toContain('figcaption')
  })
  it('prints a string caption, the typed one first', () => {
    expect(renderToStaticMarkup(<Figure doc={{ ...doc, caption: 'From the document' }} />)).toContain(
      '<figcaption>From the document</figcaption>',
    )
    expect(renderToStaticMarkup(<Figure caption="Typed" doc={{ ...doc, caption: 'From the document' }} />)).toContain(
      '<figcaption>Typed</figcaption>',
    )
  })
  it('renders nothing for a missing document, no URL or a document that is not an image', () => {
    expect(renderToStaticMarkup(<Figure doc={null} />)).toBe('')
    expect(renderToStaticMarkup(<Figure doc={{ ...doc, url: null }} />)).toBe('')
    expect(renderToStaticMarkup(<Figure doc={{ ...doc, mimeType: 'application/pdf' }} />)).toBe('')
  })
  it('the mediaBlock renderer draws a populated upload and nothing for a bare id', () => {
    expect(renderToStaticMarkup(<MediaBlockView media={doc} />)).toContain('class="ed-figure ed-wide"')
    expect(renderToStaticMarkup(<MediaBlockView media={7} />)).toBe('')
  })
})
