import type { Payload } from 'payload'

import type { PNode } from './rules/postRules.js'

/** What a figure needs from a media document. */
export type PostMedia = {
  alt?: null | string
  height?: null | number
  id: number | string
  mimeType?: null | string
  url?: null | string
  width?: null | number
}

/**
 * Media ids of the upload nodes whose `value` is still an id. Published reads are `depth: 0`, so a markdown figure
 * arrives as `value: 123`, not as a document; a draft read at depth populates it. Only unresolved ones are returned.
 */
export const unresolvedUploadIds = (root: PNode | undefined): (number | string)[] => {
  const ids = new Set<number | string>()
  const walk = (n: PNode & { relationTo?: string; value?: unknown }) => {
    if (n.type === 'upload' && n.relationTo === 'media' && (typeof n.value === 'number' || typeof n.value === 'string')) {
      ids.add(n.value)
    }
    for (const c of n.children ?? []) walk(c)
  }
  if (root) walk(root)
  return [...ids]
}

/** One query for every figure of a post. Media is public in the usual setup; access control stays on (`overrideAccess: false`). */
export const resolveMedia = async (payload: Pick<Payload, 'find'>, ids: (number | string)[]): Promise<Map<number | string, PostMedia>> => {
  if (!ids.length) return new Map()
  const { docs } = await payload.find({
    collection: 'media',
    depth: 0,
    limit: ids.length,
    overrideAccess: false,
    pagination: false,
    where: { id: { in: ids } },
  })
  return new Map((docs as PostMedia[]).map((d) => [d.id, d]))
}
