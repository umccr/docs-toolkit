# docs-toolkit

`umccr-docs`, the toolkit that checks, builds, exports and publishes every site on
[docs.umccr.org](https://docs.umccr.org), and the theme they share. It builds a repository's Markdown, or an Obsidian
vault, into a site with Astro and Starlight, drawn by the UMCCR theme's own components, and refuses anything that could
run code on the origin all the sites share.

> **Status, 2026-12-05:** `main` is toolkit `v1.0.0`, in TypeScript, and `v1.0.0-rc.1` is its release candidate, a
> pre-release ([Moving to Astro and Starlight](docs/astro-starlight.md)). The sites build with `v0.3.3`, the Python
> toolkit on MkDocs, until each moves to the candidate with a `docs-site.yml`; `v0.3.x` fixes come from the `v0.3`
> branch.

## Install

Node.js 24 (`.nvmrc`), with pnpm through the corepack it ships:

```sh
git clone https://github.com/umccr/docs-toolkit.git && cd docs-toolkit
corepack enable
pnpm install --frozen-lockfile
```

## Use

A site's settings are `docs-site.yml` at its repository's root; start from [templates/docs-site.yml](templates/docs-site.yml).
On a repository that still has a `mkdocs.yml`, `check` prints it written as `docs-site.yml`.

| Command | Does |
| --- | --- |
| `pnpm umccr-docs check --config <docs-site.yml>` | checks the settings and every page, and reports every problem with its file and line |
| `pnpm umccr-docs build --config <docs-site.yml> --site-dir <dir>` | checks, then builds the site into `<dir>` (default `site/`) |
| `pnpm umccr-docs serve --config <docs-site.yml>` | the site on `http://localhost:4321/<slug>/`, staged again as its files change |
| `pnpm umccr-docs fetch <owner/repo>` | clones a site's repository into `.sites/`, or updates the clone, for a preview |
| `pnpm umccr-docs verify-site <dir>` | checks a built site before it is published |
| `pnpm umccr-docs export-kb --config <docs-site.yml> --out <dir>` | writes each page as a document for OrcaSonar, the chat panel's service |
| `pnpm umccr-docs publish <dir> --slug <slug> --role-arn <arn>` | uploads a built site and its documents; the site pipeline runs it |

`--help` lists every option.

## How docs.umccr.org uses it

Every site builds with this repository's latest release, unless docs-platform's site registry pins a tag or a commit
(`toolkitRef`, [ADR-0011](https://github.com/umccr/docs-platform/blob/main/docs/design/adr/0011-latest-toolkit-release.md)).
The site pipeline installs a release that has a `pnpm-lock.yaml`, `v1.0.0` on, with pnpm, and an older one with pip,
so a site can be pinned to either while the sites move
([Structure](docs/structure.md#how-docs-platform-runs-the-toolkit)).

## Documentation

| Page | Covers |
| --- | --- |
| [Product](docs/product.md) | what the toolkit does, who uses it, where it stands |
| [Moving to Astro and Starlight](docs/astro-starlight.md) | the plan for `v1.0.0`, and how the sites move |
| [Structure](docs/structure.md) | the layout, a build from source to published site, and the resources it uses |
| [Tech stack](docs/tech.md) | what it is built with, how it is tested, and its conventions |
| [Runbook](docs/runbook.md) | how to develop, release and roll back |
| [Checks and errors](docs/checks.md) | every message, and its fix |
| [Questions](docs/faq.md) | short answers |

## Development

`make install`, then `make check`, `make test` and `make sites` before pushing; CI runs the same. `make preview`
serves the showcase, an example with every part of a page, and `make compare` shows each of its pages as `v0.3` and
this toolkit draw them, side by side. [CONTRIBUTING.md](CONTRIBUTING.md) has the setup, the conventions, and how to
update dependencies and release.

## Licence

MIT: see [LICENSE](LICENSE). To report a vulnerability, see [SECURITY.md](SECURITY.md).
