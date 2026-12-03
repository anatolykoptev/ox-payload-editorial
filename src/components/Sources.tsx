import type React from 'react'

import { SOURCES_MIN, type SourceLink } from '../rules/postRules.js'

/** The body's external links, once each in reading order (`collectSources`), shown from `SOURCES_MIN` links up. */
export const Sources: React.FC<{ label?: string; sources: SourceLink[] }> = ({ label = 'Sources', sources }) => {
  if (sources.length < SOURCES_MIN) return null
  return (
    <section aria-labelledby="ed-sources-h" className="ed-sources">
      <h2 id="ed-sources-h">{label}</h2>
      <ol>
        {sources.map((s) => (
          <li key={s.url}>
            <span>
              <a className="ed-text" href={s.url} rel="noopener noreferrer">
                {s.text}
              </a>
              <small>{s.host}</small>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
