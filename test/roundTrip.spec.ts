import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { editorConfigFactory } from '@payloadcms/richtext-lexical'
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { normaliseTable } from '../src/markdown/semantic.js'
import { resolveMedia, unresolvedUploadIds } from '../src/media.js'
import { unpadLegacyTables } from '../src/rules/tablePadding.js'
import { bootPayload, mcpReq, PDF, PNG, payloadMajor } from './helpers/payload.js'

/**
 * The markdown lane end to end, ported from the source site's integration suite ("markdown in, Lexical stored" and
 * "post blocks"): every write goes through Payload's own create / update with the MCP request shape, on a real
 * sqlite database, with the collections configured by `editorialPlugin`. The 400s are the rule messages an agent reads.
 */
let payload: Payload
let mediaId: number
let pdfId: number
let internalTarget: number

const stamp = Date.now().toString(36)
let n = 0
const uniq = (name: string) => `${name}-${stamp}-${(n += 1)}`

type N = {
  children?: N[]
  fields?: { alt?: string; blockType?: string; caption?: string; content?: { root: N }; title?: string; variant?: string }
  headerState?: number
  tag?: string
  text?: string
  type?: string
}

const text = (t: string, format = 0) => ({ detail: 0, format, mode: 'normal', style: '', text: t, type: 'text', version: 1 })
const para = (...children: unknown[]) => ({
  children,
  direction: null,
  format: '' as const,
  indent: 0,
  textFormat: 0,
  textStyle: '',
  type: 'paragraph',
  version: 1,
})
const doc = (...blocks: unknown[]) => ({ root: { children: blocks, direction: null, format: '', indent: 0, type: 'root', version: 1 } })
/** A one-paragraph Lexical body. */
const paragraph = (t: string) => doc(para(text(t)))

/** Ids, versions and direction are noise; compare the rest. */
const strip = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(strip)
  if (value && typeof value === 'object') {
    const o: Record<string, unknown> = {}
    for (const k of Object.keys(value).sort()) {
      if (k === 'id' || k === 'version' || k === 'direction') continue
      o[k] = strip((value as Record<string, unknown>)[k])
    }
    return o
  }
  return value
}

/** A write as the MCP create tool makes it: a draft, with `markdown` or a raw Lexical `content`. */
const create = (markdown: string, extra: Record<string, unknown> = {}) =>
  payload.create({
    collection: 'posts',
    data: { slug: uniq('blk'), title: 'Blocks', markdown, ...extra } as never,
    draft: true,
    req: mcpReq,
  })
const draftPost = (data: Record<string, unknown>) =>
  payload.create({ collection: 'posts', data: { slug: uniq('md'), title: 'Markdown post', ...data } as never, draft: true, req: mcpReq })
const draftPostRaw = (content: unknown) => draftPost({ content })
const update = (id: number | string, markdown: string) =>
  payload.update({ collection: 'posts', data: { markdown } as never, draft: true, id, req: mcpReq })
/** What an MCP read returns: the document with its `markdown`. */
const readDoc = (id: number | string) =>
  payload.findByID({ collection: 'posts', draft: true, id, req: mcpReq }) as Promise<Record<string, unknown> & { markdown?: string | null }>
const mdOf = async (id: number | string) => (await readDoc(id)).markdown as string | null
const storedRoot = async (id: number | string) =>
  (await payload.findByID({ collection: 'posts', draft: true, id })).content?.root as unknown as N

beforeAll(async () => {
  payload = await bootPayload()
  const png = await payload.create({
    collection: 'media',
    data: { alt: 'chart' },
    file: { data: PNG, mimetype: 'image/png', name: 'chart.png', size: PNG.length },
  })
  mediaId = png.id as number
  const pdf = await payload.create({
    collection: 'media',
    data: { alt: 'doc' },
    file: { data: PDF, mimetype: 'application/pdf', name: 'doc.pdf', size: PDF.length },
  })
  pdfId = pdf.id as number
  internalTarget = (await draftPost({ content: paragraph('Link target.'), slug: uniq('target'), title: 'Link target' })).id as number
})
afterAll(async () => {
  await payload?.destroy()
})

/** md -> create -> stored A -> MCP read md2 -> update(md2) -> stored B -> md3. */
const trip = async (markdown: string) => {
  const { id } = await create(markdown)
  const A = await storedRoot(id)
  const md2 = (await mdOf(id)) as string
  await update(id, md2)
  const B = await storedRoot(id)
  const md3 = (await mdOf(id)) as string
  return { A, B, id, md2, md3 }
}
/** Both trees equal, and md2 is a fixed point; the exact md2 text may differ from the input. */
const expectStable = (t: { A: N; B: N; md2: string; md3: string }) => {
  expect(strip(t.B)).toEqual(strip(t.A))
  expect(t.md3).toBe(t.md2)
}
const top = (root: N) => root.children ?? []
const blocksOf = (root: N, type: string) => top(root).filter((node) => node.type === 'block' && node.fields?.blockType === type)
const inner = (b: N) => b.fields?.content?.root.children ?? []

describe('markdown in, Lexical stored', () => {
  const md = '## Why drafts\n\nRead [the docs](https://example.test/docs) first.\n\n- one\n- two\n\n1. first\n2. second'
  const kinds = (node: { children?: unknown[]; type?: string }, out = new Set<string>()): Set<string> => {
    if (node.type) out.add(node.type)
    for (const child of node.children ?? []) kinds(child as typeof node, out)
    return out
  }
  it('stores headings, links and lists as Lexical nodes, and never stores the markdown', async () => {
    const post = await draftPost({ markdown: md })
    const stored = await (
      payload.db as unknown as { client: { execute: (q: string) => Promise<{ rows: { markdown: string | null }[] }> } }
    ).client.execute(`select markdown from posts where id = ${post.id}`)
    expect(stored.rows[0]?.markdown).toBeNull()
    const got = await payload.findByID({ collection: 'posts', draft: true, id: post.id })
    const types = kinds(got.content?.root as never)
    for (const t of ['heading', 'link', 'list', 'listitem']) expect([...types], t).toContain(t)
  })

  it('reads back over MCP as equivalent markdown, and is not computed outside MCP', async () => {
    const post = await draftPost({ markdown: md })
    const got = await readDoc(post.id)
    expect(got.markdown).toContain('## Why drafts')
    expect(got.markdown).toContain('[the docs](https://example.test/docs)')
    expect(got.markdown).toMatch(/^- one$/m)
    const plain = await payload.findByID({ collection: 'posts', draft: true, id: post.id })
    expect(plain.markdown).toBeFalsy()
  })

  it('stores an inline code span as code-formatted text, not literal backticks, and reads it back as markdown', async () => {
    const post = await draftPost({ markdown: 'Run `npm ci` before **`build`**.' })
    const got = await payload.findByID({ collection: 'posts', draft: true, id: post.id })
    const texts: { format?: number; text?: string }[] = []
    const walk = (n: { children?: unknown[]; text?: string; type?: string }) => {
      if (n.type === 'text') texts.push(n as never)
      for (const c of n.children ?? []) walk(c as typeof n)
    }
    walk(got.content?.root as never)
    const CODE = 16
    expect(texts.find((t) => t.text === 'npm ci')?.format).toBe(CODE)
    expect(texts.find((t) => t.text === 'build')?.format).toBe(CODE | 1)
    expect(texts.some((t) => t.text?.includes('`'))).toBe(false)
    const read = await readDoc(post.id)
    expect(read.markdown).toContain('Run `npm ci` before')
  })
  it('when content and markdown are both sent, content wins', async () => {
    const post = await draftPost({ content: paragraph('content wins'), markdown: 'markdown loses' })
    const got = await readDoc(post.id)
    expect(JSON.stringify(got)).toContain('content wins')
    expect(got.markdown).not.toContain('markdown loses')
  })

  it.each([
    { fields: { blockType: 'banner', content: paragraph('Careful.'), id: 'b1', style: 'info' }, slug: 'banner' },
    { fields: { blockType: 'mediaBlock', id: 'm1', media: null }, slug: 'mediaBlock' },
  ])('reads markdown as null and refuses a markdown write when the body has a $slug', async ({ fields, slug }) => {
    const blocked = doc({ fields, format: '', type: 'block', version: 2 })
    const post = await draftPost({ content: blocked })
    const got = await readDoc(post.id)
    expect(got.markdown).toBeNull()
    await expect(update(post.id, 'Replacement text.')).rejects.toThrow(/edit `content`/)
    const after = JSON.stringify((await payload.findByID({ collection: 'posts', draft: true, id: post.id })).content)
    expect(after).toContain(`"blockType":"${slug}"`)
    expect(after).not.toContain('Replacement text.')
  })
  const codeBlockFields = async (post: { id: number | string }) => {
    const got = await payload.findByID({ collection: 'posts', draft: true, id: post.id })
    const children = (got.content?.root?.children as { fields?: Record<string, unknown>; type?: string }[] | undefined) ?? []
    return children.filter((node) => node.type === 'block').map((node) => node.fields ?? {})
  }

  it('stores a fenced code block as a code block, keeping the inner lines verbatim', async () => {
    const fenced = '```yaml\nservices:\n  app:\n    ulimits:\n      nofile: 65535\n```'
    const post = await draftPost({ markdown: `Some prose.\n\n${fenced}\n\nMore prose.` })
    const blocks = await codeBlockFields(post)
    expect(blocks.length).toBe(1)
    expect(blocks[0]?.blockType).toBe('code')
    expect(blocks[0]?.language).toBe('yaml')
    // Indentation inside the fence survives: no trimming on the way in.
    expect(blocks[0]?.code).toBe('services:\n  app:\n    ulimits:\n      nofile: 65535')
  })

  it('maps fence languages onto the select options, unknown and bare fences to text', async () => {
    const cases: [string, string][] = [
      ['', 'text'],
      ['ts', 'typescript'],
      ['sh', 'bash'],
      ['yml', 'yaml'],
      ['http', 'text'],
    ]
    for (const [fence, expected] of cases) {
      const post = await draftPost({ markdown: `\`\`\`${fence}\nx = 1\n\`\`\`` })
      const blocks = await codeBlockFields(post)
      expect(blocks.length, fence || '(bare fence)').toBe(1)
      expect(blocks[0]?.language, fence || '(bare fence)').toBe(expected)
    }
  })

  it('round-trips a fenced code block through markdown over MCP', async () => {
    const md = 'Ulimits for the chat fanout:\n\n```yaml\nulimits:\n  nofile: 65535\n```\n\n```bash\nulimit -n 65535\n```'
    const post = await draftPost({ markdown: md })
    const got = await readDoc(post.id)
    expect((got.markdown as string | null)?.trim()).toBe(md)
  })

  it.each([
    { code: '$ npm i -g x', language: 'text' },
    { code: '', language: 'text' },
    { code: ' ', language: 'text' },
    { code: '\nfoo\n\nbar\n', language: 'typescript' },
    { code: '\tfoo\n\t\tbar', language: 'typescript' },
    { code: 'ulimits:\n  nofile: 65535', language: 'yaml' },
  ])('a stored $language code block survives export and re-import verbatim: %#', async ({ code, language }) => {
    const post = await draftPost({
      content: doc({
        fields: { blockType: 'code', code, id: 'rt1', language },
        format: '',
        type: 'block',
        version: 2,
      }),
    })
    const got = await readDoc(post.id)
    // The export is always the multi-line form, even for a single-line `text` block:
    // "```code```" re-imports with the unset language capture glued onto the code.
    expect(got.markdown).toContain(`\`\`\`${language === 'text' ? '' : language}\n${code}\n\`\`\``)
    const reimported = await draftPost({ markdown: got.markdown })
    const blocks = await codeBlockFields(reimported)
    expect(blocks.length).toBe(1)
    expect(blocks[0]?.code).toBe(code)
    expect(blocks[0]?.language).toBe(language)
  })

  it.each([
    { expectedCode: 'int x;', expectedLanguage: 'text', markdown: '```c++\nint x;\n```' },
    { expectedCode: 'var x;', expectedLanguage: 'text', markdown: '```c#\nvar x;\n```' },
    { expectedCode: 'x', expectedLanguage: 'text', markdown: '```objective-c\nx\n```' },
    { expectedCode: '$ ls', expectedLanguage: 'text', markdown: '```shell-session\n$ ls\n```' },
    { expectedCode: '{}', expectedLanguage: 'text', markdown: '```jsonc\n{}\n```' },
    { expectedCode: 'x = 1', expectedLanguage: 'text', markdown: '```\nx = 1\n```' },
    { expectedCode: '$ ls', expectedLanguage: 'text', markdown: '```$ ls```' },
    { expectedCode: 'foo', expectedLanguage: 'typescript', markdown: '```ts\r\nfoo\r\n```' },
  ])('imports the info string whole and never into the code: $markdown', async ({ expectedCode, expectedLanguage, markdown }) => {
    const post = await draftPost({ markdown })
    const blocks = await codeBlockFields(post)
    expect(blocks.length).toBe(1)
    expect(blocks[0]?.code).toBe(expectedCode)
    expect(blocks[0]?.language).toBe(expectedLanguage)
  })

  it.each([
    { code: 'line\n```\nrest', kind: 'a ``` line' },
    { code: 'line\n  ```\nrest', kind: 'an indented ``` line' },
    { code: 'foo\nbar```', kind: 'a line ending with ```' },
  ])('reads markdown as null and refuses a markdown write when a code block has $kind', async ({ code }) => {
    const post = await draftPost({
      content: doc({
        fields: { blockType: 'code', code, id: 'g1', language: 'typescript' },
        format: '',
        type: 'block',
        version: 2,
      }),
    })
    const got = await readDoc(post.id)
    expect(got.markdown).toBeNull()
    await expect(update(post.id, 'Replacement text.')).rejects.toThrow(/edit `content`/)
    const after = JSON.stringify((await payload.findByID({ collection: 'posts', draft: true, id: post.id })).content)
    expect(after).not.toContain('Replacement text.')
  })

  it('reads markdown as null and refuses a write when the body has an internal link', async () => {
    const link = {
      children: [text('other post')],
      direction: null,
      fields: { doc: { relationTo: 'posts', value: internalTarget }, linkType: 'internal', newTab: false },
      format: '',
      indent: 0,
      type: 'link',
      version: 3,
    }
    const post = await draftPost({ content: doc(para(link)) })
    expect((await readDoc(post.id)).markdown).toBeNull()
  })
  it('a second richText field takes markdown through its own companion name (body + bodyMarkdown)', async () => {
    const note = await payload.create({
      collection: 'notes',
      data: { bodyMarkdown: 'Two things:\n\n- fast\n- small', title: 'Body probe' } as never,
      draft: true,
      req: mcpReq,
    })
    const row = await payload.findByID({ collection: 'notes', draft: true, id: note.id })
    expect([...kinds(row.body?.root as never)]).toContain('list')
    const read = (await payload.findByID({ collection: 'notes', draft: true, id: note.id, req: mcpReq })) as { bodyMarkdown?: string }
    expect(read.bodyMarkdown).toMatch(/^- fast$/m)
  })
})

describe('post blocks: markdown <-> Lexical through the MCP write path (SYNTAX.md)', () => {
  const TABLE = [
    '| Server | Tools | Tokens |',
    '| --- | --- | --- |',
    '| Web search (mine) | 13 | 11,979 |',
    '| Search, `kb` and **bold** | 38 | 21,570 |',
    '| [Total](https://example.test/t) | 216 | 143,584 |',
  ].join('\n')

  it('a GFM table becomes one real table node, header row first, three cells per row', async () => {
    const t = await trip(`Tokens per server:\n\n${TABLE}\n\nAfter.`)
    expectStable(t)
    const tables = top(t.A).filter((n) => n.type === 'table')
    expect(tables).toHaveLength(1)
    const rows = tables[0]!.children!
    expect(rows).toHaveLength(4)
    for (const row of rows) expect(row.children).toHaveLength(3)
    expect(rows[0]!.children!.every((c) => c.headerState === 1)).toBe(true)
    expect(rows[1]!.children!.every((c) => c.headerState === 0)).toBe(true)
    expect(t.md2).toContain('Search, `kb` and **bold**')
    expect(t.md2).toContain('[Total](https://example.test/t)')
  })

  it(':::finding with two paragraphs, a link and inline code is a callout block', async () => {
    const t = await trip(
      'Before.\n\n:::finding\nIn a client that defers loading, a server costs `names`.\n\nSecond paragraph with [a link](https://example.test/a).\n:::\n\nAfter.',
    )
    expectStable(t)
    const [callout] = blocksOf(t.A, 'callout')
    expect(callout?.fields?.variant).toBe('finding')
    expect(inner(callout!).filter((n) => n.type === 'paragraph')).toHaveLength(2)
    expect(top(t.A).map((n) => n.type)).toEqual(['paragraph', 'block', 'paragraph'])
  })

  it(':::note Method keeps its label', async () => {
    const t = await trip(':::note Method\nCharacters divided by four undercounts.\n:::')
    expectStable(t)
    const [callout] = blocksOf(t.A, 'callout')
    expect(callout?.fields?.variant).toBe('note')
    expect(callout?.fields?.title).toBe('Method')
  })

  it(':::stats with four items is a stats block holding one list of four', async () => {
    const t = await trip(
      ':::stats\n- **about 4,450** tokens per session\n- **177 vs 285** tokens at session start\n- **66%** median cut in result size\n- **about 24,000** tokens before the first message\n:::\n\nbody',
    )
    expectStable(t)
    const [stats] = blocksOf(t.A, 'stats')
    expect(inner(stats!).map((n) => n.type)).toEqual(['list'])
    expect(inner(stats!)[0]!.children).toHaveLength(4)
  })

  it.each([
    [
      'bars',
      undefined,
      '| Source | Median | Range |\n| --- | --- | --- |\n| Hosted (n = 940) | 26,469 | 24,822 to 26,927 |\n| Raw (n = 12) | 4,319 | 3,510 to 4,616 |',
    ],
    [
      'compare',
      'Server against skill, in tokens',
      '| Cost | MCP server | Skill |\n| --- | --- | --- |\n| Listed in every session | 177 | 285 |\n| At first use | 1,359 | 1,411 |',
    ],
    ['table', 'Tokens per server', TABLE],
  ])(':::%s is a dataTable block with one inner table', async (variant, title, table) => {
    const t = await trip(`:::${variant}${title ? ` ${title}` : ''}\n${table}\n:::`)
    expectStable(t)
    const [data] = blocksOf(t.A, 'dataTable')
    expect(data?.fields?.variant).toBe(variant)
    expect(data?.fields?.title).toBe(title)
    expect(inner(data!).map((n) => n.type)).toEqual(['table'])
  })

  it(':::aside after a paragraph is a callout block with its label, and the paragraph stays beside it', async () => {
    const t = await trip(
      'The verify step runs once per row.\n\n:::aside Row\nA row is one position being scored, with `its prefix`.\n:::\n\nNext paragraph.',
    )
    expectStable(t)
    const [aside] = blocksOf(t.A, 'callout')
    expect(aside?.fields?.variant).toBe('aside')
    expect(aside?.fields?.title).toBe('Row')
    expect(top(t.A).map((n) => n.type)).toEqual(['paragraph', 'block', 'paragraph'])
    expect(t.md2).toContain(':::aside Row')
  })

  it(':::steps is a callout holding one ordered list of its named steps', async () => {
    const md =
      ':::steps How a step works\n1. **Draft.** A small model guesses the next few tokens.\n2. **Verify.** The big model checks them in one pass.\n3. **Keep.** It keeps the guesses it agrees with.\n:::'
    const t = await trip(md)
    expectStable(t)
    const [steps] = blocksOf(t.A, 'callout')
    expect(steps?.fields?.variant).toBe('steps')
    expect(steps?.fields?.title).toBe('How a step works')
    expect(inner(steps!).map((n) => n.type)).toEqual(['list'])
    expect(inner(steps!)[0]!.children).toHaveLength(3)
    expect(t.md2).toContain('**Verify.**')
  })

  it(':::delta is a dataTable block whose one table keeps all six columns', async () => {
    const t = await trip(
      ':::delta Speed in units per second, before and after\n| Case | Main | Change | Change vs main | Change, flag off | Accept rate |\n| --- | --- | --- | --- | --- | --- |\n| a-1 | 49.9 | 65.5 | +31% | 49.7 | 80% |\n| a-2 | 50.2 | 60.8 | +21% | 50.0 | 71% |\n:::',
    )
    expectStable(t)
    const [data] = blocksOf(t.A, 'dataTable')
    expect(data?.fields?.variant).toBe('delta')
    expect(data?.fields?.title).toBe('Speed in units per second, before and after')
    expect(inner(data!).map((n) => n.type)).toEqual(['table'])
    expect(inner(data!)[0]!.children![0]!.children).toHaveLength(6)
    expect(t.md2).toContain('+31%')
  })

  it(':::pull is a callout block that round-trips, and a single-item :::stats is a band of one', async () => {
    const t = await trip(
      ':::stats\n- **+34%** faster\n:::\n\nThe gain is +34% on the best prompt.\n\nRemove the schema and it switched on.\n\n:::pull\nRemove the schema and it switched on.\n:::\n\nClosing words.',
    )
    expectStable(t)
    const [pullBlock] = blocksOf(t.A, 'callout')
    expect(pullBlock?.fields?.variant).toBe('pull')
    expect(inner(pullBlock!).map((n) => n.type)).toEqual(['paragraph'])
    expect(blocksOf(t.A, 'stats')).toHaveLength(1)
    expect(t.md2).toContain(':::pull\n\nRemove the schema and it switched on.\n\n:::')
  })

  it.each(['table', 'bars', 'compare', 'delta'])(
    ':::%s with a Note and a Source line round-trips, with and without them',
    async (variant) => {
      const tbl =
        variant === 'delta'
          ? '| Case | Main | Change | Delta |\n| --- | --- | --- | --- |\n| a | 49.9 | 65.5 | +31% |\n| b | 50.2 | 60.8 | +21% |'
          : '| Case | Main | Change |\n| --- | --- | --- |\n| a | 49.9 | 65.5 |\n| b | 50.2 | 60.8 |'
      for (const tail of [
        '',
        '\n\nNote: Median of five.',
        '\n\nSource: [the PR](https://example.test/pr), `bench.py`.',
        '\n\nNote: Median of five.\nSource: [the PR](https://example.test/pr).',
      ]) {
        const t = await trip(`Lead.\n\n:::${variant} Caption\n${tbl}${tail}\n:::\n\nAfter.`)
        expectStable(t)
        const [data] = blocksOf(t.A, 'dataTable')
        const lines = tail.split('\n').filter((l) => /^(Note|Source): /.test(l)).length
        expect(inner(data!).map((n) => n.type)).toEqual(['table', ...Array<string>(lines).fill('paragraph')])
        if (tail) expect(t.md2).toContain(tail.trim().split('\n')[0]!)
      }
    },
  )

  it('the compact form (no blank lines around :::) stores the same tree as the spaced form', async () => {
    const compact = await create('Before.\n:::note Method\nBody text.\n:::\nAfter directly.')
    const spaced = await create('Before.\n\n:::note Method\n\nBody text.\n\n:::\n\nAfter directly.')
    const a = await storedRoot(compact.id)
    expect(strip(a)).toEqual(strip(await storedRoot(spaced.id)))
    expect(top(a).map((n) => n.type)).toEqual(['paragraph', 'block', 'paragraph'])
  })

  it('two directives back to back are two blocks', async () => {
    const t = await trip(':::note\nOne.\n:::\n\n:::note Method\nTwo.\n:::')
    expectStable(t)
    expect(blocksOf(t.A, 'callout')).toHaveLength(2)
    expect(top(t.A)).toHaveLength(2)
  })

  it('a blockquote plus a dash paragraph keeps both and md2 equals md', async () => {
    const md = 'Before.\n\n> One line.\n\n— Cloudflare, [Code Mode](https://example.test/cm), September 26, 2025'
    const t = await trip(md)
    expectStable(t)
    expect(top(t.A).map((n) => n.type)).toEqual(['paragraph', 'quote', 'paragraph'])
    expect(t.md2).toBe(md)
  })

  it('a bold-lead list (the timeline) stays a list and md2 equals md', async () => {
    const md =
      '- **September 26, 2025.** Cloudflare turned MCP into code.\n- **October 16, 2025.** Anthropic introduced [Agent Skills](https://example.test/s).'
    const t = await trip(md)
    expectStable(t)
    expect(top(t.A).map((n) => n.type)).toEqual(['list'])
    expect(t.md2).toBe(md)
  })

  it('## FAQ with bold questions stays plain nodes and md2 equals md', async () => {
    const md = '## FAQ\n\n**Is MCP dead?**\n\nNo. The spec shipped.\n\n**What is tool search?**\n\nA client feature.'
    const t = await trip(md)
    expectStable(t)
    expect(top(t.A).map((n) => n.type)).toEqual(['heading', 'paragraph', 'paragraph', 'paragraph', 'paragraph'])
    expect(t.md2).toBe(md)
  })

  it('a ::: line inside a code fence stays code, and a real :::note after it is still a callout', async () => {
    const t = await trip('```bash\necho hi\n:::\necho bye\n```\n\n:::note\nreal\n:::')
    expectStable(t)
    const [code] = blocksOf(t.A, 'code')
    expect((code?.fields as unknown as { code: string }).code).toBe('echo hi\n:::\necho bye')
    expect(blocksOf(t.A, 'callout')).toHaveLength(1)
    expect(blocksOf(t.A, 'code')).toHaveLength(1)
    // The fence is read back as markdown, not locked out by the ::: line inside it.
    expect(await mdOf(t.id)).toContain('echo hi\n:::\necho bye')
  })
  describe('blank lines inside a fence are code, never collapsed', () => {
    const CODE = 'first\n\n\nsecond\n\n\n\nthird'
    const fence = `\`\`\`bash\n${CODE}\n\`\`\``
    const codeOf = (root: N) => (top(root).find((n) => n.type === 'block')?.fields as unknown as { code: string }).code

    it('a post keeps consecutive blank lines in a fence, also next to a directive', async () => {
      const t = await trip(`Before.\n\n${fence}\n\n:::note\nAfter.\n:::`)
      expectStable(t)
      expect(codeOf(t.A)).toBe(CODE)
      expect(codeOf(t.B)).toBe(CODE)
    })

    it('a second field keeps them too (same companion, bodyMarkdown)', async () => {
      const note = await payload.create({
        collection: 'notes',
        data: { bodyMarkdown: `Intro.\n\n${fence}`, title: 'Fence probe' } as never,
        draft: true,
        req: mcpReq,
      })
      const row = await payload.findByID({ collection: 'notes', draft: true, id: note.id })
      const block = (row.body?.root.children as unknown as N[]).find((node) => node.type === 'block')
      expect((block?.fields as unknown as { code: string }).code).toBe(CODE)
    })
  })

  describe('figure with a caption', () => {
    it('![alt](media:ID "Caption") is an upload node with alt and caption', async () => {
      const md = `![A chart of results](media:${mediaId} "Result sizes, November 19")`
      const t = await trip(md)
      expectStable(t)
      const [up] = top(t.A)
      expect(up?.type).toBe('upload')
      expect(up?.fields?.alt).toBe('A chart of results')
      expect(up?.fields?.caption).toBe('Result sizes, November 19')
      expect(t.md2).toBe(md)
    })

    it('without a caption it exports without one', async () => {
      const md = `![Just alt](media:${mediaId})`
      const t = await trip(md)
      expectStable(t)
      expect(t.md2).toBe(md)
    })

    it('an image with empty alt is refused, and so is a figure that is not an image', async () => {
      await expect(create(`![](media:${mediaId})`)).rejects.toThrow(/needs alt text/)
      await expect(create(`![A pdf](media:${pdfId})`)).rejects.toThrow(/is not an image/)
      await expect(create('![Gone](media:99999)')).rejects.toThrow(/does not exist/)
    })

    it('a published figure: the depth-0 read carries the media id, and `resolveMedia` turns it into a document', async () => {
      const { id } = await create(`Lead.\n\n![A probe](media:${mediaId} "Cap")`)
      await payload.update({ collection: 'posts', data: { _status: 'published' } as never, draft: false, id })
      const live = await payload.findByID({ collection: 'posts', depth: 0, id })
      const ids = unresolvedUploadIds(live.content?.root as never)
      expect(ids).toEqual([mediaId])
      const media = await resolveMedia(payload, ids)
      expect(media.get(mediaId)?.url).toBeTruthy()
      expect(media.get(mediaId)?.mimeType).toBe('image/png')
    })
  })

  describe('guards: a 400 that names the rule, and the stored document is unchanged', () => {
    const refused = async (markdown: string, rule: RegExp) => {
      const keep = await create('Keep this text.')
      const before = JSON.stringify(strip(await storedRoot(keep.id)))
      await expect(update(keep.id, markdown)).rejects.toThrow(rule)
      expect(JSON.stringify(strip(await storedRoot(keep.id)))).toBe(before)
      // And a create with the same markdown writes nothing.
      const slug = uniq('refused')
      await expect(create(markdown, { slug })).rejects.toThrow(rule)
      expect((await payload.find({ collection: 'posts', draft: true, where: { slug: { equals: slug } } })).totalDocs).toBe(0)
    }
    const GOOD_TABLE = '| A | B |\n| --- | --- |\n| x | 1 |\n| y | 2 |'

    it.each([
      ['an unclosed directive', ':::note\nNever closed.\n\nMore text.', /did not become a block/],
      // The closer is a bare `:::` only: the inner opener must stay inside the outer body, where it
      // is found and named. (With a looser closer it would end the outer block early instead.)
      ['a nested directive', ':::finding\nOuter.\n\n:::note\nInner.\n:::\n\nrest\n:::', /found ":::note" inside a directive/],
      [
        'an unclosed directive followed by another',
        ':::note\nOne.\n\n:::note Method\nTwo.\n:::',
        /found ":::note Method" inside a directive/,
      ],
      ['a stats block with no item', ':::stats\nJust words.\n:::', /Stats rule: a :::stats block holds one `-` list/],
      ['a stats block with five items', ':::stats\n- **1** a\n- **2** b\n- **3** c\n- **4** d\n- **5** e\n:::', /1 to 4 items; got 5/],
      ['a stat value over 14 characters', ':::stats\n- **12345678901234567** a\n- **2** b\n:::', /at most 14 characters/],
      ['a ragged table', '| A | B | C |\n| --- | --- | --- |\n| 1 | 2 |\n| 3 | 4 | 5 |', /same number of cells/],
      ['a pipe inside inline code in a cell', '| A | B |\n| --- | --- |\n| `a|b` | 2 |', /same number of cells|cannot contain "\|"/],
      ['an empty header cell', '|  | A | B |\n| --- | --- | --- |\n| x | 1 | 2 |', /header cells need a name/],
      ['an empty body cell', '| A | B |\n| --- | --- |\n| x |  |', /cells cannot be empty/],
      [':::bars with no numeric column', `:::bars\n| Source | Note |\n| --- | --- |\n| a | words |\n| b | more |\n:::`, /Bars rule/],
      ['an aside holding a list', 'Text.\n\n:::aside\n- one\n- two\n:::', /Aside rule: a :::aside holds one or two paragraphs, no list\./],
      [
        'an aside holding three paragraphs',
        'Text.\n\n:::aside\nOne.\n\nTwo.\n\nThree.\n:::',
        /Aside rule: a :::aside holds one or two paragraphs/,
      ],
      [
        'an aside over 320 characters',
        `Text.\n\n:::aside\n${'x'.repeat(321)}\n:::`,
        /Aside rule: an aside is at most 320 characters of text so it fits the margin; this one is 321\./,
      ],
      [
        'an aside under a heading',
        '## Section\n\n:::aside\nA note.\n:::',
        /Aside rule: an aside follows the paragraph or list it annotates; it cannot open a section/,
      ],
      ['an aside that opens the body', ':::aside\nA note.\n:::', /Aside rule: an aside follows the paragraph or list it annotates/],
      [
        'an aside after another block',
        'Text.\n\n:::note\nOne.\n:::\n\n:::aside\nA note.\n:::',
        /Aside rule: an aside follows the paragraph or list it annotates/,
      ],
      [
        'steps holding a bullet list',
        ':::steps\n- **A.** one\n- **B.** two\n:::',
        /Steps rule: a :::steps block holds one numbered list and nothing else\./,
      ],
      [
        'steps holding a list and a paragraph',
        ':::steps\nIntro.\n\n1. **A.** one\n2. **B.** two\n:::',
        /Steps rule: a :::steps block holds one numbered list and nothing else\./,
      ],
      ['one step', ':::steps\n1. **A.** one\n:::', /Steps rule: 2 to 5 steps; got 1\./],
      [
        'six steps',
        ':::steps\n1. **A.** a\n2. **B.** b\n3. **C.** c\n4. **D.** d\n5. **E.** e\n6. **F.** f\n:::',
        /Steps rule: 2 to 5 steps; got 6\./,
      ],
      [
        'a step with no bold name',
        ':::steps\n1. **A.** one\n2. just words\n:::',
        /Steps rule: every step opens with a \*\*bold name\*\* followed by its text\./,
      ],
      [
        'a step name over 24 characters',
        ':::steps\n1. **A name that is far too long.** one\n2. **B.** two\n:::',
        /Steps rule: a step name is at most 24 characters/,
      ],
      [
        ':::delta with a text "after" column',
        ':::delta\n| Case | Before | After |\n| --- | --- | --- |\n| a | 10 | words |\n| b | 11 | 13 |\n:::',
        /Delta rule: :::delta needs numeric "before" and "after" values in columns 2 and 3 of every row\./,
      ],
      [
        ':::delta with two columns',
        ':::delta\n| Case | Before |\n| --- | --- |\n| a | 10 |\n| b | 11 |\n:::',
        /Delta rule: :::delta needs numeric "before" and "after" values/,
      ],
      [
        ':::delta with one row',
        ':::delta\n| Case | Before | After |\n| --- | --- | --- |\n| a | 10 | 12 |\n:::',
        /Delta rule: 2 to 12 rows; got 1\./,
      ],
      [
        ':::delta with 13 rows',
        `:::delta\n| Case | Before | After |\n| --- | --- | --- |\n${Array.from({ length: 13 }, (_, i) => `| r${i} | 1${i} | 2${i} |`).join('\n')}\n:::`,
        /Delta rule: 2 to 12 rows; got 13\./,
      ],
      [
        ':::compare with two tables',
        `:::compare\n${GOOD_TABLE}\n\n${GOOD_TABLE}\n:::`,
        /Data rule: after the table a data block holds only a "Note: " line and then a "Source: " line, one each\./,
      ],
      [':::compare with prose and no table', ':::compare\nJust words.\n:::', /Table rule: :::compare opens with one table\./],
      [
        ':::table with a paragraph that is not a Note or Source',
        `:::table\n${GOOD_TABLE}\n\nSome other paragraph.\n:::`,
        /Data rule: after the table a data block holds only/,
      ],
      [
        ':::table with a Source before a Note',
        `:::table\n${GOOD_TABLE}\n\nSource: s\nNote: n\n:::`,
        /Data rule: after the table a data block holds only/,
      ],
      [
        ':::table with a note over 240 characters',
        `:::table\n${GOOD_TABLE}\n\nNote: ${'a'.repeat(240)}\n:::`,
        /Data rule: a note or source line is one line of at most 240 characters; this one is 246\./,
      ],
      [
        ':::delta with seconds against a percentage',
        ':::delta\n| Case | Before | After |\n| --- | --- | --- |\n| a | 1.2s | 90% |\n| b | 1.0s | 2.0s |\n:::',
        /Delta rule: "before" and "after" must be in one unit; row "a" has s and %\./,
      ],
      [
        'a pull quote the body never says',
        'Lead.\n\n## A\n\nSome words.\n\n:::pull\nNever said anywhere.\n:::',
        /Pull rule: a :::pull repeats a sentence of this article word for word; "Never said anywhere\." is not in the body\./,
      ],
      [
        'a pull quote opening the body',
        ':::pull\nLead sentence.\n:::\n\nLead sentence.',
        /Pull rule: a pull quote sits between paragraphs, not at the top of a section\./,
      ],
      [
        'a pull quote right after a heading',
        'Lead.\n\n## A\n\n:::pull\nLead.\n:::\n\nMore.',
        /Pull rule: a pull quote sits between paragraphs, not at the top of a section\./,
      ],
      ['a pull quote with a label', 'Lead.\n\nSaid once.\n\n:::pull Label\nSaid once.\n:::', /Pull rule: a :::pull has no label/],
      [
        'an aside after a quotation attribution',
        'Lead.\n\n> One line.\n\n— Someone\n\n:::aside\nA gloss.\n:::',
        /Aside rule: an aside cannot follow a quotation or its attribution/,
      ],
    ])('refuses %s', async (_name, md, rule) => {
      await refused(md, rule)
    })

    it('a directive cannot hold a code fence (it would split the block)', async () => {
      await refused(':::note\nText\n```bash\nls\n```\n:::', /Directive rule|did not become a block/)
    })
  })
  describe('guards, read side: a body markdown cannot carry reads null and refuses a write', () => {
    const cell = (t: string, headerState = 0, extra: Record<string, unknown> = {}) => ({
      backgroundColor: null,
      children: [para(text(t))],
      colSpan: 1,
      direction: null,
      headerState,
      rowSpan: 1,
      type: 'tablecell',
      version: 1,
      ...extra,
    })
    const row = (...cells: unknown[]) => ({ children: cells, direction: null, type: 'tablerow', version: 1 })
    const table = (...rows: unknown[]) => ({ children: rows, direction: null, format: '', indent: 0, type: 'table', version: 1 })
    const dirBlock = (blockType: string, fields: Record<string, unknown>) => ({
      fields: { blockType, id: 'x1', ...fields },
      format: '',
      type: 'block',
      version: 2,
    })
    const innerDoc = (...kids: unknown[]) => doc(...kids)

    it.each([
      ['a merged cell', () => table(row(cell('A', 1, { colSpan: 2 })), row(cell('x')))],
      ['a header column', () => table(row(cell('A', 1), cell('B', 1)), row(cell('x', 2), cell('y')))],
      ['a pipe in a cell', () => table(row(cell('A', 1), cell('B', 1)), row(cell('a|b'), cell('y')))],
      ['an empty cell', () => table(row(cell('A', 1), cell('B', 1)), row(cell(''), cell('y')))],
    ])('a table with %s', async (_n, build) => {
      const post = await draftPostRaw(doc(build()))
      expect(await mdOf(post.id)).toBeNull()
      await expect(update(post.id, 'Replacement text.')).rejects.toThrow(/edit `content`/)
    })

    it('a callout holding an underline', async () => {
      const underlined = innerDoc(para(text('plain '), text('underlined', 8)))
      const post = await draftPostRaw(doc(dirBlock('callout', { content: underlined, variant: 'note' })))
      expect(await mdOf(post.id)).toBeNull()
      await expect(update(post.id, 'Replacement text.')).rejects.toThrow(/edit `content`/)
    })

    it('a callout whose title is not a clean single line, or whose body holds a ::: line', async () => {
      for (const fields of [
        { content: innerDoc(para(text('x'))), title: 'two\nlines', variant: 'note' },
        { content: innerDoc(para(text('x'))), title: ':::sneaky', variant: 'note' },
        { content: innerDoc(para(text('line one'), { type: 'linebreak', version: 1 }, text(':::'))), variant: 'note' },
      ]) {
        const post = await draftPostRaw(doc(dirBlock('callout', fields)))
        expect(await mdOf(post.id)).toBeNull()
      }
    })

    it('a code block holding a ::: line is safe (fences are skipped)', async () => {
      const post = await draftPostRaw(doc(dirBlock('code', { code: 'a\n:::\nb', language: 'bash' })))
      expect(await mdOf(post.id)).toContain('a\n:::\nb')
    })
  })

  const _draftPostRaw = async (content: unknown) => {
    const post = await payload.create({
      collection: 'posts',
      data: { content, slug: uniq('raw'), title: 'Raw' } as never,
      draft: true,
    })
    return post
  }
  describe('publish gate: a stat figure must be in the body', () => {
    const publishable = async (markdown: string) => {
      const { id } = await create(markdown)
      return payload.update({
        collection: 'posts',
        context: { disableRevalidate: true },
        data: { _status: 'published' } as never,
        draft: false,
        id,
      })
    }
    // A ValidationError's own message is generic; the field messages ride in `data.errors`.
    const hasMessage = (re: RegExp) => (e: unknown) =>
      ((e as { data?: { errors?: { message: string }[] } }).data?.errors ?? []).some((x) => re.test(x.message))
    const STATS = (value: string) => `:::stats\n- **${value}** tokens saved\n- **2** other\n:::\n\n`

    it('a draft may hold a stat whose figure is nowhere; publishing is refused', async () => {
      const md = `${STATS('9,999')}Intro.\n\n## Results\n\nThe saving was 4,450 tokens and 2 servers.`
      const { id } = await create(md)
      await expect(
        payload.update({
          collection: 'posts',
          context: { disableRevalidate: true },
          data: { _status: 'published' } as never,
          draft: false,
          id,
        }),
      ).rejects.toSatisfy(hasMessage(/Stat "9,999"/))
    })

    it('a stat strip placed after a heading is not evidence for itself', async () => {
      const { id } = await create(`Intro.\n\n## Results\n\n${STATS('9,999')}Nothing else here, only 2 servers.`)
      await expect(
        payload.update({
          collection: 'posts',
          context: { disableRevalidate: true },
          data: { _status: 'published' } as never,
          draft: false,
          id,
        }),
      ).rejects.toSatisfy(hasMessage(/Stat "9,999"/))
    })

    it('publishes when every figure is in one section, and does not match 177 inside 1,177', async () => {
      const ok = await publishable(`${STATS('4,450')}Intro.\n\n## Results\n\nThe saving was 4,450 tokens and 2 servers.`)
      expect(ok._status).toBe('published')
      const { id } = await create(`${STATS('177')}Intro.\n\n## Results\n\nAbout 1,177 tokens and 2 servers.`)
      await expect(
        payload.update({
          collection: 'posts',
          context: { disableRevalidate: true },
          data: { _status: 'published' } as never,
          draft: false,
          id,
        }),
      ).rejects.toSatisfy(hasMessage(/Stat "177"/))
    })
  })
})

const write = (markdown: string) => create(markdown)
const readMarkdown = mdOf

/** The shape the export writes: blank lines around every `:::` line and inside it. Writing it and reading it back must be the identity. */
const canonical = () => `The lead paragraph, with a [link](https://example.com/a) and \`code\`.

## Results

The cache cut latency by 66% on the checkout path. See the table. Latency moved from 177 to 285 ms.

:::aside Warm-up

A warm-up is one pass.

:::

:::finding

Short answer: **66%** fewer calls.

:::

:::stats

- **66%** fewer calls
- **177 vs 285** ms

:::

:::delta Requests per second

| Route | Before | After | Change |
| --- | --- | --- | --- |
| /search | 49.9 | 65.5 | +31% |
| /cart | 51.7 | 69.0 | +34% |

Note: Median of five runs.

Source: [bench](https://example.com/bench)

:::

:::pull

The cache cut latency by 66% on the checkout path.

:::

:::steps How it works

1. **Draft.** Guess.
2. **Verify.** Check.

:::

\`\`\`bash
$ npm i
\`\`\`

![A chart](media:${mediaId} "Chart caption")

## FAQ

**Why?**

Because.`

describe('one document with every piece', () => {
  it('survives write then read: callouts, stats, delta with its tail, code, figure and FAQ', async () => {
    const md = canonical()
    const post = await write(md)
    expect(await readMarkdown(post.id)).toBe(md)
  })

  it('a second write of the read-back text changes nothing (the lane is idempotent)', async () => {
    const post = await write(canonical())
    const once = (await readMarkdown(post.id)) as string
    const again = await write(once)
    expect(await readMarkdown(again.id)).toBe(once)
  })

  it('a local (non-MCP) read carries no markdown: the conversion is not free and nothing else reads it', async () => {
    const post = await write(canonical())
    const doc = (await payload.findByID({ collection: 'posts', draft: true, id: post.id })) as { markdown?: unknown }
    expect(typeof doc.markdown).not.toBe('string')
  })
})

describe('the write gate answers with the rule it broke', () => {
  const lead = 'This is unsafe. Lead.'
  const body = (mid: string) => `${lead}\n\n## Why\n\nThe change is unsafe in two ways.\n\n${mid}`

  // Mutation: in `pullProblem`, replace `containsWords(t, text)` with `t.includes(text)`.
  it('refuses a pull of `safe.` that only occurs inside `unsafe.`', async () => {
    await expect(write(body(':::pull\nunsafe in two ways.\n:::\n\nAfter.'))).resolves.toBeTruthy()
    await expect(write(body('A paragraph.\n\n:::pull\nsafe.\n:::\n\nAfter.'))).rejects.toThrow(
      /Pull rule: a :::pull repeats a sentence of this article word for word; "safe\." is not in the body\./,
    )
  })

  // Mutation: in `parseDeltaCell`, read only a trailing `%|x|ms|s` and the first digit run (the pre-fix reader).
  it('refuses a delta that mixes currencies, and reads `1 200 ms` as 1.2 s', async () => {
    const delta = (a: string, b: string) =>
      body(`:::delta Cost\n| Item | Before | After |\n| --- | --- | --- |\n| a | ${a} | ${b} |\n| b | ${a} | ${b} |\n:::`)
    await expect(write(delta('$10', '€12'))).rejects.toThrow(/Delta rule: "before" and "after" must be in one unit; row "a" has \$ and €\./)
    await expect(write(delta('$10', '$12'))).resolves.toBeTruthy()
    await expect(write(delta('1 200 ms', '900ms'))).resolves.toBeTruthy()
    await expect(write(delta('1 200 ms', '0.9'))).rejects.toThrow(
      /Delta rule: "before" and "after" must be in one unit; row "a" has ms and no unit\./,
    )
  })

  // Mutation: in `dataTailProblem`, check only the paragraph's direct text children for bold.
  it('refuses bold inside a link and italic in a Note line', async () => {
    const tail = (line: string) => body(`:::table Cap\n| A | B |\n| --- | --- |\n| x | 1 |\n\n${line}\n:::`)
    await expect(write(tail('Note: see [**the bench**](https://example.com/b)'))).rejects.toThrow(
      /plain text, links and inline code: no bold or italic/,
    )
    await expect(write(tail('Note: *probably* five runs'))).rejects.toThrow(/plain text, links and inline code: no bold or italic/)
    await expect(write(tail('Note: see [the bench](https://example.com/b) and `n=5`'))).resolves.toBeTruthy()
  })
})

describe('a projected read leaves the markdown field ABSENT, not null', () => {
  // Mutation: delete the `delete siblingData?.[name]` line in markdownCompanion's afterRead.
  it('select: { markdown: true } returns no `markdown` key when the body was not selected', async () => {
    const post = await write(canonical())
    const { docs } = await payload.find({
      collection: 'posts',
      req: mcpReq,
      select: { markdown: true },
      where: { id: { equals: post.id } },
    })
    expect(docs).toHaveLength(1)
    expect(Object.hasOwn(docs[0] as object, 'markdown')).toBe(false)
  })

  it('selecting the body too gives the markdown string; a body that cannot round-trip reads null', async () => {
    const post = await write(canonical())
    const { docs } = await payload.find({
      collection: 'posts',
      req: mcpReq,
      select: { content: true, markdown: true },
      where: { id: { equals: post.id } },
    })
    expect(typeof (docs[0] as { markdown?: unknown }).markdown).toBe('string')
    // An underline cannot be written in markdown: the body is stored as Lexical and reads null.
    const underline = {
      root: {
        children: [
          {
            children: [{ detail: 0, format: 8, mode: 'normal', style: '', text: 'Underlined body words here.', type: 'text', version: 1 }],
            direction: null,
            format: '',
            indent: 0,
            type: 'paragraph',
            version: 1,
          },
        ],
        direction: null,
        format: '',
        indent: 0,
        type: 'root',
        version: 1,
      },
    }
    const raw = await payload.create({ collection: 'posts', data: { content: underline, title: 'u' } as never })
    expect(await readMarkdown(raw.id)).toBeNull()
  })
})

describe('a body that markdown would change is not offered as markdown (review of #1)', () => {
  // Mutation: in `exportMarkdown`, return `markdown` without the `sameContent` comparison.
  it.each([
    ['a literal --- paragraph (would become a rule)', '---'],
    ['a literal ## heading marker (would become a heading)', '## not a heading'],
  ])('%s reads null and refuses a markdown overwrite, the stored body untouched', async (_name, literal) => {
    const post = await draftPostRaw(doc(para(text('Intro paragraph.')), para(text(literal))))
    const before = JSON.stringify(strip(await storedRoot(post.id)))
    expect(await mdOf(post.id)).toBeNull()
    await expect(update(post.id, 'Replacement text.')).rejects.toThrow(/edit `content`/)
    expect(JSON.stringify(strip(await storedRoot(post.id)))).toBe(before)
  })

  // Payload 3's exporter writes `[literal](url)` as is, which markdown would re-read as a link: the body is refused.
  // Payload 4's exporter escapes the brackets (`&#91;literal&#93;`) and its importer restores them, so the same body is
  // lossless and is offered. Either way the comparison, not a list of known shapes, decides.
  // Mutation: in `exportMarkdown`, return `markdown` without the `sameContent` comparison (v3 goes red: the body is offered).
  it('literal [x](url) text: refused where the exporter does not escape it (3), offered escaped where it does (4)', async () => {
    const literal = '[literal](https://example.test)'
    const post = await draftPostRaw(doc(para(text('Intro paragraph.')), para(text(literal))))
    const before = JSON.stringify(strip(await storedRoot(post.id)))
    if (payloadMajor >= 4) {
      const md = await mdOf(post.id)
      expect(md).toBe('Intro paragraph.\n\n&#91;literal&#93;(https://example.test)')
      await update(post.id, md as string)
    } else {
      expect(await mdOf(post.id)).toBeNull()
      await expect(update(post.id, 'Replacement text.')).rejects.toThrow(/edit `content`/)
    }
    expect(JSON.stringify(strip(await storedRoot(post.id)))).toBe(before)
  })

  it('literal stars are escaped on export, so they round-trip and are still offered', async () => {
    const post = await draftPostRaw(doc(para(text('a **literal** word'))))
    expect(await mdOf(post.id)).toBe('a \\*\\*literal\\*\\* word')
  })

  it('an ordinary hand-typed body still reads as markdown (no false refusal)', async () => {
    const post = await draftPostRaw(doc(para(text('Plain words, '), text('bold', 1), text(' and a clean ending.'))))
    expect(await mdOf(post.id)).toBe('Plain words, **bold** and a clean ending.')
  })
})

describe('table formatting and key order on a real read (review of #3)', () => {
  const tcell = (t: string, h: number, extra: Record<string, unknown> = {}) => ({
    backgroundColor: null,
    children: [para(text(t))],
    colSpan: 1,
    direction: null,
    format: '',
    headerState: h,
    indent: 0,
    rowSpan: 1,
    type: 'tablecell',
    version: 1,
    ...extra,
  })
  const trow = (...cells: unknown[]) => ({ children: cells, direction: null, format: '', indent: 0, type: 'tablerow', version: 1 })
  const tbl = (extra: Record<string, unknown>, cellExtra: Record<string, unknown> = {}) => ({
    children: [trow(tcell('A', 1, cellExtra), tcell('B', 1)), trow(tcell('x', 0), tcell('1', 0))],
    direction: null,
    format: '',
    indent: 0,
    type: 'table',
    version: 1,
    ...extra,
  })

  it('a table with column widths or a coloured cell reads null and refuses a markdown overwrite', async () => {
    for (const t of [tbl({ colWidths: [120, 300] }), tbl({}, { backgroundColor: '#ffcc00' })]) {
      const post = await draftPostRaw(doc(para(text('Intro.')), t))
      const before = JSON.stringify(strip(await storedRoot(post.id)))
      expect(await mdOf(post.id)).toBeNull()
      await expect(update(post.id, 'Replacement text.')).rejects.toThrow(/edit `content`/)
      expect(JSON.stringify(strip(await storedRoot(post.id)))).toBe(before)
    }
  })
  it('an unformatted table is still offered as markdown', async () => {
    const post = await draftPostRaw(doc(para(text('Intro.')), tbl({})))
    expect(await mdOf(post.id)).toContain('| A | B |')
  })
  // Mutation: compare with `JSON.stringify` of the unsorted projection.
  it('a link whose fields were stored in another key order still reads as markdown', async () => {
    const link = {
      children: [text('site')],
      direction: null,
      fields: { url: 'https://example.test/a', newTab: false, linkType: 'custom' },
      format: '',
      indent: 0,
      type: 'link',
      version: 3,
    }
    const post = await draftPostRaw(doc(para(text('See '), link, text('.'))))
    expect(await mdOf(post.id)).toBe('See [site](https://example.test/a).')
  })
})

describe('one importer for the guard and the write hook (review of #3)', () => {
  // Mutation: call `spaceDirectives(` (or `convertMarkdownToLexical(`) a second time in markdownCompanion.ts.
  it('markdownCompanion.ts preprocesses and converts markdown in exactly one place', () => {
    const src = readFileSync(fileURLToPath(new URL('../src/markdown/markdownCompanion.ts', import.meta.url)), 'utf8')
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(code.match(/spaceDirectives\(/g)).toHaveLength(1)
    expect(code.match(/convertMarkdownToLexical\(/g)).toHaveLength(1)
    expect(code.match(/\\r\\n/g)).toHaveLength(1)
  })
})

describe('fail-closed refusal names the first differing path, never content (redesign)', () => {
  // Mutation: drop the `first difference at` part of the message, or print the stored text in it.
  it('the 400 for a literal --- paragraph names the JSON path only', async () => {
    const post = await draftPostRaw(doc(para(text('Intro paragraph.')), para(text('---'))))
    const err = await update(post.id, 'Replacement text.').then(
      () => null,
      (e: Error) => e,
    )
    expect(err?.message).toMatch(/first difference at `\$\.children\[1\]/)
    expect(err?.message).not.toContain('Intro paragraph')
  })

  it('a table cell `width` (an attribute no allowlist anticipated) reads null', async () => {
    const t = (width: number | undefined) => ({
      children: [
        {
          children: [
            {
              children: [para(text('A'))],
              colSpan: 1,
              direction: null,
              format: '',
              headerState: 1,
              indent: 0,
              rowSpan: 1,
              type: 'tablecell',
              version: 1,
              ...(width ? { width } : {}),
            },
          ],
          direction: null,
          format: '',
          indent: 0,
          type: 'tablerow',
          version: 1,
        },
        {
          children: [
            {
              children: [para(text('x'))],
              colSpan: 1,
              direction: null,
              format: '',
              headerState: 0,
              indent: 0,
              rowSpan: 1,
              type: 'tablecell',
              version: 1,
            },
          ],
          direction: null,
          format: '',
          indent: 0,
          type: 'tablerow',
          version: 1,
        },
      ],
      direction: null,
      format: '',
      indent: 0,
      type: 'table',
      version: 1,
    })
    expect(await mdOf((await draftPostRaw(doc(t(undefined)))).id)).toContain('| A |')
    expect(await mdOf((await draftPostRaw(doc(t(150)))).id)).toBeNull()
  })
})

describe('table cells, direction and the production call site (review of #6)', () => {
  const run = (text: string, extra: Record<string, unknown> = {}) => ({
    ...(text ? { detail: 0, format: 0, mode: 'normal', style: '', text, type: 'text', version: 1 } : {}),
    ...extra,
  })
  const hcell = (kids: unknown[], h = 1) => ({
    children: [
      {
        children: kids,
        direction: null,
        format: '',
        indent: 0,
        textFormat: kids.length === 1 ? Number((kids[0] as { format?: number }).format) || 0 : 0,
        textStyle: '',
        type: 'paragraph',
        version: 1,
      },
    ],
    colSpan: 1,
    direction: null,
    format: '',
    headerState: h,
    indent: 0,
    rowSpan: 1,
    type: 'tablecell',
    version: 1,
  })
  const trow = (...c: unknown[]) => ({ children: c, direction: null, format: '', indent: 0, type: 'tablerow', version: 1 })
  const table = (head: unknown[]) => ({
    children: [trow(hcell(head), hcell([run('B')])), trow(hcell([run('x')], 0), hcell([run('1')], 0))],
    direction: null,
    format: '',
    indent: 0,
    type: 'table',
    version: 1,
  })

  // Mutation: trim cell text in the comparator, or let `trimCellEdges` leave padding runs in the import.
  it('a Lexical-authored table with a fully bold / italic / code / link header cell stays editable', async () => {
    for (const head of [
      [run('A', { format: 1 })],
      [run('A', { format: 2 })],
      [run('A', { format: 16 })],
      [
        {
          children: [run('A')],
          direction: null,
          fields: { linkType: 'custom', newTab: false, url: 'https://example.test' },
          format: '',
          indent: 0,
          type: 'link',
          version: 3,
        },
      ],
    ]) {
      const post = await draftPostRaw(doc(para(text('Intro.')), table(head)))
      const md = await mdOf(post.id)
      expect(md, JSON.stringify(head).slice(0, 40)).toContain('| B |')
      const again = await update(post.id, md as string)
      expect(await mdOf(again.id)).toBe(md)
    }
  })

  it('an authored edge space in a cell cannot survive GFM: the stored body reads null (fail closed)', async () => {
    for (const s of [' A', 'A ']) {
      const post = await draftPostRaw(doc(para(text('Intro.')), table([run(s)])))
      expect(await mdOf(post.id)).toBeNull()
    }
  })

  it('direction is compared exactly: an explicit ltr (any text) is not the same as none', async () => {
    const withDir = (t: string, direction: string | null) => ({
      children: [run(t)],
      direction,
      format: '',
      indent: 0,
      textFormat: 0,
      textStyle: '',
      type: 'paragraph',
      version: 1,
    })
    expect(await mdOf((await draftPostRaw(doc(withDir('Latin words only', null)))).id)).toBe('Latin words only')
    // Mutation: fold `ltr` into none again in the comparator.
    expect(await mdOf((await draftPostRaw(doc(withDir('Latin words only', 'ltr')))).id)).toBeNull()
    expect(await mdOf((await draftPostRaw(doc(withDir('\u0645\u0631\u062d\u0628\u0627 ABC', 'ltr')))).id)).toBeNull()
    expect(await mdOf((await draftPostRaw(doc(withDir('Line\u200f', 'ltr')))).id)).toBeNull()
  })

  // Mutation: in `exportMarkdown`, skip the `firstDifference` call (return `{ markdown }`): this integration test goes RED.
  it('the read hook calls the comparator: a body the comparator refuses is null through the real read', async () => {
    const post = await draftPostRaw(doc(para(text('Intro.')), para(text('---'))))
    expect(await mdOf(post.id)).toBeNull()
  })
})

describe('stored padded tables are refused; the importer trims; a migration helper exists (final design)', () => {
  const run = (text: string, format = 0) => ({ detail: 0, format, mode: 'normal', style: '', text, type: 'text', version: 1 })
  const c = (runs: unknown[], h: number) => ({
    children: [{ children: runs, direction: null, format: '', indent: 0, textFormat: 0, textStyle: '', type: 'paragraph', version: 1 }],
    colSpan: 1,
    direction: null,
    format: '',
    headerState: h,
    indent: 0,
    rowSpan: 1,
    type: 'tablecell',
    version: 1,
  })
  const r = (...cells: unknown[]) => ({ children: cells, direction: null, format: '', indent: 0, type: 'tablerow', version: 1 })
  const tbl = (...rows: unknown[]) => ({ children: rows, direction: null, format: '', indent: 0, type: 'table', version: 1 })
  const padded = () => tbl(r(c([run(' A ')], 1), c([run(' '), run('B', 1), run(' ')], 1)), r(c([run(' x ')], 0), c([run(' 1 ')], 0)))

  // Mutation: remove `trimCellEdges` from `importMarkdown` (a cell then imports padded), or add an edge-space exception to the read path.
  it('a stored cell with edge whitespace (what the inherited importer wrote) reads null', async () => {
    expect(await mdOf((await draftPostRaw(doc(para(text('Intro.')), padded()))).id)).toBeNull()
  })

  it('the importer defines a cell as its trimmed content: 0, 1, 3 spaces and tabs all import as the bare text, bold stays one run', async () => {
    for (const row of ['|A|B|', '| A | B |', '|   A   |   B   |', '|\tA\t|\tB\t|']) {
      const post = await create(`${row}\n| --- | --- |\n| x | 1 |`)
      const root = await storedRoot(post.id)
      const cells = root.children?.[0]?.children?.[0]?.children as N[]
      expect(cells.map((k) => k.children?.[0]?.children?.map((x) => x.text))).toEqual([['A'], ['B']])
    }
    const bold = await create('| **A** | B |\n| --- | --- |\n| x | 1 |')
    const first = ((await storedRoot(bold.id)).children?.[0]?.children?.[0]?.children as N[])[0]?.children?.[0]?.children as N[]
    expect(first).toHaveLength(1)
  })

  it('the reviewer reproducer keeps three rows, exactly as the transformer parses it without any padding step', async () => {
    const post = await create('| A |\n| --- |\n|  --  |\n| B |')
    const table = (await storedRoot(post.id)).children?.[0]
    expect(table?.children).toHaveLength(3)
    expect(table?.children?.map((row) => row.children?.[0]?.children?.[0]?.children?.[0]?.text)).toEqual(['A', '  --  ', 'B'])
  })

  it('unpadLegacyTables unpads ONLY the selected tables; a one-space authored table in the same document is untouched', () => {
    const authored = tbl(r(c([run(' A')], 1), c([run('B')], 1)), r(c([run('x')], 0), c([run('1')], 0)))
    const mixedDoc = doc(padded(), authored)
    const out = unpadLegacyTables(mixedDoc, [['root', 'children', 0]], (x) => x) as typeof mixedDoc
    expect(JSON.stringify(out.root.children[0])).not.toContain('" A "')
    expect(JSON.stringify(out.root.children[1])).toBe(JSON.stringify(authored))
    // Mutation: unpad every matching table instead of the selected paths.
    expect(() => unpadLegacyTables(mixedDoc, [['root', 'children', 1]], (x) => x)).toThrow(/not a uniformly padded table/)
    expect(() => unpadLegacyTables(mixedDoc, [['root', 'children', 5]], (x) => x)).toThrow(/not a uniformly padded table/)
  })

  it('after the migration (selected path, then the headless serialisation the importer stores) the document reads as markdown', async () => {
    const field = payload.collections.posts.config.flattenedFields.find((f) => f.name === 'content')
    // biome-ignore lint/suspicious/noExplicitAny: the flattened richText field
    const editorConfig = editorConfigFactory.fromField({ field: field as any })
    const migrated = unpadLegacyTables(doc(para(text('Intro.')), padded()), [['root', 'children', 1]], (t) =>
      normaliseTable(editorConfig, t),
    )
    const post = await draftPost({ content: migrated })
    expect(await mdOf(post.id)).toContain('| A | **B** |')
  })

  it('inline code keeps its inner spaces; the divider reproducer keeps three rows', async () => {
    const code = await create('|` A`|B|\n|---|---|\n|x|1|')
    const run0 = ((await storedRoot(code.id)).children?.[0]?.children?.[0]?.children as N[])[0]?.children?.[0]?.children as N[]
    expect(run0.map((x) => x.text)).toEqual([' A'])
    const padded2 = await create('| ` A` | B |\n| --- | --- |\n| x | 1 |')
    const run1 = ((await storedRoot(padded2.id)).children?.[0]?.children?.[0]?.children as N[])[0]?.children?.[0]?.children as N[]
    expect(run1.map((x) => x.text)).toEqual([' A'])
    // Payload 3's exporter writes `A` (it trims inside code), so the stored " A" does not round-trip: the read is null,
    // never a silent rewrite. Payload 4's keeps the space, so the same body is lossless and is offered as written.
    expect(await mdOf(padded2.id)).toBe(payloadMajor >= 4 ? '| ` A` | B |\n| --- | --- |\n| x | 1 |' : null)
    const four = await create('| A |\n| --- |\n|  --  |\n| B |')
    expect((await storedRoot(four.id)).children?.[0]?.children).toHaveLength(3)
  })
})

describe('padding rewrite classification, migration scope and the fence scanner (review of #6)', () => {
  const rowOf = (n: N | undefined) => n?.children?.map((row) => row.children?.length)

  // Mutation: delete the `tableLineClass(trimmed) === 'row'` check (always return the trimmed line).
  it('a header written `|  --  |` stays a header; a whitespace-only one-cell row stays a row (not `||`)', async () => {
    const header = await create('|  --  |\n| --- |\n| x |')
    const table = (await storedRoot(header.id)).children?.[0]
    expect(table?.type).toBe('table')
    expect(table?.children).toHaveLength(2) // header row + data row, exactly as the transformer reads it unpadded
    // `|   |` must not become `||` (a paragraph between two tables): it stays a cell row, and the empty cell is then refused loudly.
    await expect(create('| A |\n| --- |\n|   |\n| B |')).rejects.toThrow(/cells cannot be empty/)
  })

  // Mutation: classify the raw line (with its trailing spaces) instead of the trailing-trimmed one.
  it('a row with trailing spaces after the final pipe stays a row: header + three body rows, then prose', async () => {
    const post = await create('| A |\n| --- |\n| x |\n| y |\n| z |  \n\nAfter.')
    const root = await storedRoot(post.id)
    expect(root.children?.map((n) => n.type)).toEqual(['table', 'paragraph'])
    expect(root.children?.[0]?.children).toHaveLength(4)
  })

  // Mutation: restore the opener-before-closer order in the scanner.
  it('a fenced block followed by a padded table: the padding of that table is consumed', async () => {
    const post = await create('```bash\necho hi\n```\n\n| A | B |\n| --- | --- |\n| x | 1 |')
    const table = (await storedRoot(post.id)).children?.find((n) => n.type === 'table')
    expect(table?.children?.[0]?.children?.map((c) => c.children?.[0]?.children?.[0]?.text)).toEqual(['A', 'B'])
    expect(rowOf(table)).toEqual([2, 2])
  })

  it('padding inside a fence is left alone', async () => {
    const post = await create('```text\n| A | B |\n```')
    const code = (await storedRoot(post.id)).children?.[0]?.fields as unknown as { code: string }
    expect(code.code).toBe('| A | B |')
  })

  // Mutation: save a whole-root normalisation in the migration (normalise the root, not the selected table).
  it('the migration changes ONLY the selected table: a list item with a stored value 10 keeps 10', async () => {
    const li = (v: number, t: string) => ({
      children: [text(t)],
      direction: null,
      format: '',
      indent: 0,
      type: 'listitem',
      value: v,
      version: 1,
    })
    const list = {
      children: [li(1, 'one'), li(10, 'ten')],
      direction: null,
      format: '',
      indent: 0,
      listType: 'number',
      start: 1,
      tag: 'ol',
      type: 'list',
      version: 1,
    }
    const field = payload.collections.posts.config.flattenedFields.find((f) => f.name === 'content')
    // biome-ignore lint/suspicious/noExplicitAny: the flattened richText field
    const editorConfig = editorConfigFactory.fromField({ field: field as any })
    const run = (text: string, f = 0) => ({ detail: 0, format: f, mode: 'normal', style: '', text, type: 'text', version: 1 })
    const c = (runs: unknown[]) => ({
      children: [{ children: runs, direction: null, format: '', indent: 0, textFormat: 0, textStyle: '', type: 'paragraph', version: 1 }],
      colSpan: 1,
      direction: null,
      format: '',
      headerState: 1,
      indent: 0,
      rowSpan: 1,
      type: 'tablecell',
      version: 1,
    })
    const legacy = {
      children: [
        { children: [c([run(' A ')])], direction: null, format: '', indent: 0, type: 'tablerow', version: 1 },
        { children: [c([run(' x ')])], direction: null, format: '', indent: 0, type: 'tablerow', version: 1 },
      ],
      direction: null,
      format: '',
      indent: 0,
      type: 'table',
      version: 1,
    }
    const original = doc(list, legacy)
    const out = unpadLegacyTables(original, [['root', 'children', 1]], (t) => normaliseTable(editorConfig, t))
    expect(JSON.stringify(out.root.children[0])).toBe(JSON.stringify(list))
    expect(JSON.stringify(out.root.children[1])).not.toContain('" A "')
    // ...and through a real save: the persisted list item still has value 10.
    const post = await draftPost({ content: out })
    const saved = (await storedRoot(post.id)).children?.[0]?.children as unknown as { value: number }[]
    expect(saved[1]?.value).toBe(10)
  })
})
