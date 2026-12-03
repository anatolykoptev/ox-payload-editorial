import { describe, expect, it } from 'vitest'

import { type RelatedSource, relatedReads } from '../src/relatedReads.js'

type Post = RelatedSource & { relatedPosts?: number[] }
const post = (id: number, over: Partial<Post> = {}): Post => ({
  createdAt: '2026-11-01T00:00:00.000Z',
  id,
  publishedAt: `2026-12-0${id}T00:00:00.000Z`,
  slug: `p${id}`,
  title: `Post ${id}`,
  ...over,
})
const href = (p: RelatedSource) => `/writing/${p.slug}`

/**
 * Falsification: in `relatedReads`, return `latest` first (ignore the editor's pick): "the editor pick wins, in its
 * own order" goes RED. Drop the `!== post.id` filter on `latest`: "never the post itself" goes RED. Hard-code a URL
 * prefix instead of calling `href`: "the site owns the URL" goes RED.
 */
describe('relatedReads', () => {
  const self = { id: 1, relatedPosts: undefined as number[] | undefined }
  it('the editor pick wins, in its own order, at most three, never the post itself', () => {
    const picked = [post(2), post(3), post(4), post(5), post(1)]
    const out = relatedReads({ id: 1, relatedPosts: [4, 2, 1, 3, 5] }, picked, [post(9)], href)
    expect(out.map((r) => r.href)).toEqual(['/writing/p4', '/writing/p2', '/writing/p3'])
  })
  it('a pick that is not published (absent from the published read) drops out; all dropped falls back to the latest', () => {
    expect(relatedReads({ id: 1, relatedPosts: [7] }, [], [post(3), post(2), post(4)], href).map((r) => r.title)).toEqual([
      'Post 3',
      'Post 2',
    ])
  })
  it('with no pick, the two latest others, never this post', () => {
    expect(relatedReads(self, [], [post(1), post(3), post(2), post(4)], href).map((r) => r.title)).toEqual(['Post 3', 'Post 2'])
  })
  it('nothing else published: nothing to read', () => {
    expect(relatedReads(self, [], [post(1)], href)).toEqual([])
  })
  it('carries the kicker, the dek (excerpt, else meta description) and the date', () => {
    const [r] = relatedReads(self, [], [post(2, { excerpt: 'A dek.', kicker: 'Open source' })], href)
    expect(r).toMatchObject({ date: '2026-12-02T00:00:00.000Z', dek: 'A dek.', kicker: 'Open source', title: 'Post 2' })
  })
  it('the site owns the URL: the href callback decides it', () => {
    expect(relatedReads(self, [], [post(2)], (p) => `https://example.test/blog/${p.slug}`)[0]?.href).toBe('https://example.test/blog/p2')
  })
})
