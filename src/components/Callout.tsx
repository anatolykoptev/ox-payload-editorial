import type React from 'react'

import { CALLOUT_VARIANTS, type CalloutVariant } from '../registry.js'
import { nodeText, type PNode, stepItems } from '../rules/postRules.js'
import { Inline, type InternalHref } from './Inline.js'

export type { CalloutVariant }

type Props = { content?: { root?: PNode } | null; internalHref?: InternalHref; title?: string | null; variant?: CalloutVariant | null }

/** Paragraphs, lists, links, inline code and bold: the nested editor allows nothing else. */
const renderNodes = (nodes: PNode[], internalHref?: InternalHref) =>
  nodes.map((n, i) => {
    if (n.type === 'list') {
      const Tag = n.listType === 'number' ? 'ol' : 'ul'
      return (
        <Tag key={i}>
          {(n.children ?? []).map((li, j) => (
            <li key={j}>
              <Inline internalHref={internalHref} nodes={li.children ?? []} parent={li} />
            </li>
          ))}
        </Tag>
      )
    }
    return (
      <p key={i}>
        <Inline internalHref={internalHref} nodes={n.children ?? []} parent={n} />
      </p>
    )
  })

/**
 * `:::steps`: one real `<ol>` whose drawn ordinals are `aria-hidden` (the list's own order carries
 * the meaning). Numerals above one rule with a dot per station from 760px, a vertical track under it; all in CSS.
 */
const Steps = ({
  className,
  internalHref,
  root,
  title,
}: {
  className?: string
  internalHref?: InternalHref
  root: PNode
  title?: string
}) => {
  const items = stepItems(root.children?.[0])
  if (!items?.length) return null
  return (
    <figure className={['ed-steps-figure', 'ed-wide', className].filter(Boolean).join(' ')}>
      {title && <figcaption className="ed-caption">{title}</figcaption>}
      {/* biome-ignore lint/a11y/noRedundantRoles: list-style: none drops list semantics in Safari; the explicit role keeps them */}
      <ol className="ed-steps" role="list" style={{ '--ed-steps': items.length } as React.CSSProperties}>
        {items.map((item, i) => (
          <li key={i}>
            <span aria-hidden="true" className="ed-step-n">
              {i + 1}
            </span>
            <strong className="ed-step-name">{item.name}</strong>
            <span className="ed-step-text">
              <Inline internalHref={internalHref} nodes={item.rest} parent={{ type: 'paragraph' }} />
            </span>
          </li>
        ))}
      </ol>
    </figure>
  )
}

export const CalloutBlock: React.FC<Props & { className?: string }> = ({ className, content, internalHref, title, variant }) => {
  const kind: CalloutVariant = variant ?? CALLOUT_VARIANTS[0].name
  const root = content?.root
  if (!root || !nodeText(root).trim()) return null
  const label = title?.trim()
  if (kind === 'steps') return <Steps className={className} internalHref={internalHref} root={root} title={label} />
  // The article's own sentence, repeated: set large, no marks, and hidden from assistive tech because it duplicates body text.
  if (kind === 'pull') {
    const para = root.children?.[0]
    return (
      <figure aria-hidden="true" className={['ed-pull', 'ed-wide', className].filter(Boolean).join(' ')}>
        <blockquote>
          <p>
            <Inline internalHref={internalHref} nodes={para?.children ?? []} parent={para ?? { type: 'paragraph' }} />
          </p>
        </blockquote>
      </figure>
    )
  }
  const fallback = { aside: 'Side note', finding: 'Key finding', note: 'Note' }[kind as 'aside' | 'finding' | 'note']
  return (
    <aside aria-label={label || fallback} className={['ed-callout', `ed-${kind}`, className].filter(Boolean).join(' ')}>
      {label && <strong className="ed-callout-label">{label}</strong>}
      {renderNodes(root.children ?? [], internalHref)}
    </aside>
  )
}
