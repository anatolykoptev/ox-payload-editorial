import React from 'react'

import { type PNode, type Section, statItems, statSource } from '../rules/postRules.js'
import { figureFit, figureStyle } from './figure.js'
import { Inline, type InternalHref } from './Inline.js'

const HEDGE = /^(about|roughly|near|under|over) /

/** A value like `about 4,450` or `177 vs 285`: the hedge word and the `vs` are small and muted. */
const StatValueText = ({ value }: { value: string }) => {
  const hedge = HEDGE.exec(value)
  const rest = hedge ? value.slice(hedge[0].length) : value
  const parts = rest.split(' vs ')
  return (
    <>
      {hedge && <i className="ed-pre">{hedge[1]}</i>}
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 && <i>vs</i>}
          {p}
        </React.Fragment>
      ))}
    </>
  )
}

const StatValue = ({ value }: { value: string }) => (
  <span className="ed-stat-value">
    <StatValueText value={value} />
  </span>
)

const ArrowDown = () => (
  <svg
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.5"
    viewBox="0 0 16 16"
  >
    <path d="M8 3v10M4 9l4 4 4-4" />
  </svg>
)

type Props = {
  className?: string
  content?: { root?: PNode } | null
  internalHref?: InternalHref
  /** The body's sections: each stat links to the first one that holds all its figures. */
  sections: Section[]
}

export const StatsBlock: React.FC<Props> = ({ className, content, internalHref, sections }) => {
  const items = statItems(content?.root?.children?.[0])
  if (!items?.length) return null
  return (
    <ul className={['ed-stats', className].filter(Boolean).join(' ')} data-count={items.length}>
      {items.map((item, i) => {
        const src = statSource(item.value, sections)
        return (
          <li key={i}>
            <StatValue value={item.value} />
            <span className="ed-stat-label">
              <Inline internalHref={internalHref} nodes={item.label} parent={{ type: 'paragraph' }} />
            </span>
            {src && (
              <a className="ed-stat-src" href={`#${src.id}`}>
                <ArrowDown />
                <span>{src.title}</span>
              </a>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** A figure of this many characters or fewer sets at its cap (208px) and fills the cell's height, so its label can sit at the foot; a longer one is smaller and its label stays right under it. */
const BAND_FOOT_MAX_CH = 5

type Item = NonNullable<ReturnType<typeof statItems>>[number]

const Source = ({ section }: { section: Section | null }) =>
  section && (
    <a className="ed-stat-src" href={`#${section.id}`}>
      <ArrowDown />
      <span>{section.title}</span>
    </a>
  )

/**
 * The hero figure band: a post with no picture opens on its first stat, set as the headline
 * number, with the others beside it. The figure is sized by `figureFit`
 * (`figureFit`, `--ed-ch`; the cell is a size container, `styles.css`), so it
 * cannot leave its cell at any width. No motion and no counter: the number is ink on paper.
 *
 * One source link per destination: a stat whose evidence is a section an earlier stat already
 * links to prints no link of its own, so a band of three stats proved by one table shows one
 * "Benchmarks" link, not three. `data-side` is the count of side stats; the stylesheet lays the
 * band out by it (none: the main cell alone, 3: a full-width main cell over a ruled row).
 */
export const StatsHeroBand: React.FC<Props> = ({ content, internalHref, sections }) => {
  const [first, ...rest] = statItems(content?.root?.children?.[0]) ?? []
  if (!first) return null
  const fit = figureFit(first.value)
  const linked = new Set<string>()
  const source = (item: Item): Section | null => {
    const src = statSource(item.value, sections)
    if (!src || linked.has(src.id)) return null
    linked.add(src.id)
    return src
  }
  const mainSource = source(first)
  return (
    <div aria-label="Key figures" className="ed-band" data-side={rest.length} role="group">
      <div className={['ed-band-main', fit.ch <= BAND_FOOT_MAX_CH ? 'ed-band-main--foot' : ''].filter(Boolean).join(' ')}>
        <span
          className={['ed-stat-value', 'ed-band-fig', fit.long ? 'ed-band-fig--long' : ''].filter(Boolean).join(' ')}
          style={figureStyle(fit)}
        >
          <StatValueText value={first.value} />
        </span>
        <div className="ed-band-foot">
          <span className="ed-band-label">
            <Inline internalHref={internalHref} nodes={first.label} parent={{ type: 'paragraph' }} />
          </span>
          <Source section={mainSource} />
        </div>
      </div>
      {rest.length > 0 && (
        <ul className="ed-band-side">
          {rest.map((item, i) => (
            <li key={i}>
              <StatValue value={item.value} />
              <span className="ed-stat-label">
                <Inline internalHref={internalHref} nodes={item.label} parent={{ type: 'paragraph' }} />
              </span>
              <Source section={source(item)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
