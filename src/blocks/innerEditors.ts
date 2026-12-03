import {
  BoldFeature,
  InlineCodeFeature,
  ItalicFeature,
  LinkFeature,
  lexicalEditor,
  OrderedListFeature,
  ParagraphFeature,
  UnorderedListFeature,
} from '@payloadcms/richtext-lexical'

import { TableFeature } from '../compat/tableFeature.js'

/**
 * The small editors inside Callout, Stats and DataTable. No BlocksFeature, no headings, no quote,
 * no underline: that is what makes "directives do not nest" true in the admin as well as in
 * markdown, and keeps every node in them representable (`isMarkdownSafe`).
 */
const inline = () => [ParagraphFeature(), BoldFeature(), ItalicFeature(), InlineCodeFeature(), LinkFeature({})]

export const proseEditor: ReturnType<typeof lexicalEditor> = lexicalEditor({
  features: [...inline(), UnorderedListFeature(), OrderedListFeature()],
})

export const tableEditor: ReturnType<typeof lexicalEditor> = lexicalEditor({
  features: [...inline(), TableFeature()],
})
