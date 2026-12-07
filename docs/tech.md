# Tech stack and conventions

What docs-toolkit is built with, how it is tested, and the conventions for changing it. Versions are those pinned on
`main` for `v1.0.0`. What the toolkit is for is in [Product](product.md), and how it is laid out in
[Structure](structure.md).

## The stack

| Part | What |
| --- | --- |
| Language | TypeScript `6.0.3`, which Node.js 24 runs directly by stripping its types; `tsc` and `astro check` check them |
| Package manager | pnpm `10.34.5` through corepack (`packageManager` in `package.json`), with a frozen lockfile |
| Engine | Astro `7.4.13` with Starlight `0.43.1`; remark and rehype for the Markdown steps |
| Code blocks | Shiki `4.6.0`, in the theme's own step, not Expressive Code |
| Search | Pagefind `1.6.0`, through Starlight, run in the browser as WebAssembly |
| Diagrams | Mermaid `11.17.2`, loaded only on a page with a diagram; KaTeX overridden to `0.18.10` |
| Theme | Astro components in place of Starlight's, `umccr.css` ported to `src/styles/`, plain TypeScript in the browser, Octicons for icons |
| Publishing | the AWS SDK v3 for S3, SSM and STS, `3.1178.0` |
| Tests | Vitest `5.1.1`; happy-dom `21.0.4` for the browser's code |
| OrcaSonar's types | openapi-typescript `7.13.0`, from a pinned copy of OrcaSonar's `openapi.yaml` |
| Comparisons | playwright-core `1.65.1`, driving the Chrome installed on the computer |
| Repository checks | pre-commit `4.7.0`, with pre-commit-hooks `6.0.0`, detect-secrets `1.5.0`, actionlint `1.7.12` and zizmor `1.30.1` |
| CI | GitHub Actions, each action pinned by commit; the `gh` CLI for releases |

`pnpm-workspace.yaml` holds pnpm's rules: a release must be a week old before it is installed (`minimumReleaseAge`),
no dependency may run an install script (`strictDepBuilds`), and KaTeX is overridden for Mermaid.

## The engine

Material for MkDocs gets critical fixes only until 2027-05-05, and MkDocs 2.0 drops plugins and theming, so `v1.0.0`
builds with Astro and Starlight ([ADR-0003](https://github.com/umccr/docs-platform/blob/main/docs/design/adr/0003-build-engine.md),
[Moving to Astro and Starlight](astro-starlight.md)). The repository is the Astro project every site builds in, one
site at a time:

| Setting, in `astro.config.mjs` | Value |
| --- | --- |
| `site`, `base`, `trailingSlash` | `https://docs.umccr.org`, `/<slug>/`, and `always`, so every page is `<page>/index.html` |
| `publicDir` | `src/content/files/`: the site's own files, published as they are |
| `image` | the passthrough service: images are neither resized nor renamed |
| `markdown.processor` | remark and rehype, with the theme's steps ([Markdown](#markdown)) |
| Starlight's `components` | the theme's, for every part a reader sees |
| Starlight's `expressiveCode`, `markdown.headingLinks` | off: code blocks and permanent links are the theme's |
| `tableOfContents` | headings 2 to 6, as today's theme lists them |
| `vite.build.assetsInlineLimit` | `0`: every script is a file, none written into the page |

`umccr-docs` runs Astro's build in its own process, with an empty cache, so every page is rendered and checked on every
run, and collects the problems the Markdown steps find, so one run reports them all.

## Markdown

Every site gets CommonMark with GitHub's tables, task lists, footnotes, strikethrough and bare URLs as links, and:

| Step | Does |
| --- | --- |
| `remark-links.ts` | each link between the site's files becomes its URL; one that leaves `docs` points at GitHub; a missing file is a problem |
| `remark-callouts.ts` | `:::note[Title]` and the other kinds, with `{collapsible}`, drawn as the theme's callouts |
| `rehype-code-blocks.ts` | Shiki's highlighting, with a header naming the language or `title=`, `terminal` for shell, and a copy button |
| `rehype-tables.ts` | each table in a scrolling wrapper |
| `rehype-page-header.ts` | the title, and the line under it with the `updated:` date and a GitHub link to the file |
| Astro's heading ids, then `rehype-heading-links.ts` | GitHub-style ids, and a `¶` permanent link on each heading |
| `rehype-anchor-ids.ts` | records the ids each page has, for the check of links to headings |
| `rehype-active-content.ts` | the scan for code in pages, on every page as rendered, with its file and line |

Staging runs before Astro: `!!!` and `???` callouts are written as Starlight's, the Obsidian adapter converts a vault's
syntax, and content tabs, attribute lists, keys, `==highlight==`, definition lists, abbreviations and inline code
highlighting are refused ([Checks and errors](checks.md#refused-markdown)). `.mdx` and `.mdoc` pages are refused, and
Astro's MDX integration is not installed, so no page can hold a component.

## How the checks work

| Technique | Why |
| --- | --- |
| Pages are scanned as rendered, by a step in Astro's own Markdown pipeline | attributes, entities and front matter reach the page, not the source |
| Problems give the line in the site's own file, mapped back through staging and the Obsidian adapter | the author fixes the file they wrote |
| An HTML parser that reads comments, CDATA and `<style>` as markup too | SVG and MathML parse them; a false alarm beats a missed script |
| Documents decoded as strict UTF-8 | a loosely decoded UTF-16 file could hide a script from the scan |
| Staging writes every page's front matter, and the content schema refuses Starlight's keys that add markup | `head`, `hero`, `banner` and the like cannot reach a page |
| An empty cache for every build | Astro would otherwise skip an unchanged page, and its problems |
| Links to headings checked after every page is rendered | a page's ids are known only once it is rendered |
| One content-type table, ignoring the host's | the publisher, the contract and `verify-site` agree on every machine |
| `git ls-files` to choose the files | a local preview matches what CI has |
| A session policy on every publish | a misbehaving build cannot reach another site |

## Tests and CI

| In `tests/` | Covers |
| --- | --- |
| `site-config`, `yaml` | `docs-site.yml`, its conversion from `mkdocs.yml`, and YAML 1.1 |
| `stage`, `titles-and-sidebar`, `remark-links`, `admonitions`, `refused-syntax` | staging, URLs, titles, the sidebar, links and links to headings, `!!!` callouts, the refused Markdown |
| `active-content`, `rehype-active-content` | the scan for code, and its step in Astro |
| `obsidian`, `obsidian-site` | the Obsidian adapter, and the example vault built |
| `markdown-look`, `markdown-text` | the Markdown steps of the look, and the code-aware helpers |
| `verify-site`, `export-kb`, `publish`, `fetch` | the pre-publish checks, the export, publishing against a fake S3, and `fetch` |
| `cli` | the command end to end: every problem in one run, at its line; a build with no inline script |
| `chat-markdown`, `orcasonar`, `chat-panel` | the chat panel's Markdown, its event-stream reader, its client for OrcaSonar, and the panel in happy-dom |
| `search-account-catalogue` | search's rows, the account menu and the catalogue, in happy-dom |

On 2026-12-04, Vitest runs 22 files. CI runs two jobs on every pull request and push to `main`:

| Job | Runs |
| --- | --- |
| Types, tests and sites | `pnpm audit`, `pnpm typecheck`, Vitest, then `check`, `build`, `verify-site` and `export-kb` for the examples and these pages |
| Workflows and secrets | every pre-commit hook |

CI never builds a live site: their content may be private, and this repository's logs are public.

## Commands

| Command | Does |
| --- | --- |
| `make install` | the dependencies from the lockfile, and the pre-commit git hook |
| `make check` | `pnpm audit`, the types, then every pre-commit hook on every tracked file |
| `make test` | Vitest |
| `make sites` | `check`, `build`, `verify-site` and `export-kb` for the examples and these pages, into `build/` |
| `make preview` | the showcase on `http://localhost:4321/example-showcase/`; `SITE=` another example |
| `make compare` | the showcase as `v0.3` and `v1.0.0` draw it, side by side, in `build/compare/index.html` |
| `make tag` | the release tag, from `package.json`'s version, on `main` once the release pull request has merged |
| `make clean` | build output and the last staged site; `node_modules` stays |
| `pnpm sonar-types` | `src/lib/orcasonar/schema.d.ts`, from the pinned `openapi.yaml` |

## Conventions

- **The repository is public:** no credentials or private content
  ([SECURITY.md](https://github.com/umccr/docs-toolkit/blob/main/SECURITY.md)).
- **Security changes say so.** A pull request that changes the scan for code (`scripts/lib/active-content.ts`), its
  step, the content schema, `verify-site`, the content types or the theme's scripts says it is a security change.
- **No inline script, and no island.** Every script is a file the page loads; Astro writes an island's hydration
  script into the page, so the theme has none.
- **Releases reach the sites.** A change that needs sites to change ships as a pre-release first.
- **Everything is pinned:** packages exactly, with the lockfile; hooks and actions by commit, with the version in a
  comment.
- **Author errors are `DocsError`, or problems.** Messages name the file and line and say what to do, and `check`
  reports them all in one run.
- **Markdown rewriting goes through `markdown-text.ts`,** which leaves code alone.
- **British English** in messages and documentation.

## Change these together

| When you change | Also change |
| --- | --- |
| the version | `package.json` and `CHANGELOG.md` |
| how the toolkit is installed or run | `INSTALL_TOOLKIT` in docs-platform's `sites-pipeline.ts`, which must still install every release a site may name, and its CI's "Install the toolkit" step |
| a command, an option, `UMCCR_DOCS_SOURCE_REPO` or `UMCCR_DOCS_COMMIT` | docs-platform's pipeline commands and CI. They run every release a site may pin, so keep the old ones working |
| the slug rules | `MAX_SLUG_LENGTH` and `RESERVED_SLUGS` in docs-platform's `infrastructure/sites.ts` |
| SSM names, S3 prefixes or the session policy | docs-platform's hosting stack, and OrcaSonar's stateful stack |
| document metadata or `doc_id` | OrcaSonar, which filters on `site` and cites `doc_id` |
| the paths the theme calls | docs-platform's sign-in page, catalogue data and Content Security Policy, and OrcaSonar's API |
| OrcaSonar's API | `src/lib/orcasonar/openapi.yaml`, then `pnpm sonar-types` |
| where Astro writes scripts, `_astro/` | `THEME_SCRIPT_DIR` in `verify-site.ts`, and `cacheControlFor` in `publish.ts` |
| a contract rule or a message | docs-platform's [Authoring](https://github.com/umccr/docs-platform/blob/main/docs/site/authoring.md) page and [Checks and errors](checks.md) |
| Mermaid's version | compare the diagrams with `make compare`, in both colour schemes; Mermaid 12 changes their look |
| a CI job's name | the checks `main`'s ruleset requires |

## Deliberate, though it can look wrong

- **Not on npm.** Git tags serve the site pipeline and previews, without an account and a publishing workflow to keep.
- **One build per site, in the toolkit's own project.** A site brings Markdown, never a project of its own, so it
  cannot add components, integrations or scripts.
- **Starlight, but not its look.** The theme's components replace Starlight's, so sites keep today's look, and an
  upgrade of Starlight changes no part of it by itself.
- **Untracked files are built.** A preview shows a new page before it is committed; a hand publish builds from a clean
  `git archive` instead.
- **Every build renders every page.** The cache is empty each time: Astro would skip an unchanged page, and with it the
  scan for code.
- **No `aws s3 sync --delete`.** It never deletes files excluded by a filter, which would leave removed pages online.
- **The release check is not a lock.** Two publishes of one site must not overlap, so the site pipeline runs one site
  release at a time.
- **A wikilink to a missing note only warns.** One unwritten note should not stop a site from publishing.
- **The chat panel keeps its conversation in `sessionStorage`.** Pages load in full, so the panel reloads the
  conversation from OrcaSonar's history on each page.
