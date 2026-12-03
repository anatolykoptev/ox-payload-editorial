import { DIRECTIVE_NAMES } from './registry.js'

/**
 * The editorial part of an MCP server's `instructions`, GENERATED from the registry: the directive list IS
 * `DIRECTIVE_NAMES`, in its order, so renaming or retiring a variant changes this text and never leaves a retired name
 * in the instructions. `docs` is where the site publishes SYNTAX.md; `names` exists so a test can prove the list is derived.
 */
export const editorialInstructions = (opts: { docs?: string; names?: readonly string[] } = {}): string => {
  const names = (opts.names ?? DIRECTIVE_NAMES).map((n) => `\`:::${n}\``).join('/')
  return `Post markdown beyond plain text (tables, ${names} directives closed by a bare \`:::\`, \`![alt](media:ID "Caption")\`): follow ${opts.docs ?? 'SYNTAX.md'}; a rule break is a 400 that names the rule.`
}
