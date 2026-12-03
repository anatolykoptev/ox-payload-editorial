.PHONY: preflight lint typecheck test build verify
PNPM ?= pnpm

# The full gate. CI runs this; locally run only the scoped tests (`pnpm test -- <file>`).
preflight: lint typecheck test build verify

lint:
	$(PNPM) lint

typecheck:
	$(PNPM) typecheck

test:
	$(PNPM) test

build:
	$(PNPM) build

# Every entry in the export map exists in dist and loads by its package name; the stylesheet reads --ed-* tokens only.
verify: build
	$(PNPM) verify
