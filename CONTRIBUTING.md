# Contributing

Issues and pull requests are welcome.

1. `pnpm install`, then `make preflight` must pass: lint (biome), typecheck, the vitest suite, the build and the export check.
2. A change that alters what is stored or refused ships with a test that fails when the change is reverted.
3. A directive is added or renamed in `src/registry.ts` and `SYNTAX.md` together.
4. Commits follow [Conventional Commits](https://www.conventionalcommits.org); release-please builds the changelog from them.
5. No secrets, hostnames or personal data in any file, tests and fixtures included.

By contributing you agree your contribution is licensed under Apache-2.0.
