import { CALLOUT_NAMES, DATA_TABLE_NAMES, STATS_NAME } from './registry.js'

export type DirectiveNames = { callout: readonly string[]; dataTable: readonly string[]; stats: string }

/**
 * The editorial part of an MCP server's `instructions`, GENERATED from the registry: the directive list is the
 * variant tuples, so renaming or retiring a variant changes this text and never leaves a retired name in the
 * instructions. `docs` is where the site publishes SYNTAX.md; `names` exists so a test can prove the list is derived.
 */
export const editorialInstructions = (opts: { docs?: string; names?: DirectiveNames } = {}): string => {
  const { callout, dataTable, stats } = opts.names ?? { callout: CALLOUT_NAMES, dataTable: DATA_TABLE_NAMES, stats: STATS_NAME }
  const names = [...callout, stats, ...dataTable].map((n) => `\`:::${n}\``).join('/')
  return `Post markdown beyond plain text (tables, ${names} directives closed by a bare \`:::\`, \`![alt](media:ID "Caption")\`): follow ${opts.docs ?? 'SYNTAX.md'}; a rule break is a 400 that names the rule.`
}
