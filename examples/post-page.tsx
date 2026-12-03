// A post page: a server component for the Next.js App Router, e.g. `app/(frontend)/writing/[slug]/page.tsx`.
import config from '@payload-config'
import { notFound } from 'next/navigation'
import {
  Contents,
  ContentsObserver,
  FaqJsonLd,
  type PNode,
  PostBody,
  postOutline,
  RelatedReads,
  relatedReads,
  resolveMedia,
  Sources,
  unresolvedUploadIds,
} from 'ox-payload-editorial/body'
import { getPayload } from 'payload'

import './tokens.css' // maps the site's own tokens onto --ed-* (see tokens.css)
import 'ox-payload-editorial/styles.css'

// In a real site this is the `Post` type from `payload generate:types`.
type Post = {
  content?: { root: unknown } | null
  createdAt: string
  id: number
  relatedPosts?: number[] | null
  slug?: string | null
  title: string
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const payload = await getPayload({ config })
  const { docs } = await payload.find({ collection: 'posts', where: { slug: { equals: slug } }, limit: 1, depth: 1 })
  const post = docs[0] as unknown as Post | undefined
  if (!post?.content) notFound()

  const root = post.content.root
  const outline = postOutline(root as PNode, 'example.com') // sections, contents, sources, FAQ, reading time
  // Published reads are depth 0, so figures arrive as ids: resolve them in one query.
  const media = await resolveMedia(payload, unresolvedUploadIds(root as PNode))
  const latest = (await payload.find({ collection: 'posts', limit: 4, sort: '-createdAt' })).docs as unknown as Post[]

  return (
    <article className="post">
      <h1>{post.title}</h1>
      <FaqJsonLd id={`/writing/${slug}#faq`} items={outline.faq} />
      <Contents toc={outline.toc} />
      <ContentsObserver />
      <PostBody media={media} nodes={outline.nodes} sections={outline.sections} />
      <Sources sources={outline.sources} />
      <RelatedReads reads={relatedReads(post, [], latest, (p) => `/writing/${p.slug}`)} />
    </article>
  )
}
