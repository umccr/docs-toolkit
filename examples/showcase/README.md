# Showcase

Every part of a page the docs.umccr.org theme draws, on synthetic pages: text, callouts, code, diagrams, tables,
images, a long page, deep navigation, and pages that hide parts of themselves. Use it to work on the look.

```sh
make preview                 # v1.0.0, on http://localhost:4321/example-showcase/, staged again as files change
make compare                 # v0.3 and v1.0.0 side by side, at phone, tablet and desktop widths in both schemes
```

`docs-site.yml` is the site's settings. `make compare` builds it with v0.3 too, from a `mkdocs.yml` it writes from
them, with the v0.3 worktree's toolkit. The page in Starlight's callout syntax (`write/callouts-directives.md`) shows
as plain text in v0.3.
