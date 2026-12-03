import type { Block } from 'payload'

import { directiveJSX } from '../markdown/directive.js'
import { CALLOUT_NAMES, CALLOUT_VARIANTS } from '../registry.js'
import { proseEditor } from './innerEditors.js'

export const Callout: Block = {
  slug: 'callout',
  interfaceName: 'CalloutBlock',
  // `:::finding|note|aside|steps|pull [Label]` … `:::`; see SYNTAX.md.
  jsx: directiveJSX(CALLOUT_NAMES),
  fields: [
    {
      name: 'variant',
      type: 'select',
      // The first registry entry is the default: renaming it renames the default with it.
      defaultValue: CALLOUT_VARIANTS[0].name,
      options: CALLOUT_VARIANTS.map((v) => ({ label: v.label, value: v.name })),
      required: true,
    },
    {
      name: 'title',
      type: 'text',
      admin: { description: 'Optional label. Plain text: no links, no inline code. A pull quote has none.' },
    },
    { name: 'content', type: 'richText', editor: proseEditor, label: false, required: true },
  ],
}
