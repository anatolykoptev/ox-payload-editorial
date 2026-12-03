import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { FaqJsonLd, faqPageLd, jsonLdString } from '../src/components/FaqJsonLd.js'
import { type PNode, postOutline } from '../src/rules/postRules.js'

const t = (text: string, format = 0): PNode => ({ format, text, type: 'text' })
const p = (...children: PNode[]): PNode => ({ children, type: 'paragraph' })
const h2 = (s: string): PNode => ({ children: [t(s)], tag: 'h2', type: 'heading' })
const body = (...nodes: PNode[]): PNode => ({ children: nodes, type: 'root' })

describe('the one FAQPage emitter', () => {
  const faq = [h2('FAQ'), p(t('Why?', 1)), p(t('Because.')), p(t('How?', 1)), p(t('Like this.'))]
  // Mutation: lower the `items.length < 2` guard in `faqPageLd`.
  it('emits a schema.org FAQPage from the body FAQ, and nothing below two questions', () => {
    const items = postOutline(body(p(t('Lead.')), ...faq), 'site.test').faq
    expect(faqPageLd(items, 'https://example.test/p#faq')).toEqual({
      '@id': 'https://example.test/p#faq',
      '@type': 'FAQPage',
      mainEntity: [
        { '@type': 'Question', acceptedAnswer: { '@type': 'Answer', text: 'Because.' }, name: 'Why?' },
        { '@type': 'Question', acceptedAnswer: { '@type': 'Answer', text: 'Like this.' }, name: 'How?' },
      ],
    })
    expect(postOutline(body(p(t('Lead.')), h2('FAQ'), p(t('Why?', 1)), p(t('Because.'))), 'site.test').faq).toEqual([])
    expect(faqPageLd([{ answer: 'a', question: 'q' }])).toBeNull()
    expect(renderToStaticMarkup(<FaqJsonLd items={[]} />)).toBe('')
  })
  // Mutation: print `JSON.stringify` unescaped in `jsonLdString`.
  it('an answer holding </script> cannot close the tag it is printed in', () => {
    const html = renderToStaticMarkup(
      <FaqJsonLd
        items={[
          { answer: 'Never write </script><script>alert(1)</script> & co.', question: 'Is it safe?' },
          { answer: 'Yes.', question: 'Really?' },
        ]}
      />,
    )
    expect(html.startsWith('<script type="application/ld+json">')).toBe(true)
    expect(html.match(/<\/script>/g)).toHaveLength(1)
    const json = html.replace('<script type="application/ld+json">', '').replace('</script>', '')
    expect(JSON.parse(json).mainEntity[0].acceptedAnswer.text).toBe('Never write </script><script>alert(1)</script> & co.')
    expect(jsonLdString({ a: '<>&' })).toBe('{"a":"\\u003c\\u003e\\u0026"}')
  })
})
