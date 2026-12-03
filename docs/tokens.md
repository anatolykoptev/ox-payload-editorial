# Tokens and classes

The stylesheet (`ox-payload-editorial/styles.css`) holds no site colour, font or class. Every rule is keyed on an
`ed-` class and reads `--ed-*` custom properties. Defaults (neutral ink on white, system fonts) sit on
`:where(:root)`, which has zero specificity, so any mapping you write wins.

Map your own tokens once, on any element above the post body:

```css
.post {
  --ed-ink: var(--site-ink);
  --ed-ink-strong: var(--site-ink-strong);
  --ed-ink-mute: var(--site-ink-mute);
  --ed-canvas: var(--site-paper);
  --ed-canvas-sunken: var(--site-paper-sunken);
  --ed-hairline: var(--site-rule);
  --ed-hairline-strong: var(--site-rule-strong);
  --ed-display: var(--site-font-sans);
  --ed-text: var(--site-font-serif);
  --ed-mono: var(--site-font-mono);
  --ed-measure: 34em;
}
```

[examples/tokens.css](../examples/tokens.css) is a complete mapping with concrete values.

## Token reference

| Token                                    | What it colours or sets                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `--ed-ink`                               | running text, table cells                                                            |
| `--ed-ink-strong`                        | headings, figures, strong rules, the end mark                                        |
| `--ed-ink-mute`                          | labels, captions, notes, quiet links                                                 |
| `--ed-ink-faint`                         | the faintest rule: a stat source's underline                                         |
| `--ed-ink-body`                          | the delta plot's connecting line                                                     |
| `--ed-canvas`                            | the page; the label under a scrolling table                                          |
| `--ed-canvas-sunken`                     | the finding panel, code blocks, inline code                                          |
| `--ed-hairline`, `--ed-hairline-strong`  | a rule between rows; the rule under a header                                         |
| `--ed-display`, `--ed-text`, `--ed-mono` | headings and interface; reading text; figures and code                               |
| `--ed-measure`                           | the reading measure (default `34em`)                                                 |
| `--ed-gap`, `--ed-gap-p`, `--ed-open`    | the column gap; the gap between blocks of text; the gap between sections             |
| `--ed-full-bleed`                        | how far a five-column table reaches left of the text track (default `0px`)           |
| `--ed-band-advance`                      | the hero band figure's width budget per character, in em (raise it for a wider face) |

## Classes

Every class is `ed-` prefixed (`ed-body`, `ed-callout`, `ed-stats`, `ed-data`, `ed-band` and so on). The stylesheet
scopes nothing to a site class, so there is nothing to override: restyle by mapping tokens, or add your own rules
against the `ed-` classes.
