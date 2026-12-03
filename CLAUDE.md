# ox-payload-editorial: notes for agents

Editorial content blocks for Payload CMS 3 and 4. TypeScript, ESM, pnpm, vitest, biome, release-please. Every document is
indexed in [docs/INDEX.md](docs/INDEX.md).

## Layout

- `src/registry.ts`: the ONE list of directive variants. Everything that names a directive derives from it.
- `src/rules/`: pure functions over serialized Lexical nodes (`postRules`, `postBlocks`, `dataLine`). No React, no Payload.
- `src/markdown/`: the markdown lane (`markdownCompanion`, directive grammar, code and media-upload markdown).
- `src/blocks/`: the block configs and the publish gate. `src/components/`: server components (`Code.client.tsx` and
  `ContentsObserver.tsx` are the only client ones). `src/plugin.ts`, `src/instructions.ts`: the site-facing helpers.
- `src/compat/`: the only place that papers over a difference between Payload 3 and 4 (one adapter per renamed export). A
  new difference goes here, never into a second code path elsewhere.
- `src/exports/`: the four public entry points (`markdown`, `blocks`, `body`, `plugin`); `src/styles.css` is the fifth.
- `examples/`: a minimal Payload config, a post page and the demo markdown; `pnpm typecheck` compiles it against `src/`. `docs/assets/` holds
  screenshots rendered from it by `scripts/render-demo.mjs`.
- `SYNTAX.md`: the authoring reference. `test/`: vitest; `test/roundTrip.spec.ts` boots a real Payload on temp sqlite.

## Commands

```sh
pnpm test -- test/<file>   # scoped tests while you work
make preflight             # the full gate: lint, typecheck, test, build, export check. CI runs it once
pnpm lint:fix              # biome, which also formats the markdown
```

## Rules that are easy to break

- Both Payload majors are supported and tested: `node scripts/use-payload.mjs 4` re-pins the dev install to the Payload 4
  beta (undo with `git checkout package.json pnpm-lock.yaml && pnpm install`), then `make preflight`. CI runs both legs.
  Bump the v4 pin in that script, never in `package.json`.
- A directive name is added, renamed or retired in `src/registry.ts` only, and SYNTAX.md is updated in the same change:
  `test/syntax.spec.ts` fails in either direction when they differ.
- The `Note: ` / `Source: ` prefix has one matcher (`src/rules/dataLine.ts`); the importer, the validator and the
  renderer all call it.
- Rules live in `src/rules/`; a rule that changes what is stored ships with a test that goes red when its call site
  is reverted (each test names its mutation).
- Every stylesheet rule is keyed on an `ed-` class and reads `--ed-*` tokens: no site colour, font or class.
- This repository is public: no hostnames, operator paths, account names, tokens or client names in any tracked file,
  fixtures included. Use invented values (`example.com`, `site.test`).
- Commits are Conventional Commits; release-please reads them.

## Release flow

Merging to `main` lets release-please open a release PR; merging that PR tags and publishes through GitHub OIDC trusted
publishing (`.github/workflows/release.yml`). Nothing publishes while the repository is private. The first release is
forced to 0.1.0 by `release-as` in `release-please-config.json`: delete that line once 0.1.0 is out.
