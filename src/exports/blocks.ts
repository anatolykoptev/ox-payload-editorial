// Block configs

export { hasProse, postBodyValidate, requiredProse } from '../blocks/bodyValidate.js'
export { Callout } from '../blocks/callout.js'
export { Code } from '../blocks/code.js'
export { DataTable } from '../blocks/dataTable.js'
export { MediaBlock } from '../blocks/mediaBlock.js'
export { Stats } from '../blocks/stats.js'
// Server components
export { CalloutBlock } from '../components/Callout.js'
export { CodeBlock, type CodeBlockProps } from '../components/Code.js'
export { DataTableBlock, DataTableView } from '../components/DataTable.js'
export { FIGURE_MAX_CH, type FigureFit, figureFit, figureStyle } from '../components/figure.js'
export { defaultInternalHref, Inline, type InternalHref } from '../components/Inline.js'
export { Figure, MediaBlockView, type MediaDoc } from '../components/MediaBlock.js'
export { StatsBlock, StatsHeroBand } from '../components/Stats.js'
// The variant registry: the one list every other surface derives from
export {
  CALLOUT_NAMES,
  CALLOUT_VARIANTS,
  type CalloutVariant,
  DATA_TABLE_NAMES,
  DATA_TABLE_VARIANTS,
  type DataTableVariant,
  DIRECTIVE_NAMES,
  STATS_NAME,
} from '../registry.js'
// Pure rules
export * from '../rules/postRules.js'
