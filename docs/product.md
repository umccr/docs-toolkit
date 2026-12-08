# Product

docs-toolkit is `umccr-docs`, the toolkit that checks, builds, exports and publishes every documentation site on
[docs.umccr.org](https://docs.umccr.org), and the theme those sites share. This page covers what it does, who uses it,
where it stands and what is open. [Structure](structure.md) covers its layout and resources, [Tech stack](tech.md) its
technology, and the [Runbook](runbook.md) how to change and release it.

## What it is

Each UMCCR team writes its site in its own repository, and [umccr/docs-platform](https://github.com/umccr/docs-platform)
publishes it at `https://docs.umccr.org/<slug>/` behind UMCCR sign-in. The toolkit is the step in between. It checks a
site's `docs-site.yml` and Markdown, or an Obsidian vault, builds the site with Astro and Starlight in the UMCCR theme,
checks the built site, exports the pages for the chat panel, and uploads the site.

Every site gets the same theme, Markdown and scripts. No site can bring code of its own: all sites share one browser
origin, where the sign-in page keeps the reader's tokens, so a script on one page could act as the reader on every
site.

| Fact | Value |
| --- | --- |
| Repository | [umccr/docs-toolkit](https://github.com/umccr/docs-toolkit), public, MIT licence |
| Command | `umccr-docs`, `scripts/cli.ts` in the `umccr-docs` package |
| Version on `main` | `1.0.0`, the toolkit on Astro and Starlight |
| Latest release, 2026-12-08 | `v1.0.0`, the code of its release candidate `v1.0.0-rc.3` |
| Older line | `v0.3.3`, the Python toolkit on MkDocs, with fixes from the `v0.3` branch until 2027-05-05 |
| Distribution | git tags with immutable GitHub releases; not on npm |
| Runtime | Node.js 24, which runs the TypeScript directly; pnpm 10 through corepack |
| Engine | Astro `7.4.13` with Starlight `0.43.1` |
| Sites, on 2026-12-08 | `/orcasonar/`, `/platform/` and `/management-knowledgebase/`, from `docs-site.yml`, pinned to `v1.0.0-rc.3` until docs-platform removes the pins |
| Owner | the UMCCR platform team |

## Who uses it

| Who | How |
| --- | --- |
| Site owners | run `check` and `serve` against their repository to preview a site as the pipeline builds it ([Onboarding](https://github.com/umccr/docs-platform/blob/main/docs/site/onboarding.md)) |
| The site pipeline | `UMCCR-DocsSitesPipeline` in docs-platform runs `check`, `build`, `verify-site` and `export-kb` with no write access, then `publish` in each stage |
| docs-platform's CI | builds `/platform/` with the latest release on every pull request |
| Readers | see the theme: navigation, search, the catalogue, the account menu, the chat panel and diagrams |
| OrcaSonar | indexes the documents `export-kb` writes, to answer in the chat panel |
| The platform team | maintains and releases the toolkit, and moves sites between releases |

## What it does

| Command | Does |
| --- | --- |
| `umccr-docs check` | checks `docs-site.yml` and every page, and reports every problem in one run |
| `umccr-docs build` | checks, then builds the site into `--site-dir` (default `site/`) |
| `umccr-docs serve` | the site on `http://localhost:4321/<slug>/`, staged again as its files change |
| `umccr-docs fetch <owner/repo>` | clones a site's repository into `.sites/`, or updates it, for a preview |
| `umccr-docs verify-site <dir>` | checks a built site before it is published |
| `umccr-docs export-kb` | writes each page as a document with metadata, for OrcaSonar |
| `umccr-docs publish <dir>` | uploads a site and its documents; the site pipeline runs it |

- **The settings.** `docs-site.yml` holds only what a site decides: its `slug`, `title`, `description`,
  `repository`, `branch`, `docs` folder, `home` page, `nav`, `format`, and for a vault `properties` and `obsidian`.
  The platform owns everything else. On a repository that still has a `mkdocs.yml`, `check` prints it written as
  `docs-site.yml`.
- **The contract.** Pages are `.md` files. Pages, their front matter, the settings and HTML, SVG or XML files may not
  hold `<script>`, event handlers, frames, `<base>` or `javascript:` URLs. Pages are checked as Astro renders them, so
  HTML inside code passes. Markdown that Starlight would draw differently from MkDocs, such as content tabs or
  attribute lists, stops the build with what to write instead. Authors read the rules in docs-platform's
  [Authoring](https://github.com/umccr/docs-platform/blob/main/docs/site/authoring.md) page, and
  [Checks and errors](checks.md) lists every message.
- **Staging.** The build copies the files under `docs` that git would commit into the toolkit's own Astro project, in
  place of the last site's. Every page keeps the URL MkDocs gave it, and its title. Links are checked, links to
  headings included; a link that leaves `docs` points at the file on GitHub. A `home` page is published as the front
  page.
- **Obsidian vaults.** With `format: obsidian`, the build turns wikilinks, callouts, comments, and the queries in
  ```` ```base ```` and ```` ```tasks ```` blocks into plain Markdown, and shows chosen front matter as a properties
  card. Syntax outside the supported subset, such as embeds, block references or Dataview, stops the build with the
  note and line. A link to a missing note only warns.
- **Pre-publish checks.** `verify-site` requires `index.html`, `404.html` and the search index, lets pages load only
  the theme's scripts, and refuses hidden files, symlinks, source maps, key files, oversized files, text that looks like
  a credential, and code that could run.
- **Documents for the chat.** `export-kb` writes each page as Markdown with absolute links, beside a `.metadata.json`
  in the Bedrock knowledge base format: `doc_id`, `site`, `title`, `url`, `commit` and `updated`.
- **Safe publishing.** `publish` narrows the stage's `docs-publisher` role to the site's own prefixes, skips a site
  release older than the live one, uploads before it deletes, writes its marker last, and refuses to delete most of a
  site by mistake.
- **The theme.** The header, search, navigation and breadcrumbs, each page's date and GitHub link, code blocks,
  callouts, Mermaid diagrams, the catalogue, the account menu and the chat panel, the same on every site.

## How docs.umccr.org uses it

```mermaid
flowchart LR
    tag["Tag vX.Y.Z on main"] --> latest["GitHub release, marked Latest"]
    push["Push to a site's docs paths"] --> dispatcher["Dispatcher"]
    dispatcher --> fetch["Fetch build: latest becomes a tag"]
    latest -.-> fetch
    fetch --> build["Build: check, build, verify-site, export-kb"]
    build --> beta["Publish beta: docs.dev.umccr.org"]
    beta --> prod["Publish prod: docs.umccr.org"]
```

Each site's entry in docs-platform's registry has a `toolkitRef`: `latest`, unless it pins a tag or a commit. When a
push starts a site release, the fetch build turns `latest` into the latest release's tag, and every step of the site
pipeline installs that release. A toolkit release therefore reaches every unpinned site at its next push, with no
change in docs-platform
([ADR-0011](https://github.com/umccr/docs-platform/blob/main/docs/design/adr/0011-latest-toolkit-release.md)).
[Structure](structure.md#how-docs-platform-runs-the-toolkit) has the commands each step runs.

## Principles

1. **Sites cannot run code.** The contract and `verify-site` keep scripts out of every page, and the theme's own
   scripts are files, never inline, so the Content Security Policy refuses any other. A change to them is a security
   change.
2. **The rendered page decides.** Checks run on pages as Astro renders them, after staging.
3. **Strict by default.** Every problem stops the build, all of them reported in one run, and unsupported syntax is
   reported rather than drawn wrongly.
4. **Building never holds publishing rights.** The build cannot write, and a publish is narrowed to one site.
5. **The live site only moves forward.** An older site release never replaces a newer one.
6. **Everything is pinned.** Packages by the lockfile, hooks and actions by commit.
7. **A release reaches the sites.** Review and the release are the last gate, so breaking changes go out as
   pre-releases first.
8. **The repository is public.** It never holds credentials or private content
   ([SECURITY.md](https://github.com/umccr/docs-toolkit/blob/main/SECURITY.md)).

## Limits

- Hosting, sign-in and the pipelines belong to docs-platform, and the chat's answers to OrcaSonar.
- docs.umccr.org's origin, slug rules, theme, S3 layout, SSM parameters and publisher role are built in.
- Mermaid diagrams are drawn in the reader's browser, so no check catches a broken one.
- One site builds at a time in one checkout of the toolkit: a build replaces the last site staged there.

## Where it stands, on 2026-12-08

| Date | Milestone |
| --- | --- |
| 2026-10-21 | `v0.1.0`, the first release, tagged in docs-platform; `v0.1.1` put the theme's script back in the package |
| 2026-10-28 | `v0.2.0`, a new look for every site; `v0.2.1`, bare URLs as links and Tasks queries as lists |
| 2026-11-04 | `v0.3.0`, a GitHub link under each title and Mermaid diagrams; `v0.3.1`, a link-rewriting fix |
| 2026-11-11 | moved to umccr/docs-toolkit with its history and its tags from `v0.2.0` ([ADR-0010](https://github.com/umccr/docs-platform/blob/main/docs/design/adr/0010-toolkit-repository.md)) |
| 2026-11-18 | `v0.3.2`, the first release from here; sites follow the latest release |
| 2026-12-01 | the move to Astro and Starlight decided ([ADR-0003](https://github.com/umccr/docs-platform/blob/main/docs/design/adr/0003-build-engine.md)) |
| 2026-12-04 | `v0.3.3`, a security fix: pages carry no inline script, so docs-platform's policy refuses them |
| 2026-12-04 | `v1.0.0` built: every command and the whole theme in TypeScript ([Moving to Astro and Starlight](astro-starlight.md)) |
| 2026-12-05 | `v1.0.0-rc.1`, its release candidate: a pre-release, which only sites pinned to it build with |
| 2026-12-07 | `v1.0.0-rc.3`: `publish` counts pages for its mass-delete guard, so a site moving from `v0.3` can publish |
| 2026-12-07 | `/orcasonar/`, `/platform/` and `/management-knowledgebase/` build with `v1.0.0-rc.3`, from `docs-site.yml` |
| 2026-12-08 | `v1.0.0`, the latest release: `v1.0.0-rc.3`'s code |

Release notes from `v0.3.2` are in [CHANGELOG.md](https://github.com/umccr/docs-toolkit/blob/main/CHANGELOG.md), and
earlier ones in docs-platform's [changelog](https://github.com/umccr/docs-platform/blob/main/docs/site/changelog.md).

## Open items

| Open item | Decided in |
| --- | --- |
| docs-platform's registry: the sites' `v1.0.0-rc.3` pins removed, then the pip install | [Moving to Astro and Starlight](astro-starlight.md#steps) |
| A UMCCR profile that gathers the docs.umccr.org values, so others could use the toolkit | [ADR-0010](https://github.com/umccr/docs-platform/blob/main/docs/design/adr/0010-toolkit-repository.md) |
| Rulesets: `main` requires no approval or checks yet, and nothing protects `v*` tags | [Repository settings](runbook.md#repository-settings) |
| GitHub releases for the carried-over tags `v0.2.0` to `v0.3.1`, needed before rolling back to one | [Roll back a release](runbook.md#roll-back-a-release) |
| A linter for the TypeScript | [Moving to Astro and Starlight](astro-starlight.md#steps) |

## Vocabulary

| Term | Meaning |
| --- | --- |
| site, slug | one docs.umccr.org site, served at `/<slug>/` and stored under `sites/<slug>/`. A slug is lowercase letters, digits and inner hyphens, at most 49 characters; `sites` is reserved |
| settings | a site's `docs-site.yml`, at its repository's root |
| contract | what a site's settings, pages and files may contain |
| staging | copying a site's pages and files into the toolkit's Astro project, in place of the last site's, before Astro builds it |
| docs folder | the folder of a site's pages, `docs` in its settings |
| home page | the page `home` names, published as the site's front page |
| documents | the pages as Markdown, each with a `.metadata.json` file, for OrcaSonar |
| marker | `sites/<slug>/_publish.json`, which `publish` writes last, recording the site release |
| toolkit release | a `vX.Y.Z` tag on `main` and the GitHub release made for it |
| latest release | the GitHub release marked Latest: the highest released version |
| pre-release | a toolkit release whose tag has a suffix, such as `v1.0.0-rc.1`; never latest |
| site release | one numbered build and publish of one site by the site pipeline |
| toolkit ref, pin | the toolkit release a site builds with, its `toolkitRef`: `latest`, or a pinned tag or commit |
| registry | `DOCS_SITES` in docs-platform's `infrastructure/sites.ts` |
| fetch build | docs-platform's CodeBuild project that clones a site's commit and resolves `latest` |
| `docs-publisher` | each stage's publishing role, narrowed to one site per publish |
