import {
  convertLexicalToMarkdown,
  convertMarkdownToLexical,
  type DefaultTypedEditorState,
  editorConfigFactory,
} from '@payloadcms/richtext-lexical'
import type { CollectionSlug, Field, FlattenedField, PayloadRequest, RichTextField } from 'payload'
import { APIError } from 'payload'

import { DATA_TABLE_NAMES } from '../registry.js'
import { blockUnsafe, directiveLikeParagraph, postBlockProblem, tableProblem } from '../rules/postBlocks.js'
import type { PNode } from '../rules/postRules.js'
import { hasFenceLine } from './codeMarkdown.js'
import { fenceStep, spaceDirectives } from './directive.js'
import { assertFencesBalanced, assertUploadNodes } from './mediaUpload.js'
import { firstDifference } from './semantic.js'

/**
 * A `markdown` companion for one richText field, so an agent writes and reads prose as markdown
 * while Lexical stays the stored shape (the frontend, the admin and the versions all read it).
 *
 * - write: a non-empty `markdown` is converted with the target field's own editor config (its
 *   enabled features decide which nodes exist) and replaces the richText value. If the same
 *   request also sends the richText itself, the richText wins and `markdown` is ignored;
 * - the value is never stored: `beforeValidate` consumes it and `beforeChange` drops any leftover, so the column stays null;
 * - read: for an MCP request only, `afterRead` returns the richText as markdown.
 *
 * Markdown cannot carry everything Lexical can: blocks other than Code, Callout, Stats and
 * DataTable (Banner, MediaBlock, link cards), non-media uploads and relationship nodes have no
 * markdown form, and an internal link exports as
 * `[text]()`. A round trip through markdown would silently delete them. So a document that holds
 * such a node has no `markdown` on read (null) and refuses a `markdown` write; edit its richText
 * instead. The same goes for formatting markdown has no syntax for here: underline, a new-tab
 * link, indent, alignment. A `code` block is the one exception: it round-trips as a fenced code
 * block (`./codeMarkdown`) — unless its own text would read as a fence to the
 * parser (`hasFenceLine`), which is refused the same way. Callout, Stats and DataTable are `:::`
 * directives (`./directive`), tables are GFM, a media upload is
 * `![alt](media:ID "Caption")`; the rules that keep each of them round-trippable live in
 * `rules/postBlocks`, and SYNTAX.md is the authoring reference.
 *
 * One collection can carry several (one per richText field): pass a distinct `name` for each.
 *
 * Not `virtual`: the MCP plugin strips virtual fields from its write input and its tool schema,
 * which would hide the field from the one client it exists for. Not in the admin form either
 * (`disabled`): a form that loaded a stale `markdown` would send it back on save and overwrite
 * what an editor typed in the Lexical field.
 */

type Node = {
  children?: Node[]
  fields?: {
    alt?: unknown
    blockType?: string
    caption?: unknown
    code?: string
    content?: { root?: Node }
    linkType?: string
    newTab?: boolean
    title?: unknown
    variant?: string
  }
  format?: number | string
  indent?: number
  relationTo?: string
  type?: string
  value?: unknown
}

/** Blocks with a `:::` directive form; their `content` is a nested editor state. */
const DIRECTIVE_BLOCKS = new Set(['callout', 'stats', 'dataTable'])

/** The node types markdown can say. Anything else (upload, relationship, other blocks, …) cannot. */
const REPRESENTABLE = new Set([
  'heading',
  'horizontalrule',
  'linebreak',
  'list',
  'listitem',
  'paragraph',
  'quote',
  'root',
  'tab',
  'table',
  'tablecell',
  'tablerow',
  'text',
  'upload',
])

/** Text format bits markdown says: bold (1), italic (2) and inline code (16). Underline (8), … it does not. */
const MARKDOWN_TEXT_FORMAT = 0b10011

/**
 * Whether every node under `node` survives a trip through markdown. Types are not enough: the
 * attributes have to survive too, and these do not: an underline, a link that opens in a new
 * tab, an indented or aligned paragraph, a checklist. Each would come back plain.
 */
export const isMarkdownSafe = (node: Node | undefined | null, nested = false): boolean => {
  if (!node) return true
  if (node.type === 'link') {
    if (node.fields?.linkType === 'internal' || node.fields?.newTab) return false
  } else if (node.type === 'block') {
    const blockType = node.fields?.blockType ?? ''
    if (nested) return false // directives do not nest
    if (DIRECTIVE_BLOCKS.has(blockType)) {
      // The nested editor state is a tree of its own: an underline or internal link in it would
      // pass an outer walk (which sees only `children`) and vanish on export.
      if (blockUnsafe(node.fields) !== null || !isMarkdownSafe(node.fields?.content?.root, true)) return false
      return true
    }
    // A code block is representable (fenced code); every other block type is not — and a code
    // block is not either when its own text would parse back as a fence: export emits it
    // verbatim between fences, so a line that opens or closes like one would split the block.
    // A line that is exactly `:::` inside it is fine: `spaceDirectives` skips fences.
    if (blockType !== 'code' || hasFenceLine(node.fields?.code ?? '')) return false
  } else if (node.type === 'upload') {
    // A media image with alt text: the caption rides in a quoted title, so it cannot hold a quote.
    const { alt, caption } = node.fields ?? {}
    if (node.relationTo !== 'media' || typeof alt !== 'string' || !alt.trim() || /[\n\r]/.test(alt)) return false
    if (caption != null && (typeof caption !== 'string' || /["\n\r]/.test(caption))) return false
  } else if (node.type === 'table') {
    if (tableProblem(node as PNode) !== null) return false
  } else if (node.type === 'paragraph') {
    // A line opening with `:::` would re-import as a directive.
    if (directiveLikeParagraph(node as PNode) !== null) return false
  } else if (node.type && !REPRESENTABLE.has(node.type)) {
    return false
  }
  if (node.type === 'text') {
    if (typeof node.format === 'number' && (node.format & ~MARKDOWN_TEXT_FORMAT) !== 0) return false
  } else {
    // An element: `format` is its alignment ('' or 'left' is none), `indent` its indent level.
    if (typeof node.format === 'string' && node.format !== '' && node.format !== 'left' && node.format !== 'start') return false
    if (typeof node.indent === 'number' && node.indent > 0) return false
  }
  if ((node as { listType?: string }).listType === 'check') return false
  return (node.children ?? []).every((child) => isMarkdownSafe(child, nested))
}

/**
 * THE markdown importer: the one place that preprocesses markdown and converts it with the target field's own editor
 * config. The write hook stores what it returns and `exportMarkdown` compares against it, so the guard can never judge a
 * text under different parsing rules than the write: CRLF folded, fences checked balanced, blank lines put around `:::`
 * (without them Lexical joins the opener, the body and the closer into one paragraph and no block is created).
 */
/**
 * GFM treats whitespace beside a cell's pipes as insignificant, but the Lexical transformer keeps it as text (`| A |`
 * imports as " A ", `| **A** |` as " ", bold "A", " "). The padding is consumed in the SOURCE, at the pipe boundaries only:
 * each run of consecutive `|` lines (outside code fences) is classified by position first (header, delimiter, data rows), and
 * only the spaces and tabs between a pipe and the cell's first or last character are removed, never a character inside the
 * cell's own syntax (`` `A` `` keeps its space, `**A**` stays one bold run). `|  --  |` is a data row, exactly as the
 * transformer reads it without this step; only the delimiter row (position 2, every cell `:?-+:?`) is left untouched.
 * A stored cell with edge whitespace therefore never equals its re-import and the comparator refuses it.
 */
/** The installed transformer's own row and divider rules (`experimental_table/markdownTransformer`): a test pins them to the installed source. */
export const TABLE_ROW = /^\|(.+)\|\s?$/
export const TABLE_DIVIDER = /^(\| ?:?-*:? ?)+\|\s?$/

/** How the transformer reads a line: not a row, a divider (no cells), or a row of cells (header or data). */
export const tableLineClass = (line: string): 'none' | 'divider' | 'row' =>
  !TABLE_ROW.test(line) ? 'none' : TABLE_DIVIDER.test(line) ? 'divider' : 'row'

const consumeCellPadding = (markdown: string): string => {
  let fenced = false
  return markdown
    .split('\n')
    .map((line) => {
      const step = fenceStep(line, fenced)
      fenced = step.fenced
      if (step.inFence || fenced) return line
      // Spaces or tabs after the final pipe are not part of any cell (the transformer's row rule allows one trailing character
      // only, so `| z |  ` would end the table and turn the rest into prose): drop them before classifying.
      const base = line.replace(/[ \t]+$/, '')
      if (tableLineClass(base) !== 'row') return line
      const cells = base.slice(1, -1).split('|')
      const trimmed = `|${cells.map((c) => c.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '')).join('|')}|`
      // Trimming must not change how the transformer reads the line: `|  --  |` would become a divider and lose its row,
      // `|   |` would become `||` and stop being a row. In those cases the (trailing-trimmed) original line stays.
      return tableLineClass(trimmed) === 'row' ? trimmed : base
    })
    .join('\n')
}

const importMarkdown = (field: RichTextField & FlattenedField, markdown: string) => {
  // \r\n survives split('\n') as a stray \r on every line: a CRLF fence would store a leading blank line and a trailing \r.
  const source = markdown.replace(/\r\n/g, '\n')
  assertFencesBalanced(source)
  return convertMarkdownToLexical({
    editorConfig: editorConfigFactory.fromField({ field }),
    markdown: consumeCellPadding(spaceDirectives(source, DATA_TABLE_NAMES)),
  })
}

/**
 * The markdown of a stored body, or null when markdown cannot carry it LOSSLESSLY: a node it has no form for
 * (`isMarkdownSafe`), or text that would read as markdown syntax once exported (a literal `---` paragraph becomes a
 * rule, literal `[x](url)` text becomes a link). The export is re-imported with the same editor and preprocessing as a
 * write, and the result must hold the same content as the stored tree; anything else is null, never a lossy text.
 */
export const exportMarkdown = (
  field: RichTextField & FlattenedField,
  value: DefaultTypedEditorState | null | undefined,
): { markdown: string } | { path: string } => {
  if (!value?.root) return { path: '$' }
  if (!isMarkdownSafe(value.root as Node)) return { path: 'a node markdown has no form for' }
  const editorConfig = editorConfigFactory.fromField({ field })
  const markdown = convertLexicalToMarkdown({ data: value, editorConfig })
  try {
    // The FIRST differing JSON path (never content) names where the trip would change the body.
    const path = firstDifference(editorConfig, value.root, importMarkdown(field, markdown).root)
    return path === null ? { markdown } : { path }
  } catch {
    return { path: '$' }
  }
}

export const markdownCompanion = (target: string, collection: CollectionSlug, name = 'markdown'): Field => {
  const richTextField = (req: PayloadRequest) =>
    req.payload.collections[collection]?.config.flattenedFields.find(
      (f: FlattenedField): f is RichTextField & FlattenedField => f.name === target && f.type === 'richText',
    )

  return {
    name,
    type: 'textarea',
    admin: {
      description: `API only. Markdown for "${target}": send it to write, read it back. Never stored.`,
      disabled: true,
    },
    hooks: {
      afterRead: [
        ({ req, siblingData }) => {
          // MCP only: the conversion is not free and nothing else reads this field.
          if ((req.payloadAPI as string) !== 'MCP') return undefined
          const field = richTextField(req)
          const value = siblingData?.[target] as DefaultTypedEditorState | null | undefined
          // A read that did not select the richText (`select: { markdown: true }` without `content`)
          // has nothing to convert: the field is absent, not "cannot round-trip" (null). Returning undefined is
          // not enough: the column is nullable, the read selects it, and Payload keeps the `null` it read when a
          // hook returns undefined. Deleting it from the doc is what leaves the field out of the response.
          if (value === undefined) {
            delete siblingData?.[name]
            return undefined
          }
          if (!field) return null
          const out = exportMarkdown(field, value)
          if ('path' in out) {
            req.payload.logger.debug({ msg: 'markdown companion: body not offered as markdown', path: out.path })
            return null
          }
          return out.markdown
        },
      ],
      // beforeValidate, not beforeChange: by then Payload has merged the stored document into the
      // incoming data, so "did this request send the richText itself" can no longer be told.
      beforeValidate: [
        async ({ previousSiblingDoc, req, siblingData }) => {
          const markdown: unknown = siblingData?.[name]
          delete siblingData?.[name]
          if (typeof markdown !== 'string' || !markdown.trim()) return undefined
          // The richText sent in the same request wins.
          if (siblingData[target] != null) return undefined

          const field = richTextField(req)
          if (!field) return undefined
          const stored = previousSiblingDoc?.[target] as DefaultTypedEditorState | null | undefined
          const lossy = stored?.root ? exportMarkdown(field, stored) : null
          if (lossy && 'path' in lossy) {
            req.payload.logger.debug({ msg: 'markdown write refused: stored body is not lossless in markdown', path: lossy.path })
            throw new APIError(
              `This document has content that markdown cannot carry losslessly (blocks, images or internal links it has no form for, or text that would read as markdown syntax; first difference at \`${lossy.path}\`); edit \`${target}\` instead of sending \`${name}\`.`,
              400,
              undefined,
              true,
            )
          }
          const converted = importMarkdown(field, markdown)
          // Validated on the CONVERTED tree: that is what gets stored, so the check cannot
          // disagree with the importer.
          const problem = postBlockProblem(converted.root as PNode)
          if (problem) throw new APIError(problem, 400, undefined, true)
          await assertUploadNodes(converted.root as PNode, req)
          siblingData[target] = converted
          return undefined
        },
      ],
      // A stale `markdown` merged back in from the stored document must not be written.
      beforeChange: [
        ({ siblingData }) => {
          delete siblingData?.[name]
          return undefined
        },
      ],
    },
  }
}
