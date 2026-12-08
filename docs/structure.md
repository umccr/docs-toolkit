# Structure

How docs-toolkit is laid out, what a build reads and writes, where the toolkit runs, and the resources it uses. The
toolkit owns no infrastructure: docs-platform and OrcaSonar create every bucket, role and parameter it touches. What it
is for is in [Product](product.md), and what it is built with in [Tech stack](tech.md).

## Repository layout

```text
docs-toolkit/
├── scripts/                  the umccr-docs command, TypeScript run by Node.js
│   ├── cli.ts                check, build, serve, verify-site, export-kb, publish, fetch
│   ├── config/               docs-site.yml: its keys, and mkdocs.yml written as one
│   ├── stage/                a site into the Astro project: URLs, titles, the sidebar, front matter, refused syntax
│   ├── obsidian/             the Obsidian adapter: wikilinks, callouts, properties, Bases and Tasks blocks
│   ├── lib/                  shared with src/markdown/: the scan for code, slugs, files, YAML, problems, anchors
│   ├── verify/, export/      verify-site and export-kb
│   ├── publish/              S3, SSM and the one-site session (AWS SDK v3)
│   └── dev/                  fetch, and compare-look.ts for make compare
├── src/                      the Astro project every site builds in
│   ├── components/           the theme's components, which replace Starlight's
│   ├── markdown/             steps Astro runs on each page
│   ├── scripts/              the browser's code; chat/ is the chat panel
│   ├── lib/                  icons, navigation, the diagrams' styles; orcasonar/, the client for OrcaSonar
│   ├── styles/               umccr.css, ported
│   ├── content/docs/, content/files/, data/site.json    the staged site (ignored by git)
│   ├── content.config.ts     the pages' front matter, as staging writes it
│   └── route-data.ts         the browser tab's title, and the hide setting
├── astro.config.mjs          Starlight, the theme's components and the Markdown steps
├── templates/docs-site.yml   the settings a new site starts from
├── examples/                 basic-site/, obsidian-vault/ and showcase/: synthetic sites CI builds
├── tests/                    Vitest
├── docs/, docs-site.yml      these pages and their settings
├── .github/workflows/        ci.yml and release.yml
├── package.json              the version, the umccr-docs command, the dependencies
└── pnpm-lock.yaml, pnpm-workspace.yaml, tsconfig.json, Makefile, .pre-commit-config.yaml, CHANGELOG.md, CONTRIBUTING.md, SECURITY.md, LICENSE
```

The version is in `package.json`. `CHANGELOG.md` holds each release's notes under `## vX.Y.Z`.

## Modules

| Module | Does |
| --- | --- |
| `scripts/cli.ts` | the `umccr-docs` command; runs Astro's build or preview server in the same process, collecting every problem |
| `scripts/config/site-config.ts` | reads and checks `docs-site.yml` (`loadSiteConfig`) |
| `scripts/config/from-mkdocs.ts` | a site's `mkdocs.yml`, written as `docs-site.yml` |
| `scripts/stage/stage.ts` | stages a site: its pages into `src/content/docs/`, its files into `src/content/files/`, its settings into `src/data/site.json` |
| `scripts/stage/titles.ts`, `sidebar.ts`, `front-matter.ts` | titles and the sidebar by MkDocs's rules; each page's front matter, the page's own under `umccr.meta` |
| `scripts/stage/admonitions.ts`, `refused-syntax.ts` | `!!!` and `???` callouts written as Starlight's; the Markdown that stops the build |
| `scripts/obsidian/` | `vault.ts` resolves wikilinks; `links.ts`, `callouts.ts`, `properties.ts`, `bases.ts` and `tasks.ts` convert the syntax; `mapped.ts` keeps each line's place in the note |
| `scripts/lib/active-content.ts` | finds markup that could run code, read as a browser would (`unsafeHtml`) |
| `scripts/lib/anchors.ts`, `problems.ts` | links to headings, checked once every page is rendered; problems collected from every page |
| `scripts/lib/files.ts`, `media-types.ts` | the files git would commit; each file's `Content-Type`, and which open as documents |
| `scripts/lib/slug.ts`, `yaml.ts`, `markdown-text.ts` | the slug rules and the docs.umccr.org origin; YAML 1.1 as PyYAML read it; code-aware Markdown helpers |
| `scripts/verify/verify-site.ts` | the pre-publish checks (`verifySite`) |
| `scripts/export/export-kb.ts` | the documents for OrcaSonar (`exportKb`) |
| `scripts/publish/publish.ts`, `aws.ts` | uploads in a safe order; the publisher's session, narrowed to one site |
| `scripts/dev/fetch.ts`, `compare-look.ts` | `fetch`; `make compare` |
| `src/markdown/remark-links.ts` | links between the site's files become their URLs; a broken link is a problem |
| `src/markdown/remark-callouts.ts` | `:::note[Title]` and the rest, as the theme draws callouts |
| `src/markdown/rehype-*.ts` | code blocks, tables, the title and the line under it, permanent links, the ids pages have, and the scan for code |

## The theme

Starlight provides the routes, the sidebar's data and search's index. The theme's components draw every part a reader
sees, in place of Starlight's own, with `umccr.css` ported to their markup in `src/styles/`.

| Part | Components and scripts |
| --- | --- |
| The header: logo and "UMCCR Docs", the site's name, search, colour scheme, account | `Header.astro`, `SiteTitle.astro`, `ThemeSelect.astro`, `Account.astro` |
| Navigation, the phone drawer, "On this page" | `Sidebar.astro`, `SidebarEntries.astro`, `TableOfContents.astro`, `scripts/toc.ts` |
| Breadcrumbs, the title and the "Updated · GitHub" line | `PageTitle.astro`, `markdown/rehype-page-header.ts` |
| Code blocks, callouts, tables, permanent links | `markdown/rehype-code-blocks.ts` with Shiki, `scripts/code-copy.ts`, `markdown/remark-callouts.ts`, `markdown/rehype-tables.ts`, `markdown/rehype-heading-links.ts` |
| The pager, the footer with the site's provenance, the tab's title | `Pagination.astro`, `SiteFooter.astro`, `route-data.ts` |
| The colour scheme, set before the page is drawn | `ThemeProvider.astro`, `scripts/theme.js` |

The browser's code, every piece a file the page loads:

| Part | Does | Calls |
| --- | --- | --- |
| Search, `scripts/search.ts` | Pagefind's results with the sections of a page that match, a first row that asks the docs, and a last row that searches every site; `/`, ⌘K or Ctrl+K | `pagefind/pagefind.js`; the chat panel |
| Account menu, `scripts/account.ts` | shows who is signed in, for display only | the ID token Amplify keeps in `localStorage`; `/platform/`, `/_auth/signout` |
| Catalogue, `scripts/catalogue.ts` | fills the platform's front page with a card per site, and its question box | `/_platform/data/catalog.json`; the chat panel |
| Chat panel, `scripts/chat/` | Ask and Search through OrcaSonar, about this site or every site; ⌘I or Ctrl+I; the conversation kept from page to page | `/_auth/env.js`, `/_auth/token.js`; OrcaSonar's `/chat`, `/chat/history/{id}`, `/search` and `/feedback` |
| Diagrams, `scripts/mermaid.ts` | draws Mermaid in strict mode, loaded only on a page with a diagram, and refuses a drawing that holds script | Mermaid, from `_astro/` |

Search and the catalogue hand a question to the chat panel with a `umccr-chat:start` event on the document
(`scripts/chat/bus.ts`). The panel's client for OrcaSonar, `src/lib/orcasonar/`, takes its types from a pinned copy of
OrcaSonar's `openapi.yaml`. It sends the reader's ID token, refreshes it once when OrcaSonar answers 401, and keeps the
conversation's id in `sessionStorage` (`umccr-chat`). The panel builds answers into page elements itself, and never
parses what OrcaSonar returns as HTML.

docs-platform's Content Security Policy lets pages load scripts, styles, fonts and images only from docs.umccr.org,
connect only to it, OrcaSonar and Cognito, and run no inline script. Hence the system fonts, Mermaid from the site's own
files, and no images from other sites. Search compiles Pagefind's WebAssembly, which the policy allows with
`'wasm-unsafe-eval'`, in a worker loaded from the site's own `pagefind/pagefind-worker.js`, which `'self'` allows.

## From source to published site

```mermaid
flowchart TD
    src["docs-site.yml and the files git would commit"] --> load["Read the settings: config/"]
    load --> stage["Stage into src/content/ and src/data/site.json: stage/ and obsidian/"]
    stage --> astro["Astro's build, with the Markdown steps and the scan for code"]
    astro --> anchors["Links to headings checked"]
    anchors --> site["The site directory"]
    site --> verify["verify-site"]
    load --> export["export-kb: stages again, in memory"]
    export --> kb["The documents directory"]
    verify --> publish["publish"]
    kb --> publish
```

- **Inputs:** `docs-site.yml`, and the files under `docs` that git would commit, without dotfiles. The footer names
  `UMCCR_DOCS_SOURCE_REPO` and `UMCCR_DOCS_COMMIT`, or else `repository` and `git rev-parse HEAD`.
- **Staging:** the pages into `src/content/docs/` with front matter staging writes, the other files into
  `src/content/files/`, and `src/data/site.json` with the slug, the sidebar, every file's URL and the provenance. Each
  replaces the last site staged there.
- **Astro's build:** into `dist/`, with an empty cache so every page is rendered and checked, then moved to
  `--site-dir`. `check` builds into a temporary folder and deletes it.
- **Built site:** `index.html`, `404.html`, a `<page>/index.html` for each page, the theme's scripts and styles under
  `_astro/` with a hash in each name, the search index under `pagefind/`, `favicon.svg`, the sitemap, and the site's
  own files.
- **Documents:** a `<path>.md` and a `<path>.md.metadata.json` per page, under `kb/`. `export-kb` stages on its own,
  so the documents always match the pages.

The metadata for the basic example's Getting started page:

```json
{
  "metadataAttributes": {
    "doc_id": { "value": { "type": "STRING", "stringValue": "example-basic:guide/getting-started" } },
    "site": { "value": { "type": "STRING", "stringValue": "example-basic" } },
    "title": { "value": { "type": "STRING", "stringValue": "Getting started" } },
    "url": { "value": { "type": "STRING", "stringValue": "https://docs.umccr.org/example-basic/guide/getting-started/" } },
    "commit": { "value": { "type": "STRING", "stringValue": "0123abcd" } },
    "updated": { "value": { "type": "STRING", "stringValue": "2026-12-04" } }
  }
}
```

`doc_id` is `<slug>:<path without .md>`, with the home page as `index`, as `v0.3` made it, and survives edits, so
OrcaSonar's citations keep working. `site` is what "This site only" filters on, and `updated` is the day of the export.

## What publishing writes

| Key | When | `Cache-Control` |
| --- | --- | --- |
| `docs/<slug>/...` in OrcaSonar's ingest bucket | first, with `--documents` | not set |
| `sites/<slug>/<file>` in the docs bucket | every file, before any deletion | `public, max-age=31536000, immutable` under `_astro/`; `no-cache` for the rest |
| `sites/<slug>/_publish.json` in the docs bucket | last, after stale files are deleted | `no-cache` |

The marker, as the site pipeline writes it:

```json
{ "slug": "platform", "published": "2026-12-04T03:12:45+00:00", "files": 118, "deleted": 2, "release": 57,
  "repository": "umccr/docs-platform", "commit": "<commit>", "run_id": "<CodeBuild build ID>", "stage": "beta" }
```

## Where it runs

| Where | Runs | Access |
| --- | --- | --- |
| A developer's machine | `make` targets, and `serve` on any site | none, except a stage's admin credentials for a hand publish |
| docs-toolkit's CI | the audit, the types, tests, and `check`, `build`, `verify-site` and `export-kb` of the examples and these pages | read-only |
| docs-toolkit's release workflow | the GitHub release for each `v*` tag | `contents: write` |
| docs-platform's CI | a build of `/platform/` with the latest release | read-only |
| The site pipeline's Build, CodeBuild in the toolchain account | `check`, `build`, `verify-site`, `export-kb` | none beyond its artifacts |
| The site pipeline's publish steps, beta then prod | `publish` | `docs-sites-publish`, which may only assume `docs-publisher` |

## AWS resources

| Resource | Created by | Used for |
| --- | --- | --- |
| The docs content bucket, and SSM `/docs/content-bucket-name` | docs-platform's `UMCCR-DocsHostingStack`, in each stage | the site under `sites/<slug>/`, and its marker |
| OrcaSonar's ingest bucket and KMS key, and SSM `/orcasonar/ingest-bucket-name` | `UMCCR-OrcaSonarStatefulStack`, where OrcaSonar runs | the documents under `docs/<slug>/`; skipped with a warning when the parameter is missing |
| The `docs-publisher` role, path `/docs/` | docs-platform's hosting stack, in each stage | assumed by `publish --role-arn` |
| The `docs-sites-publish` role | docs-platform's `DocsInfrastructurePipeline`, in the toolchain account | the publish steps |

`publish` assumes `docs-publisher` for an hour as `docs-publish-<slug>`, which CloudTrail records, and reads the bucket
names from SSM. Its session policy, here for the slug `platform`, caps what the publish can do; AWS grants only what
both this policy and the role allow:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "*",
      "Condition": { "StringLike": { "s3:prefix": ["sites/platform/*", "docs/platform/*"] } } },
    { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": ["arn:aws:s3:::*/sites/platform/*", "arn:aws:s3:::*/docs/platform/*"] },
    { "Effect": "Allow", "Action": "ssm:GetParameter", "Resource": "*" },
    { "Effect": "Allow", "Action": ["kms:GenerateDataKey", "kms:Decrypt"], "Resource": "*",
      "Condition": { "StringLike": { "kms:ViaService": "s3.*.amazonaws.com" } } }
  ]
}
```

## GitHub resources

| Resource | Use |
| --- | --- |
| `.github/workflows/ci.yml` | two jobs on every pull request and push to `main` ([Tests and CI](tech.md#tests-and-ci)) |
| `.github/workflows/release.yml` | the GitHub release for each `v*` tag ([The tag system](runbook.md#the-tag-system)) |
| Tags and releases | tags `v0.2.0` to `v0.3.3`, `v1.0.0-rc.1` to `v1.0.0-rc.3`, and `v1.0.0`; `v0.3.2`, `v0.3.3` and `v1.0.0`, the latest, have GitHub releases, `v1.0.0-rc.1` and `v1.0.0-rc.3` pre-releases, and `v1.0.0-rc.2`, which the release workflow refused, none |
| The `v0.3` branch | the Python toolkit, for `v0.3.x` fixes until every site has moved |
| `https://github.com/umccr/docs-toolkit/releases/latest` | redirects to the latest release, which docs-platform reads to resolve `latest` |
| Rulesets | `protect-main` on `main`; none on tags yet ([Repository settings](runbook.md#repository-settings)) |

## How docs-platform runs the toolkit

From `infrastructure/toolchain/sites-pipeline.ts` in docs-platform (`INSTALL_TOOLKIT_RELEASE`). Each step runs on
CodeBuild's `standard:7.0` image with Node.js 24 and Python 3.12. It first refuses a `TOOLKIT_REF` that is not a release
tag or a full commit, then clones it into `$TOOLKIT_DIR` and installs it by what the release holds:

```sh
git clone --quiet https://github.com/umccr/docs-toolkit.git "$TOOLKIT_DIR"
git -C "$TOOLKIT_DIR" checkout --quiet "$TOOLKIT_REF"
if [ -f "$TOOLKIT_DIR/pnpm-lock.yaml" ]; then
  # v1.0.0 on: the lockfile's packages, with the pnpm package.json names, and umccr-docs on the path
  export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  (cd "$TOOLKIT_DIR" && corepack pnpm install --frozen-lockfile --reporter=append-only)
  printf '#!/bin/sh\nexec node %s/scripts/cli.ts "$@"\n' "$TOOLKIT_DIR" > "$TOOLKIT_BIN/umccr-docs"
  chmod +x "$TOOLKIT_BIN/umccr-docs"
elif [ -f "$TOOLKIT_DIR/requirements/build.txt" ]; then
  # v0.x: the hash-pinned engine and the package, with pip
  python -m pip install --quiet --require-hashes --no-deps -r "$TOOLKIT_DIR/requirements/build.txt"
  python -m pip install --quiet --no-deps "$TOOLKIT_DIR"
else
  exit 1   # a ref before v0.2.0
fi
umccr-docs --version
```

docs-platform's CI builds its own pages, `/platform/`, with the same lines, on the release and settings its registry
entry names.

Build runs the first four commands, and each publish step the last:

```sh
umccr-docs check --slug "$SLUG" --config "$CONFIG_PATH"
UMCCR_DOCS_SOURCE_REPO="$REPO" UMCCR_DOCS_COMMIT="$COMMIT" umccr-docs build --slug "$SLUG" --config "$CONFIG_PATH" --site-dir out/site
umccr-docs verify-site out/site
umccr-docs export-kb --slug "$SLUG" --config "$CONFIG_PATH" --commit "$COMMIT" --out out/kb
umccr-docs publish site --slug "$SLUG" --role-arn "$PUBLISHER_ROLE_ARN" --release "$RELEASE" --documents kb
```

`CONFIG_PATH` is the registry's `configPath`: `docs-site.yml` for a site on `v1`, `mkdocs.yml` for one on `v0.x`. These
commands, their options and the `UMCCR_DOCS_*` variables are an interface between the two repositories
([Change these together](tech.md#change-these-together)).
