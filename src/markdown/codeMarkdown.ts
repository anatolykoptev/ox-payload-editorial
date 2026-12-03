import type { BlockJSX } from 'payload'

/**
 * Fenced-code markdown for the `code` block (```lang … ```), so the MCP content lane can write
 * and read it. Ported from
 * @payloadcms/richtext-lexical's premade CodeBlock converter
 * (dist/features/blocks/premade/CodeBlock/converter.js, 3.93.0) (`codeConverter`): it is marked @internal/@experimental and re-exported only through
 * the package's client bundle as `codeConverterClient`, which a server-side block config cannot
 * import. Changes on top of the port:
 *
 * - the fence language is normalized onto the select's options (`CODE_LANGUAGES`): aliases like
 *   `ts` and `sh` map over, and anything unknown becomes `text` instead of failing validation;
 * - `text` exports as a bare fence, so a plain block round-trips as one;
 * - two upstream bugs that silently corrupt on a round trip are fixed: the info string is captured
 *   whole, up to whitespace or a backtick (upstream's `(\w+)?` leaves `++`, `#`, `-session` …
 *   inside the fence, where they land in the code body), and export always uses the multi-line
 *   form (upstream's one-line "```code```" for `text` re-imports with the unset capture
 *   stringified onto the code: "undefined$ npm i -g x").
 */

export const CODE_LANGUAGES = [
  { label: 'Typescript', value: 'typescript' },
  { label: 'Javascript', value: 'javascript' },
  { label: 'CSS', value: 'css' },
  { label: 'YAML', value: 'yaml' },
  { label: 'Bash', value: 'bash' },
  { label: 'JSON', value: 'json' },
  { label: 'Plain text', value: 'text' },
] as const

const CANONICAL = new Set<string>(CODE_LANGUAGES.map((language) => language.value))

/** Spellings an agent is likely to send that are not option values. */
const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  md: 'text',
  plaintext: 'text',
  sh: 'bash',
  shell: 'bash',
  ts: 'typescript',
  tsx: 'typescript',
  txt: 'text',
  yml: 'yaml',
  zsh: 'bash',
}

const toLanguage = (raw: string | undefined): string => {
  const key = (raw ?? '').toLowerCase()
  if (CANONICAL.has(key)) return key
  return LANGUAGE_ALIASES[key] ?? 'text'
}

/**
 * Whether `code` has a line the markdown parser would read as a fence — one starting with
 * three backticks (after optional spaces/tabs, `customStartRegex`) or ending with them
 * (`customEndRegex`). Export would split the block there and corrupt what follows, so the
 * markdown companion refuses such a block instead of trying to escape it.
 */
export const hasFenceLine = (code: string): boolean => code.split('\n').some((line) => /^[ \t]*```/.test(line) || /```$/.test(line))

export const codeJSX: BlockJSX = {
  // The info string runs to the first whitespace or backtick, whole: `c++`, `shell-session`.
  customStartRegex: /^[ \t]*```([^\s`]*)/,
  customEndRegex: { optional: true, regExp: /[ \t]*```$/ },
  doNotTrimChildren: true,
  export: ({ fields }) => {
    // 'text' is the absence of a language, so it exports as a bare fence and round-trips exactly.
    // Always the multi-line form: the one-line "```code```" re-imports with the info-string
    // capture glued onto the code, which is "undefined<code>" when nothing was captured.
    const language = fields.language === 'text' ? '' : ((fields.language as string | undefined) ?? '')
    const code = (fields.code as string | undefined) ?? ''
    return `\`\`\`${language}\n${code}\n\`\`\``
  },
  import: ({ children, closeMatch, openMatch }) => {
    const language = openMatch?.[1] ?? ''
    // Removed first and last \n from children if present
    if (children.startsWith('\n')) {
      children = children.slice(1)
    }
    if (children.endsWith('\n')) {
      children = children.slice(0, -1)
    }
    // A fence that opens and closes on one line carries no language: "```code```" is all code,
    // and the capture is its first word, so it goes back onto the code verbatim.
    const isSingleLineAndComplete = !!closeMatch && !children.includes('\n') && openMatch?.input?.trim() !== `\`\`\`${language}`
    if (isSingleLineAndComplete) {
      return {
        code: language + (children?.length ? children : ''),
        language: 'text',
      }
    }
    return {
      code: children,
      language: toLanguage(language),
    }
  },
}
