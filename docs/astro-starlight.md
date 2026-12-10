# Moving to Astro and Starlight

From `v1.0.0`, the toolkit builds sites with [Astro](https://astro.build) and
[Starlight](https://starlight.astro.build) instead of Material for MkDocs, and its commands are TypeScript run by
Node.js instead of Python. Sites keep their Markdown, their URLs and their look; their `mkdocs.yml` becomes
`docs-site.yml`. They move to the new toolkit one at a time. This page is the plan: what was decided, how the repository and a build look afterwards, and the steps.
[ADR-0003](https://github.com/umccr/docs-platform/blob/main/docs/design/adr/0003-build-engine.md) in docs-platform
records the decision.

Status on 2026-12-10: Steps 1 and 2 are done, save retiring the `v0.3` branch after 2027-05-05. `main` is TypeScript
only, and `v1.0.0` is the latest release, the code of its release candidate `v1.0.0-rc.3`. Every command works, for
Markdown sites and Obsidian vaults, and sites look as they did: the theme's components draw every part of the page,
the chat panel included ([The theme](#the-theme)). The three live sites moved to `v1.0.0-rc.3` on 2026-12-07, each
page at its URL, and follow the latest release since 2026-12-09; `/management-knowledgebase/` first fixed one link to
a heading, as `v0.3` never checked that site's anchors. `export-kb` writes the same documents as `v0.3.3`, save the
knowledgebase's properties cards, which are now HTML, and one title `v0.3` left with a backslash in it. `v0.3.x` fixes
come from the `v0.3` branch until 2027-05-05, though docs-platform's site pipeline installs `v1.0.0` and later only
since 2026-12-10.

## Why

- **The engine is ending.** Material for MkDocs gets critical fixes only until 2027-05-05. MkDocs 2.0 drops plugins
  and theming, and Zensical, which Material's team builds instead, is at 0.1 and runs only its own plugins.
- **The theme is hard to change.** Its script, `umccr.js`, is 1,842 lines in one file, and its stylesheet is 2,783
  lines that restyle Material's markup. With Starlight, each part of a page can be a small component of its own.
- **Astro fits the platform.** Plain Markdown in Astro runs no code, so sites still cannot bring scripts. Starlight
  brings navigation, search and dark mode, and the team's other frontends are already TypeScript and React.

## Decisions

| Topic | Decision |
| --- | --- |
| Engine | Astro 7 with Starlight, pinned by the lockfile |
| Toolkit | TypeScript in `scripts/`, which Node.js 24 runs directly; pnpm 10 through corepack |
| Name | the repository stays `umccr/docs-toolkit`, and the `umccr-docs` command keeps its commands and options |
| Site settings | `docs-site.yml` in place of `mkdocs.yml`, with only what a site decides ([Site settings](#site-settings)) |
| Builds | one per site, as today: the build puts a site's pages and settings into the project, in place of the last site's, and builds it for `/<slug>/` |
| Look | the UMCCR theme as sites look today, drawn by components that replace Starlight's ([The theme](#the-theme)); not Starlight's own look |
| Styles | `umccr.css` ported to the theme's own markup, in `src/styles/`: its tokens as CSS variables, and its sizes in rem from Material's 20px root, so they read as before |
| Components | `.astro` components, with plain TypeScript in the browser; no islands, whose hydration script Astro writes into the page |
| Search | Starlight's search (Pagefind), with "Ask the docs" as its first row; ⌘K or Ctrl+K opens it |
| Chat | the launcher in the corner, and ⌘I or Ctrl+I |
| Markdown | `.md` files only; Starlight's syntax is the documented one (see [Markdown](#markdown)) |
| Diagrams | Mermaid `11.17.2` from npm, drawn in the browser and loaded only on pages with a diagram |
| Code blocks | highlighted by Shiki in the theme's own Markdown step, not Expressive Code, so they keep today's header and copy button |
| Scripts | every script is a file the page loads, none inline, so docs-platform's Content Security Policy can refuse inline scripts |
| Files | images and other files are copied as they are, not resized or renamed |
| URLs | every page keeps the URL it has today |
| Versions | `v1.0.0`, with release candidates first; fixes for the MkDocs toolkit are `v0.3.x`, from `main` until this work merges, then from the `v0.3` branch |

Why Node.js rather than Bun: Astro's guide to Bun still warns that some integrations may not work, and CodeBuild's
images ship Node.js but not Bun. Node.js 22, which this repository uses now, reaches its end of life on 2027-04-30.

## How a site builds

```text
docs-platform's fetch build, as today: clones the site at the pushed commit and zips it
  ▼
Build, with no write access: docs-toolkit at the site's release, then pnpm install --frozen-lockfile
  umccr-docs check      docs-site.yml and every page against the contract, all problems in one run
  umccr-docs build
    1. stage            the site's pages → src/content/docs/, its other files → src/content/files/,
                        replacing the last site's; docs-site.yml → src/data/site.json: title, /<slug>/,
                        the sidebar, the URL of every file, provenance
    2. astro build      → dist/, with the UMCCR components, the links resolved, and the scan for code in pages
    3. move             dist/ → --site-dir
  umccr-docs verify-site, then umccr-docs export-kb
  ▼
Publish to beta, then prod: umccr-docs publish, as today
```

Git ignores `src/content/docs/`, `src/content/files/` and `src/data/site.json`: they hold whichever site was staged
last. To preview a site, clone this repository, run `pnpm install`, then
`pnpm umccr-docs serve --config <the site's docs-site.yml>`. `pnpm umccr-docs fetch <owner/repo>` first clones a site
into `.sites/`.

What staging keeps as MkDocs had it:

- **Only files git would commit,** and no dotfiles, as today.
- **Every URL.** A page's URL is its path without `.md`, with its case, spaces and a leading `_` kept:
  `Projects/My Project.md` is still `/<slug>/Projects/My%20Project/`. The home note and each `README.md` are their
  folder's index.
- **Titles, by MkDocs's rules:** the title in `nav`, else the front matter's `title`, else the heading the page starts
  with, else "Home" for the front page, else the file name. The page shows its own heading as before.
- **The sidebar:** `nav`, or without it every page by folder and file name, in MkDocs's order.
- **Links** are written relative to the page's file, as on GitHub. Each becomes the URL of what it points at; one that
  leaves the docs folder points at the file on GitHub; one to a file that is not there is a problem. Links in a page's
  own HTML are left as written.
- **Front matter** is YAML 1.1, as PyYAML read it. Staging writes each page's front matter itself, and keeps the page's
  own under `umccr.meta` for the components, so no page can set Starlight's keys.
- **Problems are reported at the line in the site's own file,** every one in one run.

## Site settings

`docs-site.yml`, at the root of a site's repository, holds only what the site decides. On a repository that still has
`mkdocs.yml`, `umccr-docs check` prints it written as `docs-site.yml`, with a note for each key it leaves out.

| Key | Holds | Was, in `mkdocs.yml` |
| --- | --- | --- |
| `slug` | the site's slug: `/<slug>/` | `site_url` |
| `title` | the site's name | `site_name` |
| `description` | one line about the site | `site_description` |
| `repository` | `https://github.com/<owner>/<repo>`, for each page's GitHub link and the footer | `repo_url`, `repo_name` |
| `branch` | the branch the GitHub links point at; `main` unless set | the branch in `edit_uri` |
| `docs` | the folder of pages, relative to the file; `docs` unless set | `docs_dir` |
| `home` | a page to publish as the front page, such as `Home.md` | `extra.platform.home` |
| `nav` | the sidebar, written as before | `nav` |
| `format` | `markdown`, or `obsidian` for a vault | `extra.platform.source_format` |
| `properties`, `obsidian` | for a vault, as before | `extra.platform.properties`, `extra.platform.obsidian` |

Left out: `edit_uri`, because the GitHub links come from `repository`, `branch` and `docs`; `validation`, because
links and anchors are always checked; `use_directory_urls`, `plugins` and `extra.platform.engine`, which every site
shares. None of the live sites set anything else.

## Repository layout

```text
docs-toolkit/
├── astro.config.mjs        Starlight, the UMCCR overrides and the Markdown steps; reads src/data/site.json
├── docs-site.yml           these pages' settings, as a site has them
├── package.json            "bin": umccr-docs → scripts/cli.ts
├── pnpm-lock.yaml, pnpm-workspace.yaml (pnpm's settings), tsconfig.json
├── src/
│   ├── assets/             the logo
│   ├── components/         the theme's components, which replace Starlight's, one small file each
│   ├── content/docs/       the staged site's pages (ignored by git)
│   ├── content/files/      its other files, Astro's public folder (ignored by git)
│   ├── content.config.ts   the pages' front matter, as staging writes it
│   ├── data/               site.json for the staged site (ignored by git)
│   ├── lib/                shared by components and steps: icons, navigation, the diagrams' styles;
│   │                       orcasonar/, the chat panel's client, typed from OrcaSonar's openapi.yaml
│   ├── markdown/           steps Astro runs on each page: links, callouts, code blocks, the title line, tables,
│   │                       permanent links, the ids pages have, the scan for code in pages, page ids
│   ├── scripts/            the browser's: colour scheme, search, "On this page", copy buttons, diagrams, the
│   │                       account menu, the catalogue, and chat/, the chat panel
│   ├── styles/             umccr.css, ported: tokens, layout, page text, code, search
│   └── route-data.ts       the browser tab's title
├── scripts/                the umccr-docs command, TypeScript run by Node.js
│   ├── cli.ts              check, build, serve, verify-site, export-kb, publish, fetch
│   ├── dev/                fetch.ts, and compare-look.ts: v0.3 and v1.0.0 side by side (make compare)
│   ├── lib/                shared by the commands and src/markdown/, such as the scan for code
│   ├── config/             docs-site.yml: its keys, and mkdocs.yml converted
│   ├── stage/              the site into src/content/: titles, the sidebar, front matter, `!!!` callouts,
│   │                       the refused syntax
│   ├── obsidian/           wikilinks, callouts, properties, bases, tasks
│   ├── verify/, export/    verify-site and export-kb
│   └── publish/            S3, the one-site session policy, SSM (AWS SDK v3)
├── tests/                  Vitest
├── examples/               a docs-site.yml each; showcase/ has every part of a page, for working on the look
├── templates/              docs-site.yml, for a site's repository
└── docs/, docs-site.yml    these pages, and their settings
```

The Python toolkit is gone from `main`. The `v0.3` branch keeps it, and `make compare` builds with it from a `v0.3`
worktree beside this one, or the `umccr-docs` that `UMCCR_DOCS_V03` names.

## The theme

Sites keep the look they have today. Starlight provides the routes, the sidebar's data and search's index; the
theme's components draw every part a reader sees, in place of Starlight's own, with `umccr.css` ported to their markup.
A component takes what Starlight gives it (its props and route data), never Starlight's markup, so an upgrade of
Starlight changes no part of the look by itself.

| Today | From `v1.0.0` |
| --- | --- |
| The header: logo and "UMCCR Docs", the site's name, search, colour scheme, repository (`partials/logo.html`) | `Header.astro`, `SiteTitle.astro` (the logo links to `/platform/`), `ThemeSelect.astro` |
| Search: the box in the header, its results and their keys, "Ask the docs" first and "Search all UMCCR documentation" last | `Search.astro` and `scripts/search.ts`, on Pagefind's own API, with the sections of a page that match; `/`, or ⌘K or Ctrl+K |
| The navigation: sections as small capitals over their pages, each on a rule; below desktop width, Material's drawer, a section a panel with a back arrow | `Sidebar.astro` and `SidebarEntries.astro`, with `<details>` for sections, so the drawer works without scripts |
| "On this page", marking the heading being read; on a phone, in the drawer | `TableOfContents.astro`, `scripts/toc.ts` |
| Breadcrumbs (`partials/path.html`) | `PageTitle.astro` |
| The title and the "Updated · GitHub" line (`partials/content.html`) | `markdown/rehype-page-header.ts`, which writes them into the page, after its own heading when it has one |
| Callouts: Material's kinds, `!!!` and `???` | `markdown/remark-callouts.ts` for `:::note[Title]`; staging writes `!!!` and `???` as those (`scripts/stage/admonitions.ts`) |
| Code blocks: dark, with a header naming the language or title, and the copy button (`CODE_TITLES` in `build.py`) | `markdown/rehype-code-blocks.ts`, with Shiki, and `scripts/code-copy.ts` |
| Tables, task lists, footnotes, permanent links | `styles/typeset.css`, `markdown/rehype-tables.ts`, `markdown/rehype-heading-links.ts` |
| The pager and the footer with the site's provenance (`partials/copyright.html`) | `Pagination.astro` and `SiteFooter.astro` |
| The browser tab: the site's name alone on its front page | `route-data.ts` |
| Mermaid (`umccr.js`) | `scripts/mermaid.ts`: strict, loaded only when a page has a diagram, refusing drawings that hold script, with Material's styles for diagrams |
| `umccr.css`: its tokens for both colour schemes | `styles/tokens.css`; the scheme is `<html data-theme>`, set before the page is drawn by `scripts/theme.js`, a file |
| The account menu (`umccr.js`) | `Account.astro` and `scripts/account.ts` |
| The catalogue and the question box on `/platform/` (`umccr.js`) | `scripts/catalogue.ts`, which fills the page's own placeholders |
| The chat panel (`umccr.js`) | `Chat.astro`, `scripts/chat/` and `lib/orcasonar/`; ⌘I or Ctrl+I |
| `hide: [navigation, toc]` in a page's front matter | `lib/navigation.ts`'s `hidden`: the sidebar hidden at desktop width, as Material did, and "On this page" left out |

`make compare` builds the showcase (`examples/showcase/`) with `v0.3` and with `v1.0.0`, and writes every page side by
side at phone, tablet and desktop widths in both colour schemes. On 2026-12-02 the two looked the same; so did
`/orcasonar/`'s design page, with its tables and diagrams. On 2026-12-04, `/platform/`'s front page, search, the
account menu and the chat panel looked the same too, at desktop and phone widths in both colour schemes.

## Sign-in and the chat panel

- **Sign-in does not change.** The edge cookie, `/_auth/`, `/_auth/session` and `/_auth/signout` stay docs-platform's.
- **The same contract with the sign-in page.** The chat panel loads `/_auth/env.js`, then `/_auth/token.js`, and asks
  `window.umccrDocsAuth.getIdToken()` for the reader's ID token, as `umccr.js` does.
- **A typed client for OrcaSonar.** Its types come from a pinned copy of OrcaSonar's `openapi.yaml`
  (`pnpm sonar-types`), and it covers `/chat` and its event stream, `/chat/history/{conversationId}`, `/search` and
  `/feedback`. A 401 gets one retry with a fresh token, then a link to sign in again.
- **Conversations survive page loads.** Starlight loads every page in full, where Material swapped pages in place, so
  the panel keeps the conversation's `conversationId`, and whether it is open, in sessionStorage, and reloads it from
  `GET /chat/history/{conversationId}`, without taking the reader's focus. A conversation history no longer has is
  forgotten.
- **Answers never become HTML.** The panel builds elements from OrcaSonar's answers, titles and snippets.

## Markdown

| Syntax | From `v1.0.0` |
| --- | --- |
| CommonMark, with GitHub's tables, task lists, footnotes, strikethrough and bare URLs | documented |
| Callouts: `:::note`, `:::tip`, `:::caution` and `:::danger`, with an optional `[title]` | documented |
| Code blocks with a language and `title="file.py"`, and Mermaid in a `mermaid` block | documented |
| HTML with Markdown inside, with blank lines around the Markdown | works, as on `/platform/`'s home page |
| `!!! note "Title"`, and `??? note` for a collapsible one | still works, as Starlight's callouts and `<details>`; not documented |
| Content tabs, `=== "Tab"` | refused: use headings |
| Attribute lists, `{ .class }` or `{ #id }` | refused: headings take their ids from their text |
| Keys, `++ctrl+k++` | refused: write `<kbd>Ctrl</kbd>+<kbd>K</kbd>` |
| `==highlight==` | refused: write `<mark>text</mark>` |
| Definition lists | refused: use a list with each term in bold, or a table |
| Abbreviations, `*[HTML]: …` | refused: spell the term out where it first appears |
| Inline code highlighting, `` `#!python x` `` | refused: write plain inline code |
| Obsidian vaults | as today; callouts become Starlight's four kinds, and folded callouts `<details>` |

A refused construct stops `check` and `build`, with the file, the line and what to write instead. On 2026-12-01, none
of the 254 pages of the three live sites used any of them.

## Security

- **Sites still cannot run code.** Pages must be `.md` files: `.mdx` and `.mdoc` are refused, and Astro's MDX
  integration is not installed.
- **The scan for code in pages moves into the build.** `scripts/lib/active-content.ts` is the port of
  `active_content.py`, with the same rules and messages ([Checks and errors](checks.md)). Astro runs it on every page
  as it renders it, through `src/markdown/rehype-active-content.ts`, which reports each finding with its file and line.
- **Starlight's front matter can add markup.** `head` adds tags to `<head>`, `hero` and `banner` are rendered as HTML,
  `sidebar.attrs` sets attributes on a link, and `editUrl`, `prev` and `next` take URLs. Staging writes every page's
  front matter itself, with the page's own under `umccr.meta`, and the content schema refuses these keys as well.
- **Every check sees every page.** Astro keeps each page as it rendered it and renders it again only when its file
  changes, so a page with a problem would pass the next check unchanged. `check`, `build` and `serve` start Astro with
  an empty cache.
- **`verify-site` keeps its rules.** Its list of the theme's files, and `publish`'s long cache for hashed files, move to
  Astro's `_astro/` folder.
- **No inline scripts.** Every script is a file the page loads: Astro would write small ones into the page, so
  `assetsInlineLimit` is 0, and the colour scheme's script, which must run before the page is drawn, is a file too.
  docs-platform's policy refuses inline scripts from toolkit `v0.3.3` on, and `v1.0.0` must keep it so; a test builds a
  site and finds no inline script.
- **Search needs WebAssembly.** Pagefind needs `'wasm-unsafe-eval'` in `script-src` in docs-platform's Content
  Security Policy. Its worker is the site's own `pagefind/pagefind-worker.js`, which `'self'` already allows.
- **Dependencies:** a frozen lockfile, no install scripts unless `pnpm-workspace.yaml` allows them, a week's wait before
  a new release can be installed, and `pnpm audit` in CI.
- **The live sites are never built in this repository's CI,** because its logs are public. They are compared locally,
  and on beta with a release candidate.

## Changes in docs-platform

On docs-platform's `feat/toolkit-v1` branch, 2026-12-04:

- **`sites.ts`:** `docs-site.yml` is the default `configPath`, and a settings file must be named `docs-site.yml` or
  `mkdocs.yml`. Each live site names `configPath: 'mkdocs.yml'` until it moves.
- **`sites-pipeline.ts`:** a release with `pnpm-lock.yaml` installs with `corepack pnpm install --frozen-lockfile`,
  and a `umccr-docs` wrapper that runs `node scripts/cli.ts`; an older release installs with pip as today, until no
  site pins a `v0.x` release. Both build projects run Node.js 24 and Python 3.12 on CodeBuild's `standard:7.0`.
- **`hosting-stack.ts`:** `'wasm-unsafe-eval'` in the content pages' `script-src`, for search.
- **The CI that builds `/platform/`:** the release and settings file of `/platform/`'s own registry entry, installed
  as the site pipeline installs them.
- **Pages:** Authoring and Onboarding for `docs-site.yml` and `v1`, and "Move a site to toolkit v1" in the runbook.
  `/platform/`'s home page builds with `v1` as it is.
- **Records:** ADR-0003, accepted on 2026-12-02 and merged on 2026-12-04, amends ADR-0010.

## Steps

### Step 1: build the new toolkit, December to January

- [x] Branch `v0.3` from `v0.3.2`, for fixes the live sites need in the meantime; it moved to `v0.3.3`, and onto
  GitHub, before Step 1 merged.
- [x] The Astro and Starlight project: pnpm, TypeScript and Vitest.
- [x] The scan for code in pages, ported with its tests, and run by Astro on every page.
- [x] Starlight's front matter that adds markup or links, refused by the content schema.
- [x] The settings: `docs-site.yml`, and `mkdocs.yml` converted to it.
- [x] Staging: the files git would commit, the URLs kept, titles and the sidebar by MkDocs's rules, the home note,
  links, and problems at the site's own lines. `/platform/` and `/orcasonar/` build with every page at its URL and
  every link in their pages going where it went.
- [x] The commands `check`, `build` and `serve`.
- [x] The rest of the contract, with the refused syntax, and links to headings checked.
- [x] The Obsidian adapter, with problems at the vault's own lines.
- [x] The look: the header, search box, sidebar and drawer, "On this page", title line and breadcrumbs, callouts, code
  blocks, tables, Mermaid, pager, footer and tab title, compared with `v0.3` in screenshots (`make compare`).
- [x] The showcase, an example with every part of a page, for working on the look (`make preview`).
- [x] Search's rows ("Ask the docs", "Search all UMCCR documentation", sections of a page), the account menu, the
  catalogue and the chat panel, with its typed client for OrcaSonar.
- [x] `fetch`.
- [x] `verify-site`, `export-kb` and `publish`, compared with `v0.3.3` on the live sites' sources.
- [x] CI: the audit, the types, tests, and `check`, `build`, `verify-site` and `export-kb` of the examples and these
  pages; the live sites compared locally. A linter is still to come.
- [x] The Python removed from `main`, with `requirements/`, the `mkdocs.yml` files and Python's CI (2026-12-03).
- [x] These pages rewritten for `v1.0.0`.
- [x] `v1.0.0-rc.1`, a pre-release (2026-12-05), and `v1.0.0-rc.3` in its place (2026-12-07): `rc.1`'s `publish`
  refused to replace a `v0.3` site's assets, and `rc.2`'s tag went on `rc.1`'s commit, so it has no release.

### Step 2: move the sites, February to March

- [x] docs-platform: the install step, `docs-site.yml` as the registry's default `configPath`, the Content Security
  Policy, CI and pages (`feat/toolkit-v1`, merged and deployed 2026-12-05).
- [x] Each site: its registry entry pinned to the release candidate with `docs-site.yml` as its settings, deployed,
  then the site's own pull request with `docs-site.yml` in place of `mkdocs.yml`.
- [x] `/orcasonar/` first, pinned to the release candidate: 8 pages, with diagrams (2026-12-07).
- [x] `/platform/`, with the catalogue home page (2026-12-07).
- [x] `/management-knowledgebase/`: 199 Obsidian notes (2026-12-07).
- [x] `v1.0.0`, which becomes the latest release, so unpinned sites build with it at their next push (2026-12-09).
- [x] docs-platform: the three registry entries' `v1.0.0-rc.3` pins removed, so each site follows the latest release
  (2026-12-09).
- [x] docs-platform: the site pipeline's pip install for `v0.x` removed, now that no site pins one; the registry
  refuses `v0.x` tags and `mkdocs.yml` (2026-12-10).
- [ ] Retire the `v0.3` branch after 2027-05-05 ([Retire the v0.3 line](runbook.md#retire-the-v03-line)).

## Risks

| Risk | Mitigation |
| --- | --- |
| Starlight is still 0.x, and a minor release can change what an override relies on | the lockfile pins it; components take Starlight's props and route data, not its markup; each upgrade is a pull request that builds the examples and compares screenshots |
| Material's fixes end on 2027-05-05 | every site moved to `v1` by 2026-12-09, and the `v0.3` branch is retired after that date |
| Search needs WebAssembly | the policy allows compiling WebAssembly only; pages still cannot hold scripts |
| Full page loads replace instant navigation | the chat panel reloads its conversation from OrcaSonar's history |
| A Node.js toolchain brings many dependencies | the lockfile, the release age, no install scripts, and `pnpm audit` |
