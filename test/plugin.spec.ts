import { lexicalEditor } from '@payloadcms/richtext-lexical'
import type { CollectionConfig, Field, Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { editorialPlugin, topLevelNames } from '../src/plugin.js'
import { bootPayload } from './helpers/payload.js'

let payload: Payload
beforeAll(async () => {
  payload = await bootPayload()
})
afterAll(async () => {
  await payload?.destroy()
})

const names = (slug: string): string[] =>
  (payload.collections[slug as 'posts']?.config.flattenedFields ?? []).map((f: { name: string }) => f.name)

describe('editorialPlugin', () => {
  // Mutation: in `editorialPlugin`, append the fields without the `present` check, or drop a collection from the options.
  it('adds the body, its markdown companion and the related-reads field to a collection that has none of them', () => {
    expect(names('posts')).toEqual(expect.arrayContaining(['content', 'markdown', 'relatedPosts']))
  })
  it('honours the field names it is given (body + bodyMarkdown) and adds only what was asked for', () => {
    expect(names('notes')).toEqual(expect.arrayContaining(['body', 'bodyMarkdown']))
    expect(names('notes')).not.toContain('content')
    expect(names('notes')).not.toContain('relatedPosts')
  })
  // Mutation: in `topLevelNames`, stop looking inside tabs (a body kept in a tab is then added a second time).
  it('does not add a second body when the site placed its own inside a tab; it still adds the companion', () => {
    expect(names('articles').filter((n) => n === 'content')).toHaveLength(1)
    expect(names('articles')).toContain('markdown')
  })
  it('leaves a collection that is not named alone', () => {
    expect(names('media')).not.toContain('markdown')
  })
})

describe('topLevelNames looks through layout fields that add no nesting', () => {
  const text = (name: string): Field => ({ name, type: 'text' })
  it('unnamed tabs, rows, collapsibles and unnamed groups are transparent; named tabs and groups are one name', () => {
    const fields: Field[] = [
      {
        type: 'tabs',
        tabs: [
          { label: 'A', fields: [text('inTab')] },
          { name: 'named', fields: [text('hidden')] },
        ],
      },
      { type: 'row', fields: [text('inRow')] },
      { type: 'collapsible', label: 'C', fields: [text('inCollapsible')] },
      { type: 'group', fields: [text('inUnnamedGroup')] },
      { name: 'g', type: 'group', fields: [text('inNamedGroup')] },
      text('plain'),
    ]
    expect([...topLevelNames(fields)].sort()).toEqual(['g', 'inCollapsible', 'inRow', 'inTab', 'inUnnamedGroup', 'named', 'plain'])
  })
  it('a plugin run over a config that already has the fields changes nothing', () => {
    const collection: CollectionConfig = { slug: 'posts', fields: [text('title')] }
    const once = editorialPlugin({ collections: { posts: {} } })({ collections: [collection] } as never) as {
      collections: CollectionConfig[]
    }
    const twice = editorialPlugin({ collections: { posts: {} } })(once as never) as { collections: CollectionConfig[] }
    expect(twice.collections[0]?.fields.length).toBe(once.collections[0]?.fields.length)
  })
})

describe('attaching to a body field the package did not build (review of #1)', () => {
  const own = (): CollectionConfig => ({ slug: 'docs', fields: [{ name: 'content', type: 'richText', editor: lexicalEditor() }] })
  const run = (opts: Record<string, unknown>, c = own()) =>
    editorialPlugin({ collections: { docs: opts } })({ collections: [c] } as never) as { collections: CollectionConfig[] }
  // Mutation: delete the `throw` (or the `acceptExistingBody` / marker condition) in `editorialPlugin`.
  it('refuses at config time, naming the collection and the field', () => {
    expect(() => run({})).toThrow(/collection "docs" already has a field "content" that was not built by editorialBodyField/)
  })
  it('names the custom field names it was given', () => {
    const c: CollectionConfig = { slug: 'docs', fields: [{ name: 'text', type: 'richText', editor: lexicalEditor() }] }
    expect(() => run({ body: 'text', markdown: 'textMd' }, c)).toThrow(/field "text".*"textMd" companion/)
  })
  it('an explicit opt-in attaches the companion and keeps the site editor', () => {
    const out = run({ acceptExistingBody: true })
    const names = out.collections[0]?.fields.map((f) => ('name' in f ? f.name : ''))
    expect(names).toEqual(['content', 'markdown'])
  })
  it('a body built by editorialBodyField (even inside a tab) needs no opt-in', () => {
    expect(names('articles')).toContain('markdown')
  })
  it('a collection that already has its companion is left alone (nothing to attach)', () => {
    const c = own()
    c.fields.push({ name: 'markdown', type: 'textarea' })
    expect(run({}, c).collections[0]?.fields).toHaveLength(2)
  })
})
