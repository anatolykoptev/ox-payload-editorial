# Ox Editorial for Payload

Editorial content blocks for [Payload CMS](https://payloadcms.com) 3: one markdown and directive lane, callouts,
stat strips, data tables, pull quotes and the post-body shapes (lead with a drop cap, ledger, FAQ, sources, contents),
styled by site tokens. An AI agent writing content never has to think how to format or integrate a block: it writes
the [syntax](SYNTAX.md) into one `markdown` field; each site restyles the result by mapping a dozen CSS tokens.

- **One lane.** `markdownCompanion` converts markdown to the field's own Lexical state and back, with the directive
  grammar (`:::finding`, `:::stats`, `:::delta` ...) and a 400 that names the rule an agent broke.
- **One registry.** The directive variants are defined once; the admin selects, the parsers, the renderers, the
  generated MCP instructions and the SYNTAX.md check all derive from it.
- **Rules at the source.** A pull quote can only repeat a sentence of the article (on whole words), a stat must be
  findable in the body, a delta cell is read whole (currency is a unit), a data tail is plain text.
- **No site in it.** Every rule in the stylesheet reads `--ed-*` tokens; fonts, colours and URLs stay the site's.

## Install

```sh
pnpm add ox-payload-editorial
```

Peers: `payload` and `@payloadcms/richtext-lexical` ^3.93, `react` and `react-dom` ^19.3 (`next` is optional: the
components are server components that run in an App Router page, and nothing imports `next`). `prism-react-renderer`
is a dependency of the code block.

## Add it to a site

```ts
// payload.config.ts
import { editorialPlugin } from 'ox-payload-editorial/plugin'

export default buildConfig({
  // ...
  plugins: [editorialPlugin({ collections: { posts: { related: 'relatedPosts' } } })],
})
```

That appends to `posts` the body field `content` (Callout, Stats, DataTable, Code and MediaBlock blocks, tables,
`![alt](media:ID "Caption")` figures, the publish gate), its markdown companion `markdown` and the `relatedPosts`
relationship, skipping any field the collection already has. To place them yourself (in a tab, after your own
fields), spread `editorialFields('posts', { related: 'relatedPosts' })` into the collection's `fields`.

Render the body in a server component:

```tsx
import { Contents, ContentsObserver, FaqJsonLd, PostBody, RelatedReads, Sources, relatedReads, postOutline, resolveMedia, unresolvedUploadIds } from 'ox-payload-editorial/body'
import 'ox-payload-editorial/styles.css'

const root = post.content.root
const outline = postOutline(root, 'example.com') // sections, toc, sources, faq, reading minutes, a hoisted leading stat strip
const media = await resolveMedia(payload, unresolvedUploadIds(root)) // published reads are depth 0: figures arrive as ids

<FaqJsonLd id={`${url}#faq`} items={outline.faq} />
<Contents toc={outline.toc} />
<ContentsObserver />
<PostBody media={media} nodes={outline.nodes} sections={outline.sections} />
<Sources sources={outline.sources} />
<RelatedReads reads={relatedReads(post, picked, latest, (p) => `/writing/${p.slug}`)} />
```

`PostBody` takes an optional `internalHref(collection, slug)` for links to documents picked in the admin (the default
is `/<collection>/<slug>`) and an optional `renderOtherBlock(blockType, fields)` for a block outside the editorial set (the
legacy Banner, a site's own); without it such a block renders nothing. A leading `:::stats` block is hoisted into `outline.hoisted`: draw it with `StatsHeroBand`
from `ox-payload-editorial/blocks`, or leave it to `PostBody`, which renders any stat strip in place.

### MCP instructions

Put the generated sentence in the MCP server's `instructions` so it can never name a retired directive:

```ts
import { editorialInstructions } from 'ox-payload-editorial/plugin'

serverOptions: {
  instructions: [`...your lane's rules...`, editorialInstructions({ docs: 'docs/content-blocks.md' })].join(' ')
}
```

`SYNTAX.md` ships in the package (`ox-payload-editorial/SYNTAX.md`): copy it to the site's docs or link it.

## Tokens

Import `ox-payload-editorial/styles.css`, then map the site's own tokens once, on any element above the content:

```css
.post {
  --ed-ink: var(--site-ink);
  --ed-ink-strong: var(--site-ink-strong);
  --ed-ink-mute: var(--site-ink-mute);
  --ed-canvas: var(--site-paper);
  --ed-canvas-sunken: var(--site-paper-sunken);
  --ed-hairline: var(--site-rule);
  --ed-hairline-strong: var(--site-rule-strong);
  --ed-display: var(--site-font-sans);
  --ed-text: var(--site-font-serif);
  --ed-mono: var(--site-font-mono);
  --ed-measure: 34em;
}
```

Defaults (neutral ink on white, system faces) sit on `:where(:root)` and lose to any mapping.

| Token                                    | What it colours or sets                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `--ed-ink`                               | running text, table cells                                                            |
| `--ed-ink-strong`                        | headings, figures, strong rules, the end mark                                        |
| `--ed-ink-mute`                          | labels, captions, notes, quiet links                                                 |
| `--ed-ink-faint`                         | the faintest rule: a stat source's underline                                         |
| `--ed-ink-body`                          | the delta plot's connecting line                                                     |
| `--ed-canvas`                            | the page; the label under a scrolling table                                          |
| `--ed-canvas-sunken`                     | the finding panel, code blocks, inline code                                          |
| `--ed-hairline`, `--ed-hairline-strong`  | a rule between rows; the rule under a header                                         |
| `--ed-display`, `--ed-text`, `--ed-mono` | headings and interface; reading text; figures and code                               |
| `--ed-measure`                           | the reading measure (default `34em`)                                                 |
| `--ed-gap`, `--ed-gap-p`, `--ed-open`    | the column gap; the gap between blocks of text; the gap between sections             |
| `--ed-full-bleed`                        | how far a five-column table reaches left of the text track (default `0px`)           |
| `--ed-band-advance`                      | the hero band figure's width budget per character, in em (raise it for a wider face) |

Classes are all `ed-` prefixed (`ed-body`, `ed-callout`, `ed-stats`, `ed-data` ...); the stylesheet scopes nothing to a
site class, so there is nothing to override.

## Exports

| Entry                             | Holds                                                                                                                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ox-payload-editorial/markdown`   | `markdownCompanion`, `isMarkdownSafe`, `blockUnsafe`, `postBlockProblem`, `directiveJSX`, `spaceDirectives`, the code and media-upload markdown, `dataLineWord`, `editorialInstructions` |
| `ox-payload-editorial/blocks`     | the `Callout`, `Stats`, `DataTable`, `Code` and `MediaBlock` configs, the variant registry, the pure rules (`postRules`), `postBodyValidate`, the server components                      |
| `ox-payload-editorial/body`       | `PostBody`, `Contents`, `ContentsObserver`, `Sources`, `FaqJsonLd` and `faqPageLd`, `RelatedReads`, `relatedReads`, `resolveMedia`, `postOutline`                                        |
| `ox-payload-editorial/plugin`     | `editorialPlugin`, `editorialFields`, `editorialBodyField`, `relatedPostsField`, `editorialInstructions`                                                                                 |
| `ox-payload-editorial/styles.css` | the stylesheet                                                                                                                                                                           |
| `ox-payload-editorial/SYNTAX.md`  | the authoring reference                                                                                                                                                                  |

## What stays per site

Page-builder and landing blocks, the post page chrome (kicker row, hero placement, grid tracks, the author card), tokens
and fonts, share cards, and any block of the site's own. The legacy Banner block is not ported: new content uses the
Callout.

## Development

```sh
pnpm install
pnpm test -- test/postRules.spec.ts   # scoped tests; the round-trip suite boots a real Payload on a temp sqlite file
make preflight                         # lint, typecheck, test, build, export check: what CI runs
```

[CLAUDE.md](CLAUDE.md) has the layout and the rules that are easy to break. Licensed under Apache-2.0.
