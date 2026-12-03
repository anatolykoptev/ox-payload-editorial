import type React from 'react'

import type { RelatedRead } from '../relatedReads.js'

const DATE = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC', year: 'numeric' })

/** "Read next": equal cells on hairlines under an ink rule; no pictures, no cards. Nothing when there is nothing to read. */
export const RelatedReads: React.FC<{ label?: string; reads: RelatedRead[] }> = ({ label = 'Read next', reads }) => {
  if (!reads.length) return null
  return (
    <section aria-labelledby="ed-related-h" className="ed-related" data-count={reads.length}>
      <h2 id="ed-related-h">{label}</h2>
      <ul>
        {reads.map((r) => (
          <li key={r.href}>
            {r.kicker && <span className="ed-related-kicker">{r.kicker}</span>}
            <a className="ed-related-title" href={r.href}>
              {r.title}
            </a>
            {r.dek && <p className="ed-related-dek">{r.dek}</p>}
            <time className="ed-related-date" dateTime={r.date}>
              {DATE.format(new Date(r.date))}
            </time>
          </li>
        ))}
      </ul>
    </section>
  )
}
