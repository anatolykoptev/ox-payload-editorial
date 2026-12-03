import type { Validate } from 'payload'

import { bodySections, type PNode, statItems, statSource } from '../rules/postRules.js'

type ProseNode = { children?: ProseNode[]; text?: unknown; type?: string }

/** Empty containers prove nothing; any other node (upload, block, rule) is substance. */
const EMPTYABLE = new Set(['heading', 'linebreak', 'list', 'listitem', 'paragraph', 'quote', 'root', 'tab', 'text'])

const hasSubstance = (nodes?: ProseNode[]): boolean =>
  (nodes ?? []).some((node) => {
    if (typeof node?.text === 'string') return node.text.trim().length > 0
    if (node?.type && !EMPTYABLE.has(node.type)) return true
    return hasSubstance(node?.children)
  })

/**
 * Validator for required lexical prose: `required: true` alone passes several empty paragraphs
 * or a paragraph of whitespace.
 */
export const requiredProse =
  (what: string): Validate =>
  (value: unknown) =>
    hasSubstance((value as { root?: ProseNode })?.root?.children)
      ? true
      : `${what} is empty. Blank lines and spaces satisfy the field but not a reader.`

/**
 * Whether optional prose has anything to render: an emptied lexical field is still a truthy
 * object. A type predicate so the narrowing survives into JSX.
 */
export const hasProse = <T>(value: T): value is NonNullable<T> => hasSubstance((value as { root?: ProseNode })?.root?.children)

const prose = requiredProse('The body')

/**
 * The post body's publish gate: real prose (`requiredProse`), and every stat in a `:::stats` block
 * must be findable in the body. A stat strip states a number more loudly than the sentence it came
 * from (every stat number links or anchors to something the reader can verify), so each of its figures has to appear verbatim, all of one stat's figures in one section;
 * the renderer links the stat to that section. Drafts skip validation, so a draft may hold a stat
 * that fails this; the owner's Publish click is where it bites.
 */
export const postBodyValidate: Validate = (value, options) => {
  const base = prose(value, options)
  if (base !== true) return base
  const nodes = ((value as { root?: PNode } | null)?.root?.children ?? []) as PNode[]
  const stats = nodes.filter((n) => n.type === 'block' && n.fields?.blockType === 'stats')
  if (!stats.length) return true
  // A leading strip is hoisted out of the body; its own words must not count as a source.
  const body = nodes[0]?.type === 'block' && nodes[0].fields?.blockType === 'stats' ? nodes.slice(1) : nodes
  const sections = bodySections(body)
  for (const block of stats) {
    const list = (block.fields?.content as { root?: PNode } | undefined)?.root?.children?.[0]
    for (const item of statItems(list) ?? []) {
      if (!statSource(item.value, sections)) {
        return `Stat "${item.value}": every figure in a stat must appear verbatim in one section of the body (under a "##" heading), so the strip can link to where the reader can verify it.`
      }
    }
  }
  return true
}
