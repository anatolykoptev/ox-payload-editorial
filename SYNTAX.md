# Editorial markdown syntax

What an agent writes into a post's `markdown` field and reads back from the same field. Every piece below
round-trips markdown to Lexical and back (`test/roundTrip.spec.ts` pins each one). Read a document before editing
it: the `markdown` you get is the whole body, and an update replaces the whole body.

Nothing is invented: no figure, quote, client or claim the author has not stated or that has no source. A stat strip
and a table state numbers more loudly than a sentence does.

## The directives

These are every directive name. The package's registry (`CALLOUT_VARIANTS`, `STATS_NAME`, `DATA_TABLE_VARIANTS`) is
the one source; `test/syntax.spec.ts` fails when this list, or any `:::name` used in this file, differs from it.

<!-- directives:start -->
`:::finding` `:::note` `:::aside` `:::steps` `:::pull` `:::stats` `:::table` `:::bars` `:::compare` `:::delta`
<!-- directives:end -->

## Plain markdown the template styles for you

No syntax to learn; the template reads the shape.

| You write                                                             | The page shows                                                                            | Exact condition                                                                                                                                                                                                                        |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the first paragraph                                                   | a larger lead paragraph, with a drop cap when it opens with a letter and runs three lines | first top-level paragraph of the body (not one inside a callout)                                                                                                                                                                       |
| `## Heading`                                                          | a section opener with a rule and an anchor; from three of them a contents list            | h2 only; `###` is a plain subheading; h1 is the post title, never write it                                                                                                                                                             |
| `> One line.` then `— Name, source`                                   | a pull quote with its attribution                                                         | the attribution is a SEPARATE paragraph starting `— ` or `-- `; one `>` line only: consecutive `>` lines are glued with no separator. `>` is someone else's words, with an attribution paragraph; for your own sentence, use `:::pull` |
| a `-` list where every item opens with `**lead-in**`                  | a ledger (timeline)                                                                       | at least 2 items, ALL starting with a bold lead-in followed by more text; one plain item and it stays a bullet list                                                                                                                    |
| `## FAQ` then `**Question?**` paragraphs, each followed by its answer | an FAQ, plus `FAQPage` structured data                                                    | heading text is `FAQ` or `Frequently asked questions`; a question paragraph is exactly one bold run; ends at the next `##`                                                                                                             |
| a code fence                                                          | a code block with a copy button                                                           | see Code below                                                                                                                                                                                                                         |
| `` `code` ``                                                          | inline code                                                                               |                                                                                                                                                                                                                                        |

The sources list is every external link in the body, once each, in reading order, shown from three links up. The
end mark (a small square) closes the story's last paragraph, before the FAQ.

## Code

````markdown
```bash
$ docker exec app sh -c 'ulimit -n'
1024
```
````

Language: `typescript`, `javascript`, `css`, `yaml`, `bash`, `json`, or none (plain text). Aliases `ts`, `js`, `sh`,
`shell`, `yml` map over; an unknown name becomes plain text. A fence must close on a line of its own. A line inside
the code that starts or ends with three backticks cannot be carried, and a body holding one reads `markdown: null`.
A line that is exactly `:::` inside a fence is safe.

## Table

```markdown
| Service           | Endpoints | Requests |
| ----------------- | --------- | -------- |
| Search            | 13        | 11,979   |
| Total, 8 services | 216       | 143,584  |
```

Becomes a real table. A column where every body cell is a number (`11,979`, `66%`, `$0.15`) is right-aligned in mono;
a first cell starting `Total` makes the total row. Do not mark alignment (`:---:` is accepted and dropped).

Limits, each refused with a 400 that names the rule:

- Every row has the same number of cells, and a row starts and ends with `|`. Cells split on every `|`, with no
  escape: a pipe inside a cell, inside inline code too, breaks the row (the importer then splits the table in two).
- No empty cell. The header names every column (give the corner cell a word, `Cost` or `Metric`); an empty body cell
  is written `none` or `n/a`.
- A cell is one line of text, bold, italic, inline code and links. No line breaks, no merged cells.

A table of five or more columns takes the full width of the page, three or four columns the wide span (the reading
column plus the margin), and two columns stay in the reading column.

A cell is a **number** when the whole cell reads as one: an optional `~ ≈ < >`, an optional currency sign (`$ € £`), an
integer (plain, or in groups of three separated by `,` or a space), an optional decimal part, and an optional unit or
scale (`%`, `x`, `ms`, `s`, `k`, `K`, `M`). `11,979`, `1 200 ms`, `$0.15`, `2.5K` are numbers; `1,5`, `1.234.567`,
`12 34` and `3,510 to 4,616` are not (a decimal comma would read as fifteen), and a currency sign together with `%`,
`x`, `ms` or `s` is not a number either.

## Directives: `:::name` ... `:::`

Every directive shares one syntax. The opener is `:::name` at column 0, optionally followed by a plain text label; the
closer is a bare `:::` line, also at column 0 (an indented `:::` is not a closer).

- Blank lines around the `:::` lines are optional on write (the server inserts them) and always present on read.
- Directives do not nest, and a code fence cannot sit inside one. An unclosed or nested directive is refused.
- Labels and captions are plain text: no links, no inline code, no line break.
- Two directives back to back are two blocks.

### Callout: `:::finding`, `:::note`, `:::aside`, `:::steps`, `:::pull`

```markdown
:::finding
Short answer: the cache cut the checkout path's p95 latency by a third.

A second paragraph, a [link](https://example.com), or a list, all work.
:::

:::note Method
Latencies are the median of five runs after one warm-up, on one machine.
:::
```

`finding` is a sunken panel for the answer, the block for "key takeaways" (a list inside it becomes a takeaways
list); `note` sits between two rules, for the method or a caveat read in flow. The label after the name is optional.
Body: paragraphs, lists, links, bold, italic, inline code. `aside`, `steps` and `pull` below are three more callouts
with rules of their own.

#### `:::aside`: a side note in the margin

```markdown
The cache is warmed once per deploy, before the first request.

:::aside Warm-up
A warm-up is one pass over the thousand most requested keys. It takes about four seconds.
:::
```

- An optional plain-text label, then one or two paragraphs (bold, italic, inline code and links are fine; no list,
  no heading), at most 320 characters of text in all.
- It annotates the paragraph or list it FOLLOWS: write it straight after that node. It cannot open the body, follow
  a heading, or follow another block (a note, a table, a figure, another aside).
- On a wide screen it sits in the margin beside that paragraph; on a narrow one it follows the paragraph inline, with
  its label in front. Its figures count as evidence for a stat, as a paragraph's do.
- Refused with: `Aside rule: a :::aside holds one or two paragraphs, no list.`, `Aside rule: an aside is at most 320
  characters of text so it fits the margin; this one is N.`, `Aside rule: an aside follows the paragraph or list it
  annotates; it cannot open a section or follow a heading or another block.`, `Aside rule: an aside cannot follow a
  quotation or its attribution; it annotates a paragraph or list of the article.`

#### `:::pull`: a pull quote of the article's own words

```markdown
:::pull
Remove the index and the query slows tenfold. Add it back and it recovers, with no warning anywhere.
:::
```

- No label, then ONE paragraph of plain text (italic allowed; no bold, link, code or line break), at most 200
  characters.
- **Verbatim, on whole words.** Its text, with curly quotes and dashes folded and whitespace collapsed, must appear
  word for word in a paragraph, a list item or a callout of the body outside any `:::pull`, and must start and end on
  word boundaries of that text in any script: `safe.` is not found in `This is unsafe.`. It repeats a sentence of the
  article; it cannot say anything the article does not.
- It sits between paragraphs: not the first block of the body and not right after a `##`.
- It renders large and italic on the wide span with no rule, box or quote marks, and is hidden from screen readers
  because it repeats body text. Its words are not counted twice in the reading time.
- `>` is someone else's words, with an attribution paragraph; `:::pull` is your own sentence repeated.
- Refused with: `Pull rule: a :::pull has no label; its text is the quote.`, `Pull rule: a :::pull holds one
  paragraph of plain text (italic allowed; no bold, link, code or line break).`, `Pull rule: a pull quote is at most
  200 characters; this one is N.`, `Pull rule: a pull quote sits between paragraphs, not at the top of a section.`,
  `Pull rule: a :::pull repeats a sentence of this article word for word; "X" is not in the body.`

#### `:::steps`: a numbered sequence

```markdown
:::steps How a request is served

1. **Receive.** The edge accepts the request and picks a region.
2. **Check.** The cache is asked first, in a single round trip.
3. **Respond.** A hit returns at once; a miss is filled from the origin.

:::
```

- An optional plain-text label (the diagram's caption), then exactly one numbered list of 2 to 5 items, no nested
  lists. Every item opens with a bold name followed by its text, the ledger's shape with `1.` instead of `-`; the
  trailing `.` or `:` of the name is dropped. A name is at most 24 characters.
- It renders as a row of panels on a rule, numbered 1 to n, on a wide screen and as a vertical track on a narrow one.
  The numbers are the list's own order; do not number the names yourself.
- Refused with: `Steps rule: a :::steps block holds one numbered list and nothing else.`, `Steps rule: 2 to 5 steps;
  got N.`, `Steps rule: every step opens with a **bold name** followed by its text.`, `Steps rule: a step name is at
  most 24 characters; "X" is N.`

### Stat strip: `:::stats`

```markdown
:::stats

- **about 4,450** requests per second, the median of three runs
- **177 vs 285** milliseconds at the 95th percentile, before and after
- **66%** fewer origin calls with the cache on (57 to 73%), 12 fixed queries on March 3

:::
```

- 1 to 4 items, each `**value** label`. The value is at most 14 characters; it may open with `about`, `roughly`,
  `near`, `under` or `over`, and may join two figures with `vs`.
- The label keeps the figure's hedge and window (sample size, date, "about"): the strip states the number more
  loudly than the sentence it came from.
- Every figure in a value must appear verbatim in the body, all of one stat's figures under one `##` section. Each
  stat links to that section. Evidence is read from table body cells (and from prose): a caption, a header, a note or
  a source line never counts as the data for a figure. A draft may hold a stat that fails this; publishing is refused
  until it is fixed (`177` is not found inside `1,177`).
- Put it FIRST in the body and the page can hoist it into the header at full width (`postOutline().hoisted`, drawn
  by `StatsHeroBand`): the first item is set as the headline number and the others sit beside it, so put the figure
  that carries the article first. Anywhere else it stays in place.
- A stat links to the first `##` section whose data blocks (a table, `:::table`, `:::bars`, `:::compare`, `:::delta`)
  hold every figure of its value, and otherwise to the first section whose text does: a stat points at its evidence,
  not at the first sentence that mentions the number.

### Captioned table, bars, comparison, delta: `:::table`, `:::bars`, `:::compare`, `:::delta`

```markdown
:::bars Response sizes in bytes (median, then range)

| Source                        | Median | Range                        |
| ----------------------------- | ------ | ---------------------------- |
| Origin, per request (n = 940) | 26,469 | p25 to p75: 24,822 to 26,927 |
| Edge cache, raw (n = 12)      | 4,319  | 3,510 to 4,616               |

:::

:::compare Origin against cache, in milliseconds

| Cost          | Origin | Cache |
| ------------- | ------ | ----- |
| First byte    | 177    | 285   |
| Full response | 1,359  | 1,411 |

:::
```

The body is one table, with the table rules above, then (optionally) a `Note:` line and a `Source:` line (see
below). `table` adds a caption to a plain table; `bars` draws the first column after the label that is numeric in
every row as proportional bars (the number is always printed; other text columns become a muted note under the
label) and is refused without one; `compare` sets large figures in two or three columns.

#### `Note:` and `Source:` under a data block

```markdown
:::delta Requests per second, before and after the change

| Route   | Before | After | Change |
| ------- | ------ | ----- | ------ |
| /search | 49.9   | 65.5  | +31%   |
| /cart   | 51.7   | 69.0  | +34%   |

Note: Median of five runs per route after one warm-up.
Source: [benchmark script](https://example.com/bench) on one 8-core machine.
:::
```

Applies to `:::table`, `:::bars`, `:::compare` and `:::delta`. After the one table (a blank line between them; the
server inserts it on write) come up to two paragraphs, in this order: one starting `Note: ` and one starting
`Source: `. Each is one line of plain text, links and inline code (no bold, no italic, at any depth: bold inside a
link is bold too), at most 240 characters. They render under the figure in a small muted face, with the words
"Note:" and "Source:" as typed. Never put a figure that is meant as evidence in them: they are prose. The importer,
the validator and the renderer all read the `Note: ` / `Source: ` prefix through one matcher, so they cannot
disagree about what a tail is.

Refused with: `Data rule: after the table a data block holds only a "Note: " line and then a "Source: " line, one
each.`, `Data rule: a note or source line is one line of at most 240 characters; this one is N.`, `Data rule: a note
or source line is one line; it cannot contain a line break.`, `Data rule: a note or source line is plain text, links
and inline code: no bold or italic.`

#### `:::delta`: before and after, per row

```markdown
:::delta Requests per second, before and after the change

| Route   | Before | After | Change | After, cache off | Hit rate |
| ------- | ------ | ----- | ------ | ---------------- | -------- |
| /search | 49.9   | 65.5  | +31%   | 49.7             | 80%      |
| /cart   | 50.2   | 60.8  | +21%   | 50.0             | 71%      |

:::
```

One table, under every table rule above, drawn as a dot plot (a ring for "before", a dot for "after", joined) with the
whole table under it, every column, as the record.

- **Column 2 is "before" and column 3 is "after"**, numeric in every row (`11,979`, `66%`, `49.9`). The columns'
  header words become the plot's key.
- An optional **delta column**, anywhere after column 3: the first column whose every body cell reads like `+31%` or
  `-4.5%` is printed beside each row, as typed. The page never computes a delta, so the published figure (from the
  unrounded data) is the one shown.
- 2 to 12 rows. A cell is a number and an optional unit (`%`, `x`, `s`, `ms`) or a currency sign (`$`, `€`, `£`),
  read as a whole (see Table). Before and after must share one unit after normalisation, in every row: `ms` is read
  as seconds, so `1.2s` against `900ms` is plotted correctly, and `1 200 ms` is 1.2 seconds; `$10` against `€12`, or
  against a bare `12`, is refused. The axis prints the unit. Say what is measured in the caption.
- The first row and the row of the largest delta print their end values on the plot.
- Refused with: `Delta rule: :::delta needs numeric "before" and "after" values in columns 2 and 3 of every row.`,
  `Delta rule: 2 to 12 rows; got N.`, `Delta rule: "before" and "after" must be in one unit; row "X" has s and %.`,
  `Delta rule: every row must be in one unit; row "X" has A and row "Y" has B.`, and every table rule.

## Figure

```markdown
![A chart of response sizes](media:123 "Response sizes, March 3")
```

On its own line. `123` is the id of a media document already uploaded in the admin. Alt text is required (an empty
one is refused); the quoted caption is optional and cannot contain a quote.

## What markdown cannot carry

A read that did not ask for the body returns no `markdown` at all (the field is absent, not null). A body holding any
of these reads `markdown: null` and refuses a markdown write (edit the rich-text body instead): blocks the editorial
set has no markdown form for (an admin-placed media block, a site's own blocks), internal links, underline, links that
open in a new tab, indent or alignment, checklists, merged table cells, header columns, a table cell with a pipe or
a line break or nothing in it, a callout whose label is not one clean line, a code block with a fence line in it, a
note or source line with bold or italic, and an upload that is not a media image with alt.
