# The round-trip guard

A post body is stored as a Lexical document. Agents and authors want to read and write it as markdown. Markdown cannot
say everything Lexical can, so a naive converter loses content without telling anyone. This page describes how
`markdownCompanion` (the field behind `markdown`) stops that loss. The authoring syntax is in
[SYNTAX.md](../SYNTAX.md).

## The guarantee

A document is offered as markdown only if importing that markdown again gives back exactly the stored content.
Otherwise `markdown` reads `null`, and a markdown write to that document is refused. The package never rewrites a body
into something markdown happens to be able to hold.

## Write path

A request that sends `markdown` and no `content` goes through the `beforeValidate` hook of the companion field:

1. **The stored body is checked first.** If the document already holds something markdown cannot carry, the write is
   refused with a 400 that says to edit `content` instead. Without this check, one markdown write would flatten a body
   that an editor had built by hand.
2. **The markdown is imported.** Line endings are normalised, code fences must balance, blank lines are put around every
   `:::` line, and table cells lose the padding spaces beside their pipes. The result is converted with the target
   field's own editor configuration, so the enabled features decide which nodes exist.
3. **The result is validated.** The editorial rules (a pull quote repeats a sentence of the article, a table has no
   empty cell, an aside follows a paragraph and so on) run on the converted tree, not on the text, so they cannot
   disagree with what is stored. A break is a 400 that names the rule. Uploaded figures must be images in the `media`
   collection, with alt text.
4. **The converted tree is stored.** `markdown` itself is never stored: the hook consumes it and a second hook drops any
   leftover.

If the same request also sends `content`, `content` wins and `markdown` is ignored.

## Read path

For a Payload MCP request only, the `afterRead` hook exports the stored body:

1. `isMarkdownSafe` walks the tree. Anything markdown has no form for makes the answer `null` at once: a block outside
   the editorial set, an internal link, underline, a link that opens in a new tab, indent or alignment, a checklist, a
   code block whose text contains a fence line, an upload that is not a media image with alt text, a table cell with a
   pipe or a line break in it, and the directive rules that make a block unrepresentable.
2. The tree is exported to markdown.
3. That markdown is imported again **with the same function the write path uses**. There is one importer; the guard
   cannot judge a text under different parsing rules than the write would apply.
4. The re-imported tree is compared with the stored one. Equal: the markdown is returned. Different: `null`.

A read that did not select `content` has nothing to convert. The field is then absent from the response, not `null`.

## The comparison fails closed

The comparison looks for any difference, not for a list of known problems.

- Both trees are first serialised by the real node classes in a headless editor, so a default that one side lacks needs
  no list.
- Nodes are then compared by value, keys sorted, arrays in order. A field nobody anticipated makes the trees differ, and
  so does a key the node classes drop on parse (that is data the round trip would delete).
- Only generated values are ignored: block and upload `id`s and node `version` numbers.
- A short, named list of equivalences is folded before comparing (`null` equals an absent key, a populated upload is its
  id, adjacent text runs with identical formatting are one run, and `blockName: ''` is no block name). Each has a test;
  nothing else is folded, trimmed or defaulted.
- A difference is reported as a path in the debug log (`$.children[3].fields.content`), never as content.

## Where each piece lives

| Concern                                     | File                                                        |
| ------------------------------------------- | ----------------------------------------------------------- |
| Hooks, importer, exporter, `isMarkdownSafe` | `src/markdown/markdownCompanion.ts`                         |
| The comparison and its equivalences         | `src/markdown/semantic.ts`                                  |
| `:::` directive grammar and fence tracking  | `src/markdown/directive.ts`, `src/markdown/codeMarkdown.ts` |
| Figures (`![alt](media:ID "Caption")`)      | `src/markdown/mediaUpload.ts`                               |
| The editorial write rules                   | `src/rules/postBlocks.ts`, `src/rules/postRules.ts`         |
| The one list of directive names             | `src/registry.ts`                                           |

`test/roundTrip.spec.ts` runs every case against a real Payload on a temporary SQLite file, and `test/semantic.spec.ts`
pins each equivalence.
