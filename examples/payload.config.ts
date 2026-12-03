// A minimal Payload 3 or 4 config with the editorial lane on one collection. Swap the SQLite adapter for your own.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { editorialPlugin } from 'ox-payload-editorial/plugin'
import { buildConfig } from 'payload'

const dirname = path.dirname(fileURLToPath(import.meta.url))

export default buildConfig({
  secret: process.env.PAYLOAD_SECRET ?? 'change-me',
  db: sqliteAdapter({ client: { url: `file:${path.join(dirname, 'example.db')}` } }),
  editor: lexicalEditor(),
  collections: [
    // Posts hold the body. The plugin adds `content` (the editorial rich-text field), `markdown` (its API-only
    // companion) and `relatedPosts`; you declare the rest.
    {
      slug: 'posts',
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'slug', type: 'text', required: true, unique: true },
      ],
      // Payload 4 enforces access on Local API reads that omit `overrideAccess`; the post page below reads as the public.
      access: { read: () => true },
      versions: { drafts: true },
    },
    // Figures in a body (`![alt](media:ID "Caption")`) point at documents of this collection.
    {
      slug: 'media',
      access: { read: () => true },
      fields: [{ name: 'alt', type: 'text' }],
      upload: { staticDir: path.join(dirname, 'media') },
    },
  ],
  plugins: [editorialPlugin({ collections: { posts: { related: 'relatedPosts' } } })],
})
