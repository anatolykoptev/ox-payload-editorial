# Contributing

Thanks for helping. Bug reports, fixes and documentation are welcome. For a new directive or a change to what is stored
or refused, open an issue first so the shape can be agreed before you write it.

## Set up

Node `^22.23.5 || ^24.22.3 || >=26.13.1` and pnpm (the version is pinned in `package.json` as `packageManager`).

```sh
pnpm install
pnpm test -- test/postRules.spec.ts   # the tests for the code you touched
make preflight                         # the full gate: lint, typecheck, test, build, export check
```

`make preflight` is what CI runs, and it must pass. `pnpm lint:fix` formats with Biome, which also formats the markdown.
The round-trip suite boots a real Payload on a temporary SQLite file, so it needs no database service.

[CLAUDE.md](CLAUDE.md) describes the layout and the rules that are easy to break.

## Tests

A test earns its place when the failure it catches would be silent. A rule that changes what is stored or refused
(a write rule, the comparison in `src/markdown/semantic.ts`, a directive) ships with a test that goes red when the
production call site is reverted. Each such test names its mutation in a comment above it:

```ts
// Mutation: in `pullProblem`, delete the `quotableTexts(...).some(...)` check.
```

To verify one, make that change in a scratch copy and run the test: the assertion must fail (a compile error is not a
failure). Docs, renames and dependency bumps need no new test.

## Directives and syntax

A directive is added, renamed or retired in `src/registry.ts` only, together with [SYNTAX.md](SYNTAX.md):
`test/syntax.spec.ts` fails when they differ in either direction. Examples in SYNTAX.md close every directive with
`:::` at column 0, after a blank line.

## Examples and screenshots

`examples/` is type-checked by `pnpm typecheck`, so it cannot rot. The screenshots in `docs/assets/` are rendered from
`examples/demo-post.md` by the package's own components: after `pnpm build`, run `node scripts/render-demo.mjs out.html`
and screenshot the page. The demo content is invented.

## Pull requests

- [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `docs:`, `chore:`). release-please builds
  the changelog and the version from them.
- Keep [docs/INDEX.md](docs/INDEX.md) listing every document.
- No secrets, host names, personal data or real client names in any file, tests and fixtures included. Use invented
  values such as `example.com`.

A security problem does not go to the issue tracker: follow [SECURITY.md](SECURITY.md). By contributing you agree to
follow the [Code of Conduct](CODE_OF_CONDUCT.md), and that your contribution is licensed under [Apache-2.0](LICENSE).
