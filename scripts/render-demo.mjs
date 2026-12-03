// Renders examples/demo-post.md to one self-contained HTML page (the bundled stylesheet inlined), the source of the
// screenshots in docs/assets/. Run after `pnpm build`:  node scripts/render-demo.mjs out.html
// The markdown goes through the real lane (a Payload on a temp SQLite file, the MCP request shape), and the stored
// Lexical body is drawn by the package's own components.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { StatsHeroBand } from 'ox-payload-editorial/blocks'
import { Contents, FaqJsonLd, PostBody, postOutline, Sources } from 'ox-payload-editorial/body'
import { editorialPlugin } from 'ox-payload-editorial/plugin'
import { buildConfig, getPayload } from 'payload'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const out = process.argv[2]
if (!out) {
  console.error('usage: node scripts/render-demo.mjs OUT.html')
  process.exit(2)
}

const dir = mkdtempSync(path.join(tmpdir(), 'ed-demo-'))
const open = { create: () => true, read: () => true, readVersions: () => true, update: () => true }
const config = await buildConfig({
  collections: [
    { slug: 'media', access: open, fields: [{ name: 'alt', type: 'text' }], upload: { staticDir: path.join(dir, 'media') } },
    { slug: 'posts', access: open, fields: [{ name: 'title', type: 'text' }], versions: { drafts: true } },
  ],
  db: sqliteAdapter({ client: { url: `file:${path.join(dir, 'demo.db')}` } }),
  editor: lexicalEditor(),
  plugins: [editorialPlugin({ collections: { posts: {} } })],
  secret: 'demo',
  typescript: { autoGenerate: false },
})
const payload = await getPayload({ config })
const markdown = readFileSync(new URL('../examples/demo-post.md', import.meta.url), 'utf8')
const post = await payload.create({
  collection: 'posts',
  data: { markdown, title: 'Demo' },
  draft: true,
  req: { payloadAPI: 'MCP' },
})
const outline = postOutline(post.content.root, 'example.com')

const page = h(
  'article',
  { className: 'post' },
  h('h1', null, 'A read-through cache for the product catalogue'),
  h(FaqJsonLd, { id: '#faq', items: outline.faq }),
  h(StatsHeroBand, { content: outline.hoisted?.fields?.content, sections: outline.sections }),
  h(Contents, { toc: outline.toc }),
  h(PostBody, { nodes: outline.nodes, sections: outline.sections }),
  h(Sources, { sources: outline.sources }),
)
const css = readFileSync(new URL('../dist/styles.css', import.meta.url), 'utf8')
const tokens = readFileSync(new URL('../examples/tokens.css', import.meta.url), 'utf8')
writeFileSync(
  out,
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>demo</title><style>${css}${tokens}body{margin:0;background:#fff}.post{max-width:46rem;margin:0 auto;padding:48px 24px}h1{font:700 2.25rem/1.15 var(--ed-display)}</style>` +
    `<body>${renderToStaticMarkup(page)}</body></html>`,
)
console.log(`wrote ${out}`)
await payload.destroy()
