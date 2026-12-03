# Rendering a post body

The components are React server components for an App Router page. Nothing imports `next`, so `next` is an optional
peer. [examples/post-page.tsx](../examples/post-page.tsx) is a complete page.

```tsx
import {
  Contents, ContentsObserver, FaqJsonLd, PostBody, RelatedReads, Sources,
  postOutline, relatedReads, resolveMedia, unresolvedUploadIds,
} from 'ox-payload-editorial/body'
import 'ox-payload-editorial/styles.css'

const root = post.content.root
const outline = postOutline(root, 'example.com') // sections, contents, sources, FAQ, reading minutes, a hoisted leading stat strip
const media = await resolveMedia(payload, unresolvedUploadIds(root)) // published reads are depth 0: figures arrive as ids

<FaqJsonLd id={`${url}#faq`} items={outline.faq} />
<Contents toc={outline.toc} />
<ContentsObserver />
<PostBody media={media} nodes={outline.nodes} sections={outline.sections} />
<Sources sources={outline.sources} />
<RelatedReads reads={relatedReads(post, picked, latest, (p) => `/writing/${p.slug}`)} />
```

`postOutline` does one pass over the body and returns everything the page shell needs. The second argument is your
site's host: links to other hosts become the sources list.

![A code block and an FAQ, drawn by the components](assets/code-and-faq.png)

## Options

- `PostBody` takes an optional `internalHref(collection, slug)` for links to documents picked in the admin. The default
  is `/<collection>/<slug>`.
- `PostBody` takes an optional `renderOtherBlock(blockType, fields)` for a block outside the editorial set (one of your
  own). Without it such a block renders nothing.
- A leading `:::stats` block is hoisted into `outline.hoisted`. Draw it as a full-width band with `StatsHeroBand`
  from `ox-payload-editorial/blocks`, or leave it to `PostBody`, which renders any stat strip in place.
- `ContentsObserver` is a small client component that marks the current section in `Contents`. Everything else is a
  server component, except the code block's copy button.

## Entry points

| Entry                             | Holds                                                                                                                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ox-payload-editorial/plugin`     | `editorialPlugin`, `editorialFields`, `editorialBodyField`, `relatedPostsField`, `editorialInstructions`                                                                                 |
| `ox-payload-editorial/body`       | `PostBody`, `Contents`, `ContentsObserver`, `Sources`, `FaqJsonLd` and `faqPageLd`, `RelatedReads`, `relatedReads`, `resolveMedia`, `postOutline`                                        |
| `ox-payload-editorial/blocks`     | the `Callout`, `Stats`, `DataTable`, `Code` and `MediaBlock` configs, the variant registry, the pure rules (`postRules`), `postBodyValidate`, the server components                      |
| `ox-payload-editorial/markdown`   | `markdownCompanion`, `isMarkdownSafe`, `blockUnsafe`, `postBlockProblem`, `directiveJSX`, `spaceDirectives`, the code and media-upload markdown, `dataLineWord`, `editorialInstructions` |
| `ox-payload-editorial/styles.css` | the stylesheet, see [tokens](tokens.md)                                                                                                                                                  |
| `ox-payload-editorial/SYNTAX.md`  | the authoring reference                                                                                                                                                                  |

## Placing the fields yourself

`editorialPlugin` appends the body, the markdown companion and (optionally) the related-posts relationship to the
listed collections, skipping any field the collection already has. To put them elsewhere (in a tab, after your own
fields), spread `editorialFields('posts', { related: 'relatedPosts' })` into the collection's `fields`.

If a collection already has a field named `content` that `editorialBodyField` did not build, the plugin throws at
config time. It cannot see an editor's features, and a markdown table written to an editor without the table feature
would silently become a paragraph of pipes. Build the field with `editorialBodyField('content')`, or pass
`acceptExistingBody: true` when your editor has the table feature and the Callout, Stats, DataTable and Code blocks.

## What stays per site

Page-builder and landing blocks, the post page chrome (kicker row, hero placement, grid tracks, the author card),
tokens and fonts, share cards, and any block of your own. The legacy Banner block is not ported: new content uses the
Callout.
