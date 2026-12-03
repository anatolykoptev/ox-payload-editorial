import React from 'react'

import type { PostMedia } from '../media.js'
import {
  canCarryAside,
  endMarkAt,
  hasDropCap,
  isCallout,
  isFaqHeading,
  isH2,
  isLedger,
  ledgerKey,
  nodeText,
  type PNode,
  pullQuoteCaption,
  RESERVED_IDS,
  readFaq,
  type Section,
  sectionIds,
  slugify,
  uniqueId,
} from '../rules/postRules.js'
import { CalloutBlock, type CalloutVariant } from './Callout.js'
import { CodeBlock } from './Code.js'
import { DataTableBlock, type DataTableVariant, DataTableView } from './DataTable.js'
import { Inline, type InternalHref } from './Inline.js'
import { Figure, MediaBlockView, type MediaDoc } from './MediaBlock.js'
import { StatsBlock } from './Stats.js'

type Fields = Record<string, unknown>
type Media = Map<number | string, PostMedia>

/** Renders a block the editorial set does not know (the legacy Banner, a site's own): its `blockType` and fields. Null skips it. */
export type RenderOtherBlock = (blockType: string, fields: Record<string, unknown>, key: string) => React.ReactNode

type Ctx = {
  end: number
  ids: Map<PNode, string>
  internalHref?: InternalHref
  media: Media
  other?: RenderOtherBlock
  sections: Section[]
  used: Set<string>
}

const Children = ({ ctx, node }: { ctx: Ctx; node: PNode }) => (
  <Inline internalHref={ctx.internalHref} nodes={node.children ?? []} parent={node} />
)

const List = ({ ctx, node }: { ctx: Ctx; node: PNode }) => {
  const Tag = node.listType === 'number' ? 'ol' : 'ul'
  return (
    <Tag>
      {(node.children ?? []).map((li, i) => (
        <li key={i}>
          {/* A list item holds inline nodes, and a nested list as a child of its own. */}
          {groupItem(li, ctx)}
        </li>
      ))}
    </Tag>
  )
}

const groupItem = (li: PNode, ctx: Ctx): React.ReactNode[] => {
  const out: React.ReactNode[] = []
  let run: PNode[] = []
  const flush = () => {
    if (run.length) out.push(<Inline internalHref={ctx.internalHref} key={out.length} nodes={run} parent={li} />)
    run = []
  }
  for (const c of li.children ?? []) {
    if (c.type === 'list') {
      flush()
      out.push(<List ctx={ctx} key={out.length} node={c} />)
    } else run.push(c)
  }
  flush()
  return out
}

const Ledger = ({ ctx, node }: { ctx: Ctx; node: PNode }) => (
  <ul className="ed-ledger ed-wide">
    {(node.children ?? []).map((li, i) => (
      <li key={i}>
        <span className="ed-ledger-key">{ledgerKey(li)}</span>
        <div className="ed-ledger-body">
          <Inline
            internalHref={ctx.internalHref}
            nodes={(li.children ?? [])
              .slice(1)
              .map((c, j) => (j === 0 && c.type === 'text' ? { ...c, text: (c.text ?? '').trimStart() } : c))}
            parent={li}
          />
        </div>
      </li>
    ))}
  </ul>
)

const UploadFigure = ({ ctx, node }: { ctx: Ctx; node: PNode & { value?: unknown } }) => {
  // A populated document, or an id resolved by the page (published reads are depth 0).
  const doc = (typeof node.value === 'object' ? node.value : ctx.media.get(node.value as number)) as PostMedia | null | undefined
  const fields = (node.fields ?? {}) as { alt?: string; caption?: string }
  return <Figure alt={fields.alt} caption={fields.caption} className="ed-wide" doc={doc} />
}

/**
 * Renders the body's top-level nodes. One pass; the grouping rules (lead, ledger, FAQ, pull quote) live in
 * `rules/postRules` and are exact on purpose: they change how plain markdown looks.
 */
export function PostBody({
  internalHref,
  media = new Map(),
  nodes,
  renderOtherBlock,
  sections,
}: {
  internalHref?: InternalHref
  media?: Media
  nodes: PNode[]
  /** Draws a block outside the editorial set; without it such a block renders nothing. */
  renderOtherBlock?: RenderOtherBlock
  sections: Section[]
}) {
  const ids = new Map<PNode, string>()
  const headings = nodes.filter(isH2)
  sectionIds(headings.map(nodeText)).forEach((id, i) => {
    ids.set(headings[i] as PNode, id)
  })
  // Every id already taken (h2 ids, the shell's own): an h3 slug is deduplicated against them.
  const used = new Set<string>([...RESERVED_IDS, ...ids.values()])
  const end = endMarkAt(nodes)
  const ctx: Ctx = { end: end?.on === 'paragraph' ? end.at : -1, ids, internalHref, media, other: renderOtherBlock, sections, used }
  let markPending = end?.on === 'alone'

  const out: React.ReactNode[] = []
  let leadDone = false
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i] as PNode
    const key = i
    if (isFaqHeading(n)) {
      const faq = readFaq(nodes, i)
      if (faq.items.length) {
        out.push(
          <h2 id={ids.get(n)} key={key}>
            <span>
              <Children ctx={ctx} node={n} />
            </span>
          </h2>,
        )
        faq.preface.forEach((p, j) => {
          out.push(...renderOne(p, `${key}-p${j}`, ctx))
        })
        out.push(
          <div className="ed-faq ed-wide" key={`${key}-faq`}>
            {faq.items.map((item, j) => (
              <div className="ed-faq-item" key={j}>
                <h3 className="ed-faq-q">{item.question}</h3>
                <div className="ed-faq-a">{item.answer.flatMap((a, k) => renderOne(a, `${key}-${j}-${k}`, ctx))}</div>
              </div>
            ))}
          </div>,
        )
        i = faq.end - 1
        continue
      }
    }
    if (n.type === 'paragraph' && !leadDone) {
      leadDone = true
      if (nodeText(n).trim()) {
        const cls = ['ed-lead', hasDropCap(n) ? 'ed-drop' : '', i === ctx.end ? 'ed-end' : ''].filter(Boolean).join(' ')
        i = place(
          out,
          nodes,
          i,
          [
            <p className={cls} key={key}>
              <Children ctx={ctx} node={n} />
            </p>,
          ],
          ctx,
        )
        markPending = markPending && !aloneMark(out, end, i)
        continue
      }
    }
    if (n.type === 'quote') {
      const caption = pullQuoteCaption(nodes[i + 1])
      out.push(
        <figure className="ed-quote ed-wide" key={key}>
          <blockquote>
            <p>
              <Children ctx={ctx} node={n} />
            </p>
          </blockquote>
          {caption && (
            <figcaption>
              <Inline internalHref={internalHref} nodes={caption} parent={nodes[i + 1] as PNode} />
            </figcaption>
          )}
        </figure>,
      )
      if (caption) i += 1
      markPending = markPending && !aloneMark(out, end, i)
      continue
    }
    i = place(out, nodes, i, renderOne(n, String(key), ctx, i === ctx.end), ctx)
    markPending = markPending && !aloneMark(out, end, i)
  }
  return <div className="ed-body">{out}</div>
}

/**
 * Pushes the rendering of `nodes[i]`; when an `:::aside` comes right after a paragraph or a list, the two go into one
 * `ed-annotated` grid (the node in the text track, the aside in the margin; the DOM order is always the node, then its
 * aside). Returns the index of the last node consumed.
 */
const place = (out: React.ReactNode[], nodes: PNode[], i: number, rendered: React.ReactNode[], ctx: Ctx): number => {
  const aside = nodes[i + 1]
  if (!canCarryAside(nodes[i]) || !isCallout(aside, 'aside')) {
    out.push(...rendered)
    return i
  }
  out.push(
    <div className="ed-annotated ed-wide" key={`${i}-annotated`}>
      {rendered}
      {renderBlock(((aside as PNode).fields ?? {}) as Fields, `${i}-aside`, ctx)}
    </div>,
  )
  return i + 1
}

/** The end mark on a line of its own, after a body whose last block is not a paragraph. True once pushed. */
const aloneMark = (out: React.ReactNode[], end: ReturnType<typeof endMarkAt>, i: number): boolean => {
  if (end?.on !== 'alone' || i < end.at) return false
  out.push(<div aria-hidden="true" className="ed-end-alone" key="end-mark" />)
  return true
}

/** A node that stands alone: no grouping with its siblings. `mark` puts the end mark on a paragraph. */
const renderOne = (n: PNode, key: string, ctx: Ctx, mark = false): React.ReactNode[] => {
  switch (n.type) {
    case 'heading': {
      if (n.tag === 'h2') {
        return [
          <h2 id={ctx.ids.get(n)} key={key}>
            <span>
              <Children ctx={ctx} node={n} />
            </span>
          </h2>,
        ]
      }
      return [
        React.createElement(
          n.tag === 'h3' ? 'h3' : 'h4',
          { id: uniqueId(slugify(nodeText(n)), ctx.used), key },
          <Children ctx={ctx} node={n} />,
        ),
      ]
    }
    case 'paragraph':
      return [
        <p className={mark ? 'ed-end' : undefined} key={key}>
          <Children ctx={ctx} node={n} />
        </p>,
      ]
    case 'list':
      return [isLedger(n) ? <Ledger ctx={ctx} key={key} node={n} /> : <List ctx={ctx} key={key} node={n} />]
    case 'quote':
      // Inside an FAQ answer or a callout: a plain quote, not a pull quote.
      return [
        <blockquote key={key}>
          <Children ctx={ctx} node={n} />
        </blockquote>,
      ]
    case 'horizontalrule':
      return [<hr key={key} />]
    case 'table':
      return [<DataTableView internalHref={ctx.internalHref} key={key} table={n} variant="table" />]
    case 'upload':
      return [<UploadFigure ctx={ctx} key={key} node={n} />]
    case 'block':
      return [renderBlock((n.fields ?? {}) as Fields, key, ctx)]
    default:
      return [
        <p key={key}>
          <Children ctx={ctx} node={n} />
        </p>,
      ]
  }
}

const renderBlock = (f: Fields, key: string, ctx: Ctx): React.ReactNode => {
  const content = f.content as { root?: PNode } | undefined
  switch (f.blockType) {
    case 'callout':
      return (
        <CalloutBlock
          content={content}
          internalHref={ctx.internalHref}
          key={key}
          title={f.title as string}
          variant={f.variant as CalloutVariant}
        />
      )
    case 'stats':
      return <StatsBlock className="ed-wide" content={content} internalHref={ctx.internalHref} key={key} sections={ctx.sections} />
    case 'dataTable':
      return (
        <DataTableBlock
          content={content}
          internalHref={ctx.internalHref}
          key={key}
          title={f.title as string}
          variant={f.variant as DataTableVariant}
        />
      )
    case 'code':
      return <CodeBlock code={f.code as string} key={key} language={f.language as string} />
    case 'mediaBlock':
      return <MediaBlockView key={key} media={f.media as MediaDoc | number | string | null | undefined} />
    // Any other block (the legacy Banner, a site's own) is not part of the editorial set: the site renders it or it is skipped.
    default:
      return ctx.other?.(String(f.blockType), f, key) ?? null
  }
}
