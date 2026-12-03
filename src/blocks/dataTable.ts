import type { Block } from 'payload'

import { directiveJSX } from '../markdown/directive.js'
import { DATA_TABLE_NAMES, DATA_TABLE_VARIANTS } from '../registry.js'
import { tableEditor } from './innerEditors.js'

export const DataTable: Block = {
  slug: 'dataTable',
  interfaceName: 'DataTableBlock',
  // `:::table|bars|compare|delta [Caption]` wrapping one GFM table, then an optional `Note: ` and
  // `Source: ` line; see SYNTAX.md.
  jsx: directiveJSX(DATA_TABLE_NAMES),
  fields: [
    {
      name: 'variant',
      type: 'select',
      // The first registry entry is the default: renaming it renames the default with it.
      defaultValue: DATA_TABLE_VARIANTS[0].name,
      options: DATA_TABLE_VARIANTS.map((v) => ({ label: v.label, value: v.name })),
      required: true,
    },
    {
      name: 'title',
      type: 'text',
      admin: { description: 'Optional caption. Plain text: no links, no inline code.' },
    },
    { name: 'content', type: 'richText', editor: tableEditor, label: false, required: true },
  ],
}
