import type { Block } from 'payload'

import { CODE_LANGUAGES, codeJSX } from '../markdown/codeMarkdown.js'

export const Code: Block = {
  slug: 'code',
  interfaceName: 'CodeBlock',
  // Fenced code in markdown (```lang … ```), for the MCP content lane; the option values and the aliases the
  // converter accepts live in markdown/codeMarkdown.
  jsx: codeJSX,
  fields: [
    {
      name: 'language',
      type: 'select',
      defaultValue: 'typescript',
      options: [...CODE_LANGUAGES],
    },
    {
      name: 'code',
      type: 'code',
      label: false,
      required: true,
    },
  ],
}
