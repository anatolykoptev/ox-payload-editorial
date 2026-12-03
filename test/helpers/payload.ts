import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { buildConfig, type CollectionConfig, getPayload, type Payload, type PayloadRequest } from 'payload'

import { editorialBodyField, editorialPlugin } from '../../src/plugin.js'

/** A tiny valid PNG: the media collection only needs a file to exist, the lane reads `mimeType`. */
/**
 * The installed Payload's major (3 or 4): the CI matrix runs this suite against both. Only the places where Payload 4's
 * markdown converter writes different (and still lossless) text than Payload 3's branch on it.
 */
export const payloadMajor = Number(
  (
    JSON.parse(readFileSync(new URL('../../node_modules/payload/package.json', import.meta.url), 'utf8')) as { version: string }
  ).version.split('.')[0],
)

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64')

/** A PDF stub: `media` accepts it, the markdown lane must refuse it as a figure. */
export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')

/** The `req` shape the MCP plugin gives a tool call: only `payloadAPI` matters to the markdown companion. */
export const mcpReq = { payloadAPI: 'MCP' } as unknown as PayloadRequest

/**
 * Payload 4 enforces access control on every Local API call that omits `overrideAccess` (Payload 3 bypassed it), so the
 * fixture collections say what the tests rely on: everything is open. One declaration serves both majors.
 */
const open = {
  create: () => true,
  delete: () => true,
  read: () => true,
  readVersions: () => true,
  update: () => true,
}

/** Collections as a site declares them: title only; the plugin adds the editorial fields, so the plugin is under test. */
const site: CollectionConfig[] = [
  { slug: 'media', access: open, fields: [{ name: 'alt', type: 'text' }], upload: { staticDir: 'media' } },
  // Drafts on, like a real post: a draft skips the publish gate, publishing runs it.
  {
    access: open,
    slug: 'posts',
    fields: [
      { name: 'title', type: 'text' },
      { name: 'slug', type: 'text' },
    ],
    versions: { drafts: true },
  },
  // A second richText field with its own markdown name (a product body: `body` + `bodyMarkdown`).
  { access: open, slug: 'notes', fields: [{ name: 'title', type: 'text' }], versions: { drafts: true } },
  // A site that keeps its body inside a tab and placed it itself: the plugin must not add a second `content`.
  {
    access: open,
    slug: 'articles',
    fields: [{ type: 'tabs', tabs: [{ label: 'Content', fields: [editorialBodyField('content')] }] }],
  },
]

/**
 * A real Payload (sqlite on a temp file) configured through `editorialPlugin`: the round trip runs through Payload's own
 * create / find, hooks included, not through a stub.
 */
export const bootPayload = async (): Promise<Payload> => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ox-editorial-'))
  const config = await buildConfig({
    collections: site.map((c) => (c.upload ? { ...c, upload: { staticDir: path.join(dir, 'media') } } : c)),
    db: sqliteAdapter({ client: { url: `file:${path.join(dir, 'test.db')}` } }),
    editor: lexicalEditor(),
    plugins: [
      editorialPlugin({
        collections: {
          articles: {},
          notes: { body: 'body', markdown: 'bodyMarkdown' },
          posts: { related: 'relatedPosts' },
        },
      }),
    ],
    secret: 'test-secret',
    typescript: { autoGenerate: false },
  })
  return getPayload({ config })
}
