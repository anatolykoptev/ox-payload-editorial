export const RELATED_MAX = 3
export const RELATED_FALLBACK = 2

/** The fields of a post the reads need. A site's own `Post` type satisfies it structurally. */
export type RelatedSource = {
  createdAt: string
  excerpt?: null | string
  id: number | string
  kicker?: null | string
  meta?: { description?: null | string } | null
  publishedAt?: null | string
  slug?: null | string
  title: string
}

export type RelatedRead = { date: string; dek: string; href: string; kicker: string | null; title: string }

/**
 * The reads offered after a post: the editor's `relatedPosts` choice in its own order (at most three, never the post
 * itself), else the two most recent other published posts, else nothing. `picked` and `latest` are PUBLISHED
 * documents only (the caller's cached reads), so a draft or an unpublished post chosen in the admin drops out here
 * instead of linking to a 404. `href` is the site's URL for a post: the package owns no URL scheme.
 */
export const relatedReads = <P extends RelatedSource>(
  post: { id: number | string; relatedPosts?: (number | string | { id: number | string })[] | null },
  picked: P[],
  latest: P[],
  href: (post: P) => string,
): RelatedRead[] => {
  const read = (p: P): RelatedRead => ({
    date: p.publishedAt ?? p.createdAt,
    dek: p.excerpt || p.meta?.description || '',
    href: href(p),
    kicker: p.kicker || null,
    title: p.title,
  })
  const chosen = (post.relatedPosts ?? []).map((r) => (typeof r === 'object' ? r.id : r))
  const byId = new Map(picked.map((p) => [p.id, p]))
  const editors = chosen.flatMap((id) => byId.get(id) ?? []).filter((p) => p.id !== post.id && p.slug)
  if (editors.length) return editors.slice(0, RELATED_MAX).map(read)
  return latest
    .filter((p) => p.id !== post.id && p.slug)
    .slice(0, RELATED_FALLBACK)
    .map(read)
}
