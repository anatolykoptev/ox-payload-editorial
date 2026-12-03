import type { BlockJSX } from 'payload'

import { dataLineWord } from '../rules/dataLine.js'

/**
 * `:::name [Title]` … `:::` markdown for the editorial blocks (Callout, Stats, DataTable). Chosen over a fence (```callout is taken: `codeJSX` matches any info string and maps
 * unknown ones to `text`) and over Payload's JSX form (`<Callout>`: its parser counts every `<` in
 * the body as a nested tag, so prose like `p < 0.05` breaks it). See SYNTAX.md.
 *
 * Directives do not nest: the closing line is the first bare `:::`, and the inner editors have no
 * BlocksFeature, which makes that true in the admin as well.
 */
export const directiveJSX = (names: readonly string[]): BlockJSX => ({
  customStartRegex: new RegExp(`^:::(${names.join('|')})(?:[ \\t]+(.*))?$`),
  customEndRegex: /^:::[ \t]*$/,
  export: ({ fields, lexicalToMarkdown }) => {
    // A block with a single name (Stats) has no `variant` field: the name is implicit.
    const name = (fields.variant as string | undefined) ?? names[0]
    const title = typeof fields.title === 'string' && fields.title ? ` ${fields.title}` : ''
    const body = fields.content
      ? lexicalToMarkdown({ editorState: fields.content as Parameters<typeof lexicalToMarkdown>[0]['editorState'] })
      : ''
    return `:::${name}${title}\n\n${body}\n\n:::`
  },
  import: ({ children, openMatch, markdownToLexical }) => ({
    ...(names.length > 1 ? { variant: openMatch?.[1] } : {}),
    title: openMatch?.[2]?.trim() || undefined,
    content: markdownToLexical({ markdown: children.trim() }),
  }),
})

/**
 * Fence tracking in the importer's own terms (`codeJSX`): a line opens a fence when it starts with
 * three backticks and does not close on the same line; while open, any line ENDING in three
 * backticks closes it. (`hasFenceLine` tests the same two shapes.)
 */
const OPENS_FENCE = (line: string) => /^[ \t]*```/.test(line) && !line.replace(/^[ \t]*```/, '').includes('```')
const CLOSES_FENCE = (line: string) => /```[ \t]*$/.test(line)

/**
 * THE fence scanner (the importer's own classification of `codeJSX`), shared by `spaceDirectives`, the cell-padding pass and
 * `assertFencesBalanced`. While a fence is open only a closer can end it (checked FIRST: a bare closing \`\`\` line also looks
 * like an opener); `inFence` is the state before the line, `fenced` after it, so a fence line itself is `inFence || fenced`.
 */
export const fenceStep = (line: string, fenced: boolean): { fenced: boolean; inFence: boolean } => {
  if (fenced) return { fenced: !CLOSES_FENCE(line), inFence: true }
  return { fenced: OPENS_FENCE(line), inFence: false }
}

/**
 * Puts one blank line before and after every line that starts with `:::`, outside code fences, and
 * collapses runs of blank lines. Without it Lexical's `normalizeMarkdown` joins `:::note`, the body
 * and `:::` into one paragraph and no block is created. Export always writes the blank lines, so
 * this only matters on write.
 */
export const spaceDirectives = (markdown: string, dataNames: readonly string[] = []): string => {
  const out: string[] = []
  let fenced = false
  let inData = false
  for (const line of markdown.split('\n')) {
    const step = fenceStep(line, fenced)
    const inFence = step.inFence
    fenced = step.fenced
    // Inside a data directive (`dataNames`): a `Note: ` or `Source: ` line directly under the table or
    // under the other line is its own paragraph. Without the blank line the first would join the
    // table as a ragged row and the second would join the first as a line break.
    if (!inFence && !fenced) {
      if (line.startsWith(':::')) inData = dataNames.length > 0 && new RegExp(`^:::(${dataNames.join('|')})(?:[ \\t]|$)`).test(line)
      else if (inData && dataLineWord(line) !== null && out.length && out[out.length - 1]!.trim() !== '') out.push('')
    }
    if (!inFence && !fenced && line.startsWith(':::')) {
      if (out.length && out[out.length - 1]!.trim() !== '') out.push('')
      out.push(line.trimEnd())
      out.push('')
    } else {
      // Blank lines inside a fence are code: never collapsed.
      if (!inFence && line.trim() === '' && out.length && out[out.length - 1] === '') continue
      out.push(line)
    }
  }
  return out.join('\n').trim()
}
