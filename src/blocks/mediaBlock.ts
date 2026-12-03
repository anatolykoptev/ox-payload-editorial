import type { Block } from 'payload'

/** A figure placed by the admin (no markdown form: the markdown lane's figure is an `upload` node, `![alt](media:ID)`). */
export const MediaBlock: Block = {
  slug: 'mediaBlock',
  interfaceName: 'MediaBlock',
  fields: [
    {
      name: 'media',
      type: 'upload',
      relationTo: 'media',
      required: true,
    },
  ],
}
