import type React from 'react'

export type FaqEntry = { answer: string; question: string }

/**
 * The ONE `FAQPage` structured-data emitter: the body's FAQ section (`postOutline(...).faq`, only when the rule
 * produced at least two items) as a schema.org node. Returns null below two entries, so a caller can spread it into
 * a `@graph` (`...(faqPageLd(items, `${url}#faq`) ? [node] : [])`) or render `FaqJsonLd`.
 */
export const faqPageLd = (items: FaqEntry[], id?: string): Record<string, unknown> | null =>
  items.length < 2
    ? null
    : {
        ...(id ? { '@id': id } : {}),
        '@type': 'FAQPage',
        mainEntity: items.map((item) => ({
          '@type': 'Question',
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
          name: item.question,
        })),
      }

/** `<`, `>` and `&` as unicode escapes: an answer holding `</script>` cannot close the tag it is printed in. */
export const jsonLdString = (value: unknown): string =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')

/** The `FAQPage` node in its own `<script type="application/ld+json">`; nothing below two entries. */
export const FaqJsonLd: React.FC<{ id?: string; items: FaqEntry[] }> = ({ id, items }) => {
  const node = faqPageLd(items, id)
  if (!node) return null
  const html = { __html: jsonLdString({ '@context': 'https://schema.org', ...node }) }
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the one JSON-LD script; jsonLdString escapes `<`, `>` and `&`
  return <script dangerouslySetInnerHTML={html} type="application/ld+json" />
}
