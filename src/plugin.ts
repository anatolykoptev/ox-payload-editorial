import {
  BlocksFeature,
  FixedToolbarFeature,
  HeadingFeature,
  HorizontalRuleFeature,
  InlineToolbarFeature,
  lexicalEditor,
  UploadFeature,
} from '@payloadcms/richtext-lexical'
import type { CollectionConfig, CollectionSlug, Config, Field, Plugin } from 'payload'
import { postBodyValidate } from './blocks/bodyValidate.js'
import { Callout } from './blocks/callout.js'
import { Code } from './blocks/code.js'
import { DataTable } from './blocks/dataTable.js'
import { MediaBlock } from './blocks/mediaBlock.js'
import { Stats } from './blocks/stats.js'
import { TableFeature } from './compat/tableFeature.js'
import { markdownCompanion } from './markdown/markdownCompanion.js'
import { mediaUploadMarkdownFeature } from './markdown/mediaUpload.js'

const EDITORIAL_BODY = 'oxEditorialBody'

/** The blocks the editorial body registers, in the order the admin lists them. */
export const EDITORIAL_BLOCKS = [Code, MediaBlock, Callout, Stats, DataTable]

/**
 * The body's rich-text field: the editorial blocks, GFM tables, h2/h3 only (h1 is the title), the `![alt](media:ID
 * "Caption")` upload and the toolbars. `validate` is the publish gate (real prose, every stat findable in the body);
 * it is not `required: true`, which would land in the MCP create tool's input schema as a required `content` an agent
 * writing markdown cannot satisfy. Drafts skip validation; publishing still needs real prose.
 */
export const editorialBodyField = (name = 'content'): Field => ({
  name,
  type: 'richText',
  editor: lexicalEditor({
    features: ({ rootFeatures }) => [
      ...rootFeatures,
      HeadingFeature({ enabledHeadingSizes: ['h2', 'h3'] }),
      TableFeature(),
      BlocksFeature({ blocks: EDITORIAL_BLOCKS }),
      UploadFeature({
        collections: {
          media: {
            fields: [
              { name: 'alt', type: 'text' },
              { name: 'caption', type: 'text' },
            ],
          },
        },
      }),
      mediaUploadMarkdownFeature(),
      FixedToolbarFeature(),
      InlineToolbarFeature(),
      HorizontalRuleFeature(),
    ],
  }),
  // Marks the field as built by this package: `editorialPlugin` knows its editor has what the companion needs.
  custom: { [EDITORIAL_BODY]: true },
  label: false,
  validate: postBodyValidate,
})

/** The editor's choice of further reading: other documents of the same collection, in order (`relatedReads` shows the first three). */
export const relatedPostsField = (collection: CollectionSlug, name = 'relatedPosts'): Field => ({
  name,
  type: 'relationship',
  admin: { position: 'sidebar' },
  filterOptions: ({ id }) => ({ id: { not_in: [id] } }),
  hasMany: true,
  relationTo: collection,
})

/**
 * Every named field a document of this collection carries at its top level, looking through the layout fields that
 * add no nesting (unnamed tabs, rows, collapsibles, unnamed groups): a site that keeps its body inside a tab has it.
 */
export const topLevelFields = (fields: Field[]): Map<string, Field> => {
  const found = new Map<string, Field>()
  const walk = (list: Field[]) => {
    for (const f of list) {
      if (f.type === 'tabs') {
        for (const tab of f.tabs) {
          if ('name' in tab && tab.name) found.set(tab.name, f)
          else walk(tab.fields)
        }
      } else if (f.type === 'row' || f.type === 'collapsible' || (f.type === 'group' && !('name' in f && f.name))) walk(f.fields)
      else if ('name' in f && f.name) found.set(f.name, f)
    }
  }
  walk(fields)
  return found
}

export const topLevelNames = (fields: Field[]): Set<string> => new Set(topLevelFields(fields).keys())

export type EditorialCollectionOptions = {
  /** The rich-text field holding the body. Default `content`. */
  body?: string
  /** The markdown companion field. Default `markdown`. */
  markdown?: string
  /**
   * The collection already has the body field and it was not built by `editorialBodyField`: the plugin cannot see an
   * editor's features at config time, so it refuses (naming the collection and the field) rather than attach a markdown
   * companion to an editor without the table feature and the editorial blocks, where a GFM table would silently become a
   * paragraph of pipes. Set this to `true` only when that editor has both; or build the field with `editorialBodyField`.
   */
  acceptExistingBody?: boolean
  /** Add the related-reads relationship under this name (default off). */
  related?: string | false
}

/**
 * What a collection needs for the editorial lane: the body field, its markdown companion and, on request, the
 * related-reads field. For a site that wants to place them itself (in a tab, after its own fields).
 */
export const editorialFields = (collection: CollectionSlug, opts: EditorialCollectionOptions = {}): Field[] => {
  const body = opts.body ?? 'content'
  return [
    editorialBodyField(body),
    markdownCompanion(body, collection, opts.markdown ?? 'markdown'),
    ...(opts.related ? [relatedPostsField(collection, opts.related)] : []),
  ]
}

/**
 * A Payload plugin that appends `editorialFields` to the named collections, skipping any field the collection
 * already has, in a tab or a row too (a site that placed one itself keeps its placement):
 *
 *     plugins: [editorialPlugin({ collections: { posts: { related: 'relatedPosts' } } })]
 */
export const editorialPlugin =
  (options: { collections: Partial<Record<CollectionSlug, EditorialCollectionOptions>> }): Plugin =>
  (config: Config): Config => ({
    ...config,
    collections: (config.collections ?? []).map((collection: CollectionConfig) => {
      const opts = options.collections[collection.slug as CollectionSlug]
      if (!opts) return collection
      const existing = topLevelFields(collection.fields)
      const present = new Set(existing.keys())
      const body = opts.body ?? 'content'
      const companion = opts.markdown ?? 'markdown'
      const bodyField = existing.get(body)
      if (
        bodyField &&
        !present.has(companion) &&
        !opts.acceptExistingBody &&
        !('custom' in bodyField && (bodyField.custom as Record<string, unknown> | undefined)?.[EDITORIAL_BODY])
      ) {
        throw new Error(
          `editorialPlugin: collection "${collection.slug}" already has a field "${body}" that was not built by editorialBodyField(); the plugin cannot verify its editor has the table feature and the Callout, Stats, DataTable and Code blocks the "${companion}" companion needs. Build it with editorialBodyField("${body}"), or pass acceptExistingBody: true if that editor has them.`,
        )
      }
      const add = editorialFields(collection.slug as CollectionSlug, opts).filter((f) => !('name' in f && f.name && present.has(f.name)))
      return { ...collection, fields: [...collection.fields, ...add] }
    }),
  })
