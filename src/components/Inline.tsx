import type { SerializedLinkNode } from '@payloadcms/richtext-lexical'
import type { SerializedLexicalNode } from '@payloadcms/richtext-lexical/lexical'
import { convertLexicalNodesToJSX, defaultJSXConverters, LinkJSXConverter } from '@payloadcms/richtext-lexical/react'
import type React from 'react'

import type { PNode } from '../rules/postRules.js'

/** Where an internal link (a document picked in the admin) points: the site owns its URL scheme. */
export type InternalHref = (collection: string, slug: string) => string

/** `/<collection>/<slug>`: the fallback when the site passes no `internalHref`. */
export const defaultInternalHref: InternalHref = (collection, slug) => `/${collection}/${slug}`

const converters = (internalHref: InternalHref) => {
  const internalDocToHref = ({ linkNode }: { linkNode: SerializedLinkNode }) => {
    const { value, relationTo } = linkNode.fields.doc ?? {}
    if (!relationTo || typeof value !== 'object' || value === null) throw new Error('Expected a populated internal link')
    return internalHref(relationTo, String((value as { slug?: unknown }).slug))
  }
  return { ...defaultJSXConverters, ...LinkJSXConverter({ internalDocToHref }) }
}

/** Inline children (text with marks, links, line breaks) through the stock converters. */
export const Inline = ({
  internalHref = defaultInternalHref,
  nodes,
  parent,
}: {
  internalHref?: InternalHref
  nodes: PNode[]
  parent: PNode
}): React.ReactNode =>
  convertLexicalNodesToJSX({
    converters: converters(internalHref),
    nodes: nodes as unknown as SerializedLexicalNode[],
    parent: parent as unknown as SerializedLexicalNode,
  })
