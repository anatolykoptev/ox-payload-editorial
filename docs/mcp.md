# MCP instructions

An agent that writes post bodies through Payload's MCP plugin needs to be told the syntax once. `editorialInstructions`
returns that sentence, generated from the directive registry, so it can never name a directive that was renamed or
retired.

```ts
import { editorialInstructions } from 'ox-payload-editorial/plugin'

serverOptions: {
  instructions: [`...your lane's rules...`, editorialInstructions({ docs: 'docs/content-blocks.md' })].join(' ')
}
```

The result reads:

> Post markdown beyond plain text (tables, `:::finding`/`:::note`/`:::aside`/`:::steps`/`:::pull`/`:::stats`/`:::table`/`:::bars`/`:::compare`/`:::delta` directives closed by a bare `:::`, `![alt](media:ID "Caption")`): follow docs/content-blocks.md; a rule break is a 400 that names the rule.

- `docs` is where your site publishes the syntax reference. It defaults to `SYNTAX.md`. The file ships in the package
  as `ox-payload-editorial/SYNTAX.md`: copy it into your docs or link it.
- The markdown field is filled for MCP requests only. A read from the admin or a plain REST call does not pay for the
  conversion, and the field is not shown in the admin form.
- Read a document before updating it: the `markdown` you get back is the whole body, and an update replaces the whole
  body. [SYNTAX.md](../SYNTAX.md) says the same to the agent.
- The directive list lives in `src/registry.ts` and nowhere else. `test/syntax.spec.ts` fails when SYNTAX.md and the
  registry disagree in either direction.
