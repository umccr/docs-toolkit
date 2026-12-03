# Changelog

All notable changes to `umccr-docs`, the toolkit, and its theme. Each docs.umccr.org site builds with the latest
release from its next push, unless its entry in the site registry in umccr/docs-platform (`toolkitRef`) pins another.
Each release's notes on GitHub are its section here.

Releases up to `v0.3.1` were tagged in [umccr/docs-platform](https://github.com/umccr/docs-platform), and their notes
are in its [changelog](https://github.com/umccr/docs-platform/blob/main/docs/site/changelog.md). This repository has
the same history, and the tags from `v0.2.0` on the same files.

## Unreleased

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
