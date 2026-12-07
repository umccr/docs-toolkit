# Checks and errors

Every check `umccr-docs` runs, the message it prints when a check fails, and the fix, as of `v1.0.0`. Search for the
words in your message: placeholders such as `<page>` and `<slug>` stand for the values it names. Authors read the rules
themselves in docs-platform's [Authoring](https://github.com/umccr/docs-platform/blob/main/docs/site/authoring.md)
page.

## How problems are reported

A failure prints `error:`, what failed, and one problem per line, then exits with status 1. Problems name the file in
the site's repository and the line, and `check` lists every problem of a stage in one run:

```text
error: 3 problems in Example site:
  - docs/index.md:6: 'missing.md' is not a file in the docs folder
  - docs/index.md:8: a <script> element is not allowed
  - docs/index.md:10: link '#no-such' goes to #no-such, which this page has no heading or anchor for
```

A run stops at the first stage with problems: the settings, then staging, then the pages as Astro renders them.
Warnings start `warning:` and do not fail. A mistyped command or option prints the usage and exits with status 2, and
an AWS error in `publish`, such as `AccessDenied`, prints the SDK's error.

| Command | Checks |
| --- | --- |
| `check` | the settings, staging, and every page as rendered, links to headings included |
| `build` | the same, then writes the site |
| `serve` | the same, but prints each problem as `problem: ...` and keeps serving |
| `export-kb` | the settings and staging |
| `verify-site` | the built site |
| `publish` | its arguments, the bucket, the live site release, the documents, then the site |

In the site pipeline, any of these stops the site release at Build or publish, and the live site stays as it was.

## The settings: docs-site.yml

Listed under `docs-site.yml has <n> problems:`.

| Message | Fix |
| --- | --- |
| `<path> does not exist` | run where `docs-site.yml` is, or pass `--config` |
| `<path> is a MkDocs configuration. From v1.0.0 a site's settings are in docs-site.yml, ...` | save the `docs-site.yml` it prints beside `mkdocs.yml`, and delete `mkdocs.yml`; the lines after `Left out of it:` say why each key is not needed |
| `docs-site.yml is not plain YAML; custom tags such as !ENV are not supported:` | fix the YAML, and write values instead of tags |
| `docs-site.yml must be a mapping of keys to values` | use `key: value` pairs |
| `'<key>' is not a key of docs-site.yml; its keys are slug, title, ...` | remove the key, or correct its spelling |
| `slug is required`, `title is required`, `<key> must be text` | set the value, as text |
| `slug '<slug>' must be lowercase letters, digits and inner hyphens, at most 49 characters`, `slug 'sites' is reserved` | choose a valid slug; it must match the site's registry entry |
| `repository must be a GitHub repository, https://github.com/<owner>/<repo> (found '<value>')` | give the repository's address, without `.git` or a path |
| `branch '<branch>' is not a branch name` | correct `branch` |
| `docs must be a folder relative to docs-site.yml` | give a relative path, such as `docs` |
| `home must be a page in the docs folder, such as Home.md (found '<value>')` | give a `.md` path inside `docs` |
| `format must be one of markdown, obsidian` | correct `format` |
| `properties must be a list of text`, `obsidian must be a mapping, with prefer_folders and sort_orders`, `obsidian.sort_orders must map a property to a list of its values, lowest first` | write them as [templates/docs-site.yml](https://github.com/umccr/docs-toolkit/blob/main/templates/docs-site.yml) and the example vault do |
| `nav[<n>]: a link needs a title, as in '- Title: <url>'`, `nav[<n>] must be a page, or one 'Title: page', 'Title: link' or 'Title: [items]'`, `nav[<n>]: '<target>' must be an https:// link or a page` | write each entry as a page, `Title: page`, `Title: https://...` or `Title: /path/` for a link, or `Title: [entries]` for a section |
| `<where>: <description> is not allowed` | a title or other value, at `<where>` such as `nav[0].Home`, holds markup that could run ([What could run code](#what-could-run-code)) |
| `the site is built as '<slug>', but docs-site.yml's slug is '<other>'` | the pipeline's `--slug` and the settings disagree: correct `slug`, or the registry entry |

## Staging

Listed under `<n> problems with the site:`. `<docs>` is the docs folder's path in the repository.

| Message | Fix |
| --- | --- |
| `the docs folder <path> does not exist`, `the docs folder <path> is outside the repository` | point `docs` at a folder inside the repository |
| `<file> is a symlink leading outside the repository` | copy the file in instead |
| `<docs>/<file>: rename it to .md, the only page extension` | rename a `.markdown`, `.mdown`, `.mkdn`, `.mkd` or `.mdwn` page |
| `<docs>/<file>: pages are Markdown, .md, which runs no code` | an `.mdx` or `.mdoc` page: write it as `.md` |
| `docs-site.yml: home '<home>' is not a page in the docs folder` | correct `home` |
| `the docs folder has both index.md and the home page <home>; keep one` | remove one of them |
| `<docs>/<folder>/README.md: <folder>/index.md is its folder's index page, which MkDocs published instead; keep one` | remove or rename one of them |
| `<docs>/<a> and <docs>/<b> would both be published at /<slug>/<url>` | rename one of them |
| `docs-site.yml: nav lists '<page>', which is not a page in the docs folder` | correct the entry |
| `<docs>/<file>: the platform publishes its own files at <folder>` | move the file out of `_astro/` or `pagefind/`, or rename `favicon.svg`, `404.html` or `sitemap-*.xml` |
| `<docs>/<file>: a page is published at this path` | a file and a page would have the same URL: rename the file |
| `<docs>/<file>: must be UTF-8 text without NUL characters: it is served, and checked, as UTF-8` | save the HTML, SVG or XML file as UTF-8 |
| `<docs>/<file>: <description> is not allowed` | an HTML, SVG or XML file holds code that could run; readers can open it directly |

One warning: `<docs>/<page>: its front matter is not valid YAML: <error>, so it is shown as part of the page`. Fix
the YAML between the `---` lines.

## Refused Markdown

Markdown that MkDocs drew and Starlight would not, at its line, outside code. Each message says what to write instead.

| Message | Write instead |
| --- | --- |
| `content tabs (=== "<tab>") are not supported: use a heading for each tab` | a heading for each tab |
| `an attribute list ({ ... }) is not supported: leave it out; a heading takes its id from its text` | nothing: headings take their ids from their text |
| `keys written ++ctrl+k++ are not supported: write <kbd>Ctrl</kbd>+<kbd>K</kbd>` | `<kbd>` elements |
| `highlighting (==text==) is not supported: write <mark>text</mark>` | `<mark>` |
| `a definition list (...) is not supported: use a list with each term in bold, or a table` | a list or a table |
| `an abbreviation (*[HTML]: ...) is not supported: spell the term out where it first appears` | the term in full |
| `inline code highlighting (#!python ...) is not supported: write plain inline code, without #!python` | plain inline code |

`!!! note "Title"` and `??? note` callouts still work, as `:::note[Title]` and a collapsible one.

## The pages

Listed under `<n> problems in <site title>:`, at the line in the site's own file.

| Message | Fix |
| --- | --- |
| `<page>:<line>: '<url>' is not a file in the docs folder` | correct the link; links are relative to the page's file, as on GitHub |
| `<page>:<line>: link '<url>' leaves the docs folder; set repository in docs-site.yml so it can point at GitHub` | set `repository`; the link then points at the file on GitHub |
| `<page>:<line>: link '<url>' leaves the repository` | link to the file's address instead |
| `<page>:<line>: image '<url>' is outside the docs folder; move it inside so it is published` | move the image into the docs folder |
| `<page>:<line>: link '<url>' goes to #<anchor>, which <page> has no heading or anchor for` | correct the anchor: lowercase, hyphens for spaces, punctuation dropped, as on GitHub; or link to the page alone. To link to a place that is not a heading, put `<a id="<anchor>"></a>` there: any `id` in the page counts, and an `<a name>`. For a link to a heading of the same page, the message says `this page` |
| `<page>:<line>: <description> is not allowed` | markup at that line, outside code ([What could run code](#what-could-run-code)) |
| `<page>: the rendered page has <description>, which is not allowed` | markup only the rendered page has: from front matter or a vault's properties |

A link that leaves the docs folder goes to `<repository>/blob/<branch>/<path>`. Nothing checks that the file exists
there. A link with no extension, such as `guide/`, is left as written, and so are links in a page's own HTML.

### What could run code

| Description | Found in |
| --- | --- |
| `a <script> element` | `<script>`, in HTML or SVG |
| `an HTML event handler attribute` | `onclick=`, `onerror=` and the like, or set by an SVG animation |
| `an embedded frame or object` | `<iframe>`, `<frame>`, `<frameset>`, `<object>`, `<embed>` or `<applet>` |
| `a javascript: URL` | an address starting `javascript:` or `vbscript:`, even after spaces |
| `a <base> element` | `<base>`, which redirects every relative link |
| `an XML stylesheet`, `an XML entity declaration` | `<?xml-stylesheet ...?>` and `<!ENTITY ...>` in XML or SVG |

The scanner reads comments, CDATA and `<style>` contents as markup too, so a handler inside an HTML comment is still
reported. To show markup on a page, put it in a code block or inline code, which is shown and never run.

Staging writes each page's front matter itself, so Starlight's keys that add markup or links (`head`, `hero`,
`banner`, `editUrl`, `prev`, `next`, `sidebar.attrs`) never reach a page; the content schema refuses them as
`'<key>' is not allowed in a page: <why>`, which would mean a fault in the toolkit.

## Obsidian vaults

| Message | Fix |
| --- | --- |
| `<note>:<line>: [[<target>]] does not match any note` | a warning: the link shows as text until the note exists. For a front matter link, `<note>: frontmatter [[<target>]] ...` |
| `<note>:<line>: [[<target>]] is ambiguous: it matches <a>, <b>` | write `[[folder/note]]`, or set `obsidian.prefer_folders` |
| `<note>:<line>: embeds (![[<target>]]) are not supported` | link to the note or image instead |
| `<note>:<line>: [[<target>#^<block>]]: block references are not supported` | link to the heading instead |
| `<note>:<line>: Bases block: <reason>`, `<note>:<line>: Tasks block: <reason>` | keep the block within the subset below; the reason names what is outside it |

A link to a heading, `[[note#Heading]]`, is checked as any link to a heading is. A Bases or Tasks block inside a list
or a callout stays a code sample.

- **Bases blocks** support `filters` with `and`, `or` and `not`; `==`, `!=`, `.contains(...)`, `link("note")` and
  `file.inFolder("Folder")`; `this.file.name`, `this.file.path`, `this.file.folder` and `this.<property>`; and `table`
  views with `name`, `filters`, `order`, `sort` and `limit`, plus `properties.<name>.displayName`. Reasons include
  `view type '<type>' is not supported; use table` and `filter expression '<expression>' is not supported`.
- **Tasks blocks** support `done` and `not done`; `includes` and `regex matches` filters, and their negations, on the
  description, path, folder, file name and heading; date filters; `AND`, `OR`, `XOR` and `NOT` with parentheses; and
  `sort by`, `group by`, `limit`, `short mode`, `hide` and `show`. Reasons include `'<line>' is not supported` and
  `'<line>': placeholders are not supported; write the value instead`.

## The built site: verify-site

Listed under `<dir> is not safe to publish:`; a clean site prints `<dir> passed the pre-publish checks`.

| Message | Fix |
| --- | --- |
| `index.html is missing from the site root`, `404.html is missing from the site root` | publish the folder `build` wrote; add `index.md`, or set `home` |
| `pagefind/pagefind.js is missing: the site has no search index` | publish the folder `build` wrote |
| `index.html loads none of the theme's scripts: the site was not built by this toolkit` | build the site with `umccr-docs build` |
| `<file>: <description> is not allowed` | see [What could run code](#what-could-run-code); a page may load only the theme's scripts, files under `_astro/`, by `src` alone |
| `pages load scripts from /<other>/, which is not this site's /<slug>/` | with `--slug`: the site was built for another slug; build it with the right one |
| `pages load scripts from more than one site: /<a>/, /<b>/` | without `--slug`: the site mixes builds; build it again |
| `<file>: hidden files are not published`, `<file>: symlinks are not published` | remove the dotfile or symlink |
| `<file>: this kind of file must not be published` | remove the source map, key or certificate, Terraform state, database, or file named like a credential |
| `<file>: <n> MB is over the 25 MB limit`, `the site is <n> MB, over the 500 MB limit` | remove or shrink large files |
| `<file>: looks like it contains <what>` | remove the text that looks like an AWS key, a GitHub or Slack token or a private key, and rotate it if it is real. AWS's documented example keys pass |
| `<file>: must be UTF-8 text without NUL characters: ...` | save the file as UTF-8 |

## Export and publishing

| Message | Fix |
| --- | --- |
| `publish needs --slug` | give the site's slug |
| `Pass --bucket, or --role-arn to publish as the stage's docs-publisher role` | give one of them |
| `--release must be a whole number (found '<value>')` | correct `--release` |
| `'<arn>' is not a role ARN`, `assuming <arn> gave no credentials` | correct `--role-arn`, and check the caller may assume it |
| `/docs/content-bucket-name is missing here; deploy the hosting stack first` | use the right account, or deploy docs-platform's hosting stack there |
| `'<bucket>' is not a bucket name` | correct `--bucket` |
| `<dir> has no index.html; refusing to publish an empty or partial site` | publish the directory `build` wrote |
| `The site must not contain _publish.json; the publisher writes it` | rename that file |
| `Publishing would delete <n> of the <m> pages under sites/<slug>/. If that is intended (for example a restructure), rerun with --allow-mass-delete.` | check the build: it lost more than half the site's pages. Other files, named after their content, are not counted. For a deliberate restructure, the platform team reruns with `--allow-mass-delete`. The same guard covers documents under `docs/<slug>/` |
| `<dir> has no documents; refusing to empty docs/<slug>/`, `<dir> is not a directory; run umccr-docs export-kb first` | run `export-kb`, and check its output |
| `Some stale objects could not be deleted` | check the role's permissions, then publish again |

Two messages are not failures. `Skipping release <n> of <slug>: release <m> is already live` means a newer site release
is live, so nothing is published. `warning: /orcasonar/ingest-bucket-name does not exist in this account, ...` means
OrcaSonar is not deployed in that stage, so the pages publish without documents.

## fetch

| Message | Fix |
| --- | --- |
| `'<value>' is not a GitHub repository: give owner/repo, or its https:// or git@ address` | give `owner/repo` |
| `'<branch>' is not a branch name` | correct `--branch` |
| `.sites/<name> exists and is not a git clone: move it away first` | move or delete the folder |

## What no check catches

- **Mermaid diagrams**, which are drawn in the browser: one that does not parse shows as text, with the reason in the
  browser's console. Preview with `umccr-docs serve`.
- **Images from other sites**, which the Content Security Policy blocks. Put images in the docs folder.
- **Links that leave the docs folder,** and links in a page's own HTML.
- **What is fit to publish:** every signed-in UMCCR reader can read every site, and the chat panel can quote it.
