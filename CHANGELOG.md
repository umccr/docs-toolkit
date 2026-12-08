# Changelog

All notable changes to `umccr-docs`, the toolkit, and its theme. Each docs.umccr.org site builds with the latest
release from its next push, unless its entry in the site registry in umccr/docs-platform (`toolkitRef`) pins another.
Each release's notes on GitHub are its section here.

Releases up to `v0.3.1` were tagged in [umccr/docs-platform](https://github.com/umccr/docs-platform), and their notes
are in its [changelog](https://github.com/umccr/docs-platform/blob/main/docs/site/changelog.md). This repository has
the same history, and the tags from `v0.2.0` on the same files.

## v1.0.0

The toolkit on Astro and Starlight, in TypeScript, and the latest release in `v0.3.3`'s place. It is
`v1.0.0-rc.3`'s code, unchanged, which `/orcasonar/`, `/platform/` and `/management-knowledgebase/` have built with
since 2026-12-07. A site builds with it from a `docs-site.yml` in place of its `mkdocs.yml`, and docs-platform
installs it with pnpm rather than pip. Every page keeps its URL and its look.

What changes for a site, in full in
[`v1.0.0-rc.1`'s notes](https://github.com/umccr/docs-toolkit/releases/tag/v1.0.0-rc.1):

- **Settings:** `docs-site.yml` replaces `mkdocs.yml`. On a repository that still has a `mkdocs.yml`, `check` prints
  it written as `docs-site.yml`. The `v0.3` toolkit cannot read `docs-site.yml`, so a site's settings file and its
  toolkit release change together.
- **Links to headings are checked:** a link to a heading that is not on the page stops the build. `<a id="name"></a>`
  marks a place that is not a heading.
- **Markdown:** Starlight's callouts, such as `:::note`, are the documented syntax, and `!!!` and `???` still work.
  Content tabs, attribute lists, `++keys++`, `==highlight==`, definition lists, abbreviations and inline code
  highlighting stop the build, each with what to write instead. Pages are `.md` files only.
- **Search runs WebAssembly** (Pagefind): docs-platform's Content Security Policy allows `'wasm-unsafe-eval'`. The
  chat panel opens with ⌘I or Ctrl+I.

docs-platform's registry pins the three sites to `v1.0.0-rc.3`; once the pins are removed, each builds with the
latest release at its next push. `v0.3.x` fixes, for a site pinned to `v0.3.3`, come from the `v0.3` branch until
2027-05-05, and are never latest.

## v1.0.0-rc.3

The release candidate for `v1.0.0` in `v1.0.0-rc.1`'s place, with one fix: a site moving from `v0.3` could not
publish. It is a pre-release: a site builds with it only once docs-platform's registry pins it, and `v0.3.3` stays the
latest release. What changes for a site is in
[`v1.0.0-rc.1`'s notes](https://github.com/umccr/docs-toolkit/releases/tag/v1.0.0-rc.1).

`v1.0.0-rc.2` has no release: its tag went on `v1.0.0-rc.1`'s commit before this release merged, and the release
workflow refused it. Never pin a site to it.

- **`publish` counts pages for its mass-delete guard.** It still refuses to delete more than half of a site's pages
  without `--allow-mass-delete`, but no longer counts the other files: Astro's `_astro/` files and Pagefind's index are
  named after their content and change with a build, and a site moving from `v0.3` replaces every one of Material's
  assets. `v1.0.0-rc.1` counted every file, so `/orcasonar/`'s first publish with it stopped before uploading
  anything: it would have deleted 50 of 59 files, none of them pages. `/platform/`'s would have deleted 50 of 62.
- **`make tag`** tags a release: `v` and `package.json`'s version, on `main` once the release pull request has
  merged. It refuses a tag the release workflow would refuse, and one origin already has.

## v1.0.0-rc.1

The release candidate for `v1.0.0`: the toolkit in TypeScript, building every site with Astro and Starlight in the
look it has today
([Moving to Astro and Starlight](https://github.com/umccr/docs-toolkit/blob/v1.0.0-rc.1/docs/astro-starlight.md)). A
site moves to it with a `docs-site.yml` in place of its `mkdocs.yml`, and docs-platform installs it with pnpm rather
than pip. Every page keeps its URL. It is a pre-release: a site builds with it only once docs-platform's registry pins
it, and `v0.3.3` stays the latest release.

What changes for a site:

- **Settings:** `docs-site.yml` replaces `mkdocs.yml`, with simpler keys: `slug`, `title`, `description`,
  `repository`, `branch`, `docs`, `home`, `nav`, `format`, `properties` and `obsidian`. On a repository that still
  has a `mkdocs.yml`, `check` prints it written as `docs-site.yml`, with a note for each key it leaves out.
  `templates/docs-site.yml` replaces the `mkdocs.yml` templates.
- **Links to headings are always checked,** as `validation: anchors: warn` did: a link to a heading that is not there
  stops the build, in every site. An `id` in the page's own HTML counts, so `<a id="name"></a>` marks a place that is
  not a heading.
- **Markdown:** Starlight's callouts, `:::note`, `:::tip`, `:::caution` and `:::danger`, are the documented syntax;
  `!!!` and `???` callouts still work. Content tabs, attribute lists, `++keys++`, `==highlight==`, definition lists,
  abbreviations and inline code highlighting stop the build, with the line and what to write instead. None of the 254
  pages of the live sites used them on 2026-12-01.
- **Pages are `.md` files only:** `.markdown` and Markdown's other extensions, `.mdx` and `.mdoc` stop the build.
- **The look is the same,** drawn by the theme's own components in place of Starlight's, with `umccr.css` ported.
  Search keeps its "Ask the docs" and "Search all UMCCR documentation" rows, and adds the sections of a page that
  match. The chat panel opens with ⌘I or Ctrl+I; ⌘K, Ctrl+K and `/` stay search. Pages load in full where Material
  swapped them in place, so the chat panel keeps its conversation, open or closed, from page to page. A page's
  `hide: [navigation]` hides the sidebar at desktop width only, as Material did.
- **Search runs WebAssembly** (Pagefind): docs-platform's Content Security Policy needs `'wasm-unsafe-eval'` in
  `script-src`. Its worker is a file on the site, `pagefind/pagefind-worker.js`, which `script-src 'self'` allows.
- **A title written with `\"` in front matter** reads as a quotation mark, as YAML has it; `v0.3` left the backslash.
- **An Obsidian callout's title** shows its quotation marks as written; `v0.3` put a backslash before each. A
  backslash in a property in a Bases table shows as written too.

The commands keep their names and options: `check`, `build`, `serve`, `verify-site`, `export-kb` and `publish`, and
`fetch`, new, which clones a site's repository into `.sites/` for a preview. `preprocess` is gone. `export-kb` keeps
`v0.3`'s document ids, so OrcaSonar's citations keep working. `verify-site` takes `--slug`, and then refuses a page
that loads scripts from another site's folder.

Inside the toolkit:

- Node.js 24, which runs the TypeScript directly, and pnpm 10 through corepack; Astro `7.4.13` with Starlight
  `0.43.1`; Mermaid `11.17.2` from npm, loaded only on a page with a diagram; the AWS SDK v3 for `publish`.
- The theme's browser code is files of TypeScript, none inline: the colour scheme, search, "On this page", copy
  buttons, diagrams, the account menu, the catalogue and the chat panel. The chat panel's client for OrcaSonar takes its
  types from a pinned copy of OrcaSonar's `openapi.yaml` (`pnpm sonar-types`), and builds answers into elements, never
  HTML.
- Tests are Vitest, with happy-dom for the browser code; `make check` runs `pnpm audit` and the types; `make compare`
  shows the showcase, `examples/showcase/`, as `v0.3` and `v1.0.0` draw it, side by side.
- The examples: the basic site writes keys as `<kbd>`, highlighting as `<mark>`, and its definition list as a list;
  the example vault's notes are unchanged.
- **Removed:** the Python toolkit (`src/umccr_docs/`, `pyproject.toml`, `requirements/`, `.python-version`), its tests
  (`tests/*.py`, `tests/js/`), the theme's copy of Mermaid, the Zensical bake-off's pins, the `mkdocs.yml` files of
  these pages, the examples and the templates, and Python from the Makefile, CI and the pre-commit hooks. `v0.3` keeps
  them, on the `v0.3` branch, for `v0.3.x` fixes until every site has moved.

## v0.3.3

A security fix, and a patch release: no site needs a change. None of the sites used what is now refused.

- **Pages must end in `.md`.** MkDocs also publishes `.markdown`, `.mdown`, `.mkdn` and `.mkd` files as pages, but
  `check` read only `.md` pages, so a `<script>` in one was published. `check` now refuses those files: rename them
  to `.md`.
- **`extra.scope` is the platform's.** Material writes it, as it is, into a script on every page, so it could add
  code to a site's pages. `check` refuses it, as it does `extra.analytics`.
- **Pages carry no inline script.** Material's three, its storage helpers, colour scheme and content tab scripts, load
  from the theme's files (`assets/umccr/material-*.js`). docs-platform's Content Security Policy can then refuse
  inline scripts, once every site is built with this release.
- **`verify-site` accepts only the theme's scripts.** A page's `<script>` must load one of the theme's or Material's
  files, byte for byte as the toolkit holds it, or hold Material's configuration data. Before, a page could hold any
  script, since the theme's were inline.
- **AWS's documented example keys pass `verify-site`.** The access keys and secret keys in AWS's own documentation,
  which end in `EXAMPLE` and `EXAMPLEKEY`, look like real ones, and stopped every release of OrcaSonar's pages from
  2026-12-01. Any other key is still refused.

## v0.3.2

The first release from this repository, and a patch release: no site needs a change. Bases blocks can filter on the
note they are in, `this`, as in Obsidian: a domain note lists the projects that link to it with
`domains.contains(link(this.file.name))`. The knowledgebase's domain notes do, and its builds stopped on them. A view's
own `filters` work too. No other page changes.

- `this.file.name`, `this.file.path`, `this.file.folder` and `this.<property>` are the block's own note: a value
  (`type == this.type`), a link target (`link(this.file.name)`, or `link(this.parent)` for a frontmatter link), or the
  property a filter tests. A `this` property with no single value, missing or a list, is reported as a problem rather
  than matching nothing.
- `link("Folder/note")` matches by the note's name, as frontmatter links already did, rather than never.
- A view's own `filters` narrow the block's, as in Obsidian. The build refused them as an unknown view option, though
  it meant to apply them.
- The example vault's domain note lists its projects through `this`, so the strict example build covers it.

The toolkit and its theme move to this repository, out of `toolkit/` in umccr/docs-platform
([ADR-0010](https://github.com/umccr/docs-platform/blob/main/docs/design/adr/0010-toolkit-repository.md)). The
package, its command and the theme are the same.

- The repository's own CI, a release workflow that makes each tag's GitHub release, the MIT licence file the package
  already declared, and notes for contributors and on security.
- The theme script's tests, which docs-platform ran with jest, run with Node's own test runner (`tests/js/`), so the
  repository needs no npm packages.
- The examples link to this repository, and comments name the docs-platform pages and write-ups they mean.
- `uv.lock` and the package's `dev` extra are gone. Nothing used them, and the lock had drifted from the pins:
  `requirements/` holds the only ones.
