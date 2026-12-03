import type { Block } from 'payload'

import { directiveJSX } from '../markdown/directive.js'
import { STATS_NAME } from '../registry.js'
import { proseEditor } from './innerEditors.js'

export const Stats: Block = {
  slug: 'stats',
  interfaceName: 'StatsBlock',
  // `:::stats` + a `-` list of `**value** label` + `:::`; see SYNTAX.md.
  jsx: directiveJSX([STATS_NAME]),
  fields: [
    {
      name: 'content',
      type: 'richText',
      admin: { description: 'One bullet list, 1 to 4 items, each "**value** label".' },
      editor: proseEditor,
      label: false,
      required: true,
    },
  ],
}
