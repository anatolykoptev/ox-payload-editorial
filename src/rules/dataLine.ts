/**
 * The ONE matcher of a data block's `Note: ` / `Source: ` line. The markdown importer (`spaceDirectives`), the write
 * and read validator (`dataTailProblem`) and the renderer (`dataLines`) all call this, so a change to the prefix
 * (its words or its spacing) moves all three at once instead of leaving a tail one of them no longer recognises.
 */
export type DataLineWord = 'Note' | 'Source'

const DATA_LINE_PREFIX = /^(Note|Source): /

/** `Note` or `Source` when the text opens a data line, else null. */
export const dataLineWord = (text: string): DataLineWord | null => (DATA_LINE_PREFIX.exec(text)?.[1] as DataLineWord | undefined) ?? null
