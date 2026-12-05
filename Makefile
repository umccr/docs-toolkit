# Shortcuts for this repository: the toolkit in TypeScript, on Node.js with pnpm through corepack
# (docs/astro-starlight.md). Run `make install` once, then `make check`, `make test` and `make sites` before pushing;
# CI runs the same.

NODE ?= node
PNPM ?= corepack pnpm

# The sites the toolkit builds in CI: the basic example, the showcase, the example vault, and these pages.
SITES := examples/basic-site/docs-site.yml examples/showcase/docs-site.yml examples/obsidian-vault/docs-site.yml \
  docs-site.yml

# The site `make preview` serves and `make compare` compares.
SITE ?= examples/showcase

.PHONY: install check test sites preview compare clean

# The dependencies from the lockfile, and the git hook that runs the pre-commit hooks on each commit, with their
# environments, so a first commit has nothing to download.
install:
	@$(PNPM) install --frozen-lockfile
	@pre-commit install --install-hooks

# The dependency audit, the types (tsc and astro check), then the pre-commit hooks: secrets, and the workflows
# (actionlint, zizmor).
check:
	@$(PNPM) audit
	@$(PNPM) typecheck
	@pre-commit run --all-files

# Vitest.
test:
	@$(PNPM) test

# Each site checked, built into build/sites/<site>, verified as the site pipeline verifies it before publishing, and
# exported for OrcaSonar into build/kb/<site>, as CI does.
sites:
	@for config in $(SITES); do \
	  folder="$$(dirname "$$config")"; [ "$$folder" = . ] && folder=docs-toolkit; \
	  name="$$(basename "$$folder")"; \
	  $(PNPM) umccr-docs check --config "$$config" && \
	  $(PNPM) umccr-docs build --config "$$config" --site-dir "build/sites/$$name" && \
	  $(PNPM) umccr-docs verify-site "build/sites/$$name" && \
	  $(PNPM) umccr-docs export-kb --config "$$config" --out "build/kb/$$name" || exit 1; \
	done

# The showcase on http://localhost:4321/example-showcase/, staged again as its files change; another site with
# `make preview SITE=examples/basic-site`.
preview:
	@$(PNPM) umccr-docs serve --config $(SITE)/docs-site.yml

# The showcase built with v0.3 and with this toolkit, every page side by side at phone, tablet and desktop widths in
# both colour schemes, in build/compare/index.html. Needs Chrome, and v0.3 installed in the v0.3 worktree beside this
# one (`make install` there), or UMCCR_DOCS_V03 naming its umccr-docs.
compare:
	@$(NODE) scripts/dev/compare-look.ts --site $(SITE)

# Build output and the last staged site; node_modules stays.
clean:
	@rm -rf build dist site .astro src/content/docs src/content/files src/data/site.json
