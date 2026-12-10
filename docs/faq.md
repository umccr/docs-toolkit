# Questions

Short answers to common questions about docs-toolkit, each with a link to the detail.

## Using the toolkit

### How do I install it to preview my site?

Install the release your site builds with, the latest unless its registry entry pins one, with Node.js 24, then run
`serve` with your site's `docs-site.yml`:

```sh
git clone --branch v1.0.0 https://github.com/umccr/docs-toolkit.git && cd docs-toolkit   # the release your site pins
corepack enable && pnpm install --frozen-lockfile
pnpm umccr-docs serve --config ../my-site/docs-site.yml   # http://localhost:4321/<slug>/
```

`curl -fsS -o /dev/null -w '%{redirect_url}\n' https://github.com/umccr/docs-toolkit/releases/latest` prints the
latest release. No site builds with `v0.3.x` any more: a repository with a `mkdocs.yml` moves first, as the next
answer says.

### My repository has a `mkdocs.yml`. How do I move it to `docs-site.yml`?

Run `pnpm umccr-docs check --config <your repository>/mkdocs.yml`. It prints the same settings written as
`docs-site.yml`, with a note for each key it leaves out. Save that beside `mkdocs.yml`, delete `mkdocs.yml`, and run
`check` again ([Moving to Astro and Starlight](astro-starlight.md#site-settings)). A registered site's entry in
docs-platform moves to `docs-site.yml` first
([Move a site to toolkit v1](https://github.com/umccr/docs-platform/blob/main/docs/site/runbook.md#move-a-site-to-toolkit-v1)).

### Why does `check` reject a key in my `docs-site.yml`?

The platform owns the theme, the Markdown and the scripts, so a site sets only its own details. The message lists the
keys there are ([Checks and errors](checks.md#the-settings-docs-siteyml)).

### Why does `check` refuse my content tabs, `==highlight==` or `++ctrl+k++`?

Starlight draws them differently from MkDocs, or not at all. The message says what to write instead, such as
`<mark>text</mark>` or `<kbd>Ctrl</kbd>+<kbd>K</kbd>` ([Checks and errors](checks.md#refused-markdown)).

### Can my site add JavaScript, analytics, an iframe or a component?

No. Every site shares one origin, which holds the reader's sign-in tokens. Pages are `.md` files, so `.mdx` and
components are refused. HTML inside a code block or inline code is fine: it is shown, not run.

### Why does my local preview differ from CI?

The toolkit builds every file git would commit, including new files not committed yet, and skips ignored files and
dotfiles. CI has only what was pushed.

### Why does my Mermaid diagram show as text?

It does not parse, and the browser's console says why. No build check catches it, so preview with
`umccr-docs serve`.

### Why does an image from another site not show?

The Content Security Policy loads images only from docs.umccr.org. Copy the image into the docs folder.

### How do I link to a file outside the docs folder?

Write a relative link, such as `[README](../README.md)`, and set `repository`. The build points it at the file on
GitHub.

### Why does a link to a heading stop the build?

The heading is not there, or its anchor is spelt differently: anchors are the heading in lowercase, with hyphens for
spaces and punctuation dropped, as on GitHub. Every link to a heading is checked, as `validation: anchors: warn` did
in `mkdocs.yml` ([Checks and errors](checks.md#the-pages)). To link to a paragraph that is not a heading, start it with
`<a id="my-anchor"></a>` and link to `#my-anchor`.

### Does a wikilink to a missing note fail the build?

No. It warns, and the link shows as `[[text]]`. Ambiguous links, embeds, block references and links to a missing
heading do fail ([Checks and errors](checks.md#obsidian-vaults)).

### Why does the chat panel say it is not available in my preview?

The panel needs docs.umccr.org's sign-in and OrcaSonar, which a preview has neither of. The account menu shows `?`
for the same reason.

## Releases and tags

### How do I release a new version?

Set the version in `package.json`, rename `## Unreleased` in `CHANGELOG.md` to the new version, merge, and push a
`vX.Y.Z` tag on the merge commit ([Runbook](runbook.md#release)).

### Which release does a site build with, and when does it move?

The one its `toolkitRef` names: `latest` by default, resolved when each site release starts, or a pinned tag or
commit. An unpinned site moves at its next push ([Runbook](runbook.md#how-a-site-chooses-its-release)).

### Why is my release not marked Latest?

A higher version is already released, or the tag has a suffix, which makes it a pre-release
([Runbook](runbook.md#which-release-is-latest)).

### How do I hold a site back, or roll a release back?

Pin the site's `toolkitRef` in docs-platform to hold it back. Mark the previous release Latest to move every unpinned
site back at its next push. Neither can go back to `v0.x`, which docs-platform no longer installs
([Runbook](runbook.md#roll-back-a-release)).

### Can I move or delete a tag?

No: sites build with tags. Fix the cause on `main` and release the next patch.

### Which release built a site?

The site pipeline run's `TOOLKIT_REF`, and its Build log line `umccr-docs <version>`.

## How it works

### Why Astro and Starlight?

Material for MkDocs gets critical fixes only until 2027-05-05, and MkDocs 2.0 drops plugins and theming. Plain
Markdown in Astro runs no code, and Starlight brings navigation and search, while the theme's own components keep the
look ([Moving to Astro and Starlight](astro-starlight.md#why)).

### What does `export-kb` produce?

A Markdown file and a `.metadata.json` per page, which OrcaSonar indexes for the chat panel
([Structure](structure.md#from-source-to-published-site)).

### Can one site's build write to another site?

No. The build has no write access, and `publish` narrows the publisher role to the site's own prefixes
([Structure](structure.md#aws-resources)).

### What is specific to docs.umccr.org?

The origin and slug rules, the theme and its branding, the S3 layout, the SSM parameters, the publisher role, the
links in exported documents, and the theme's account menu, catalogue and chat panel
([Product](product.md#open-items)).
