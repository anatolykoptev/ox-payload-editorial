import crypto from 'node:crypto'
import { createServerFeature, UploadServerNode } from '@payloadcms/richtext-lexical'
import type { ElementTransformer } from '@payloadcms/richtext-lexical/lexical/markdown'
import { APIError, type PayloadRequest } from 'payload'

/**
 * `![alt text](media:<id> "Caption")` on its own line is the markdown form of an upload node
 * against the `media` collection; the title is optional. Alt and caption ride inside the node's
 * `fields` (declared on the UploadFeature in Posts), so the export reproduces the same line and a
 * markdown round trip loses nothing.
 *
 * `media` is the upload collection the lane knows, so relationTo is fixed here; a node naming another
 * collection falls through to the stock upload transformer instead.
 */

// Anchored to a whole line: a reference sharing its line with prose must never be swallowed
// into an upload node and lose the surrounding text; the lane rejects it instead.
const MEDIA_IMAGE = /^!\[((?:\\.|[^\]\n])*)\]\(media:(\d+)(?:[ \t]+"([^"\n]*)")?\)[ \t]*$/

const escapeAlt = (alt: string) => alt.replace(/\]/g, '\\]')
const unescapeAlt = (alt: string) => alt.replace(/\\\]/g, ']')

const mediaImageTransformer: ElementTransformer = {
  dependencies: [UploadServerNode],
  export: (node) => {
    if (!(node instanceof UploadServerNode)) return null
    const { fields, relationTo, value } = node.getData()
    if (relationTo !== 'media') return null
    const id = typeof value === 'object' ? (value as { id?: unknown })?.id : value
    const alt = typeof fields?.alt === 'string' ? escapeAlt(fields.alt) : ''
    const caption = typeof fields?.caption === 'string' && fields.caption ? ` "${fields.caption}"` : ''
    return `![${alt}](media:${id}${caption})`
  },
  regExp: MEDIA_IMAGE,
  replace: (parentNode, _children, match, isImport) => {
    if (!isImport) return false
    const node = new UploadServerNode({
      data: {
        fields: { alt: unescapeAlt(match[1] ?? ''), ...(match[3] ? { caption: match[3] } : {}) },
        // The internal id lexical upload nodes carry for sub-field editing, not the media id.
        id: crypto.randomBytes(12).toString('hex'),
        relationTo: 'media',
        value: Number(match[2]),
      },
    })
    parentNode.replace(node)
    return true
  },
  type: 'element',
}

/**
 * Registered before the stock UploadFeature's transformer, so a media upload exports in the
 * `![alt](media:id "Caption")` form instead of the stock `![media:id]()` placeholder (which has no
 * alt). The `upload` dependency is real: the transformer builds UploadServerNodes, and the loader
 * emits dependents before the features they depend on, which orders this one first.
 */
export const mediaUploadMarkdownFeature = createServerFeature({
  dependencies: ['upload'],
  feature: {
    markdownTransformers: [mediaImageTransformer],
  },
  key: 'mediaUploadMarkdown',
})

type TreeNode = {
  children?: TreeNode[]
  fields?: { alt?: unknown; caption?: unknown; url?: unknown }
  format?: number | string
  relationTo?: string
  text?: string
  type?: string
  value?: unknown
}

// What a failed import leaves behind as literal text: a media reference or a fence opener.
const LITERAL_MEDIA_REF = /!\[[^\]\n]*\]\(\s*media:|!\[media:/
const LITERAL_FENCE = /^\s*`{3}/
const INLINE_CODE = 16
const mediaIdIn = (text: string): string => /media:\s*([^\s)\]]*)/.exec(text)?.[1] || 'unknown'

/**
 * Fenced code the importer will read the way a person wrote it: every fence closes. An unclosed
 * fence is legal for the importer (it swallows the rest of the document into the code block) and
 * that is never what an agent meant.
 */
export const assertFencesBalanced = (markdown: string): void => {
  let open = false
  for (const line of markdown.split('\n')) {
    if (open) {
      // The importer's closer (Code `customEndRegex`) is any line ENDING in ```, not only a bare one.
      if (/```[ \t]*$/.test(line)) open = false
      continue
    }
    if (!/^[ \t]*```/.test(line)) continue
    if (!line.replace(/^[ \t]*```/, '').includes('```')) open = true
  }
  if (open) {
    throw new APIError('Unbalanced ``` fence: every opening fence needs a closing ``` at the end of a line.', 400, undefined, true)
  }
}

/**
 * Validates the CONVERTED tree, never the markdown text: the tree is what gets stored, so the check
 * cannot disagree with the importer. Every upload node must be a `media` upload carrying alt and the
 * id of a media document the key's user can read; anything the importer left as literal text (a
 * `media:` reference in a shape it did not understand, or a fence opener) is an error naming the id,
 * never a silently dropped image or a stray ``` paragraph. Inline-code text is exempt: it is
 * documentation of the syntax.
 */
export const assertUploadNodes = async (node: TreeNode, req: PayloadRequest): Promise<void> => {
  if (node.type === 'upload') {
    const id = typeof node.value === 'object' ? (node.value as { id?: unknown } | null)?.id : node.value
    if (node.relationTo !== 'media') {
      throw new APIError(`Only \`media\` uploads can ride the markdown lane; got ${node.relationTo}:${id}.`, 400, undefined, true)
    }
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) {
      throw new APIError(`Image media:${String(id)} is not a media document id.`, 400, undefined, true)
    }
    if (typeof node.fields?.alt !== 'string' || !node.fields.alt.trim()) {
      throw new APIError(`Image media:${id} needs alt text — use ![alt text](media:${id}).`, 400, undefined, true)
    }
    const found = await req.payload.findByID({ collection: 'media', depth: 0, id, overrideAccess: false, req }).catch(() => null)
    if (!found) throw new APIError(`Image media:${id} does not exist — upload it first.`, 400, undefined, true)
    // A figure is an <img>: a PDF or video id would store a node the page cannot draw.
    if (!(found as { mimeType?: null | string }).mimeType?.startsWith('image/')) {
      throw new APIError(
        `media:${id} is not an image (${(found as { mimeType?: string }).mimeType ?? 'unknown type'}); a figure needs an image.`,
        400,
        undefined,
        true,
      )
    }
  } else if (node.type === 'link' && typeof node.fields?.url === 'string' && /^\s*media:/i.test(node.fields.url)) {
    const id = mediaIdIn(node.fields.url)
    throw new APIError(`Image media:${id} is malformed — write exactly ![alt text](media:${id}) on its own line.`, 400, undefined, true)
  } else if (typeof node.text === 'string' && !(typeof node.format === 'number' && (node.format & INLINE_CODE) !== 0)) {
    if (LITERAL_MEDIA_REF.test(node.text)) {
      throw new APIError(
        `Image media:${mediaIdIn(node.text.slice(node.text.search(LITERAL_MEDIA_REF)))} is malformed or not alone on its line — write exactly ![alt text](media:ID) on its own line.`,
        400,
        undefined,
        true,
      )
    }
    if (LITERAL_FENCE.test(node.text)) {
      throw new APIError('A ``` fence did not become a code block; check it opens and closes on lines of their own.', 400, undefined, true)
    }
  }
  for (const child of node.children ?? []) await assertUploadNodes(child, req)
}
