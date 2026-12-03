/**
 * The ONE registry of directive variants. The admin selects, the directive parsers, the renderers' types, the
 * "stray directive" message, the generated MCP instructions and the SYNTAX.md check all derive from these tuples;
 * nothing else lists a directive name. Adding or retiring a variant is an edit here, and `test/syntax.spec.ts`
 * fails until SYNTAX.md says the same.
 */

/**
 * Callout variants. `pull` is the pull quote of the article's own words: it has no label and its text must repeat
 * a sentence of the body.
 */
export const CALLOUT_VARIANTS = [
  { name: 'finding', label: 'Finding (raised surface)' },
  { name: 'note', label: 'Note (muted, between rules)' },
  { name: 'aside', label: 'Aside (a side note in the margin; follows a paragraph)' },
  { name: 'steps', label: 'Steps (one numbered list of 2 to 5 bold-named steps)' },
  { name: 'pull', label: 'Pull quote (one sentence of the article, repeated; no label)' },
] as const

export type CalloutVariant = (typeof CALLOUT_VARIANTS)[number]['name']
export const CALLOUT_NAMES: readonly CalloutVariant[] = CALLOUT_VARIANTS.map((v) => v.name)

/** The stat strip is a block with a single name: the name is implicit and the block has no `variant` field. */
export const STATS_NAME = 'stats'

export const DATA_TABLE_VARIANTS = [
  { name: 'table', label: 'Table' },
  { name: 'bars', label: 'Bars (needs a numeric column)' },
  { name: 'compare', label: 'Compare' },
  { name: 'delta', label: 'Delta (before and after per row; numeric columns 2 and 3)' },
] as const

export type DataTableVariant = (typeof DATA_TABLE_VARIANTS)[number]['name']
export const DATA_TABLE_NAMES: readonly DataTableVariant[] = DATA_TABLE_VARIANTS.map((v) => v.name)

/** Every directive name, in the order the documents list them. */
export const DIRECTIVE_NAMES: readonly string[] = [...CALLOUT_NAMES, STATS_NAME, ...DATA_TABLE_NAMES]
