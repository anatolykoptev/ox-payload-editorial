import type React from 'react'

import { TOC_MIN } from '../rules/postRules.js'

export type TocEntry = { id: string; title: string }

/**
 * The contents list: one link per `##` section, from `TOC_MIN` sections up (one or two entries are not a map).
 * Server-rendered, so it works without script; `ContentsObserver` only marks the section in view.
 */
export const Contents: React.FC<{ label?: string; toc: TocEntry[] }> = ({ label = 'Contents', toc }) => {
  if (toc.length < TOC_MIN) return null
  return (
    <nav aria-labelledby="ed-toc-h" className="ed-toc">
      <h2 id="ed-toc-h">{label}</h2>
      <ol>
        {toc.map((s) => (
          <li key={s.id}>
            <a href={`#${s.id}`}>{s.title}</a>
          </li>
        ))}
      </ol>
    </nav>
  )
}
