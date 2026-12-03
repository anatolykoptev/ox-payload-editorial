# Migration helper: `unpadLegacyTables`

Only for a site whose bodies were imported by an older markdown importer. That importer stored every table cell with one
padding space beside each pipe (`| A |` became the text `" A "`). Such a document reads `markdown: null`, because a
stored cell with edge whitespace cannot survive a markdown round trip. The current importer consumes that padding at the
pipe boundaries, so new writes are clean. Existing documents are migrated once, by explicit document id.

```ts
import { editorConfigFactory } from '@payloadcms/richtext-lexical'
import { normaliseTable, unpadLegacyTables } from 'ox-payload-editorial/markdown'

const field = payload.collections.posts.config.flattenedFields.find((f) => f.name === 'content')
const editorConfig = editorConfigFactory.fromField({ field })

const post = await payload.findByID({ collection: 'posts', id, draft: true })
// The paths of the tables to migrate, from your own census of the body: object keys and array indices.
const migrated = unpadLegacyTables(post.content, [['root', 'children', 4]], (table) => normaliseTable(editorConfig, table))
await payload.update({ collection: 'posts', id, data: { content: migrated }, draft: true })
```

What it does and does not do:

- It touches only the tables at the paths you name. Everything else in the document is returned byte for byte.
- A table is migrated only when **every** cell has exactly one space at both edges (the old importer's signature). A path
  that does not lead to such a table throws, so a hand-authored table is never changed by mistake.
- Each migrated table goes through `normaliseTable`, the site editor's headless serialisation of that one subtree, so
  its derived fields match what the importer would store today.
- It returns a copy and never saves anything. Do not save a whole-root normalisation as the result: that rewrites nodes
  the migration must not own.
- Run it per document, check that `markdown` now reads as text, and delete the script. Nothing at runtime calls it.
