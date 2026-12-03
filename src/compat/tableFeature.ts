import * as lexical from '@payloadcms/richtext-lexical'

/**
 * Payload 3 ships the GFM table feature as `EXPERIMENTAL_TableFeature`; Payload 4 renames it to `TableFeature` and drops
 * the old name (migration guide, "Lexical table support is no longer experimental"). The feature itself and the stored
 * content are the same, so this is the one place that picks the export that exists. Everything else imports from here.
 */
type TableFeatureFactory = () => ReturnType<typeof lexical.HorizontalRuleFeature>

const exports = lexical as unknown as { TableFeature?: TableFeatureFactory; EXPERIMENTAL_TableFeature?: TableFeatureFactory }

const factory = exports.TableFeature ?? exports.EXPERIMENTAL_TableFeature
if (!factory) {
  throw new Error('@payloadcms/richtext-lexical exports neither TableFeature (Payload 4) nor EXPERIMENTAL_TableFeature (Payload 3)')
}

export const TableFeature: TableFeatureFactory = factory
