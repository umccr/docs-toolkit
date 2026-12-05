# Showcase

Every part of a page the docs.umccr.org theme draws, each on a page of its own, so a change to the look can be seen
everywhere it matters before it reaches a site.

## What is here

- [Getting started](start/install.md): numbered steps with commands, and a page of prose.
- [Text](write/text.md): headings at every level, emphasis, links, lists, task lists, quotes and footnotes.
- [Callouts](write/callouts.md) in MkDocs' syntax, and [the same in Starlight's](write/callouts-directives.md).
- [Code](write/code.md): languages, titles, long lines, and diagrams.
- [Tables](write/tables.md), narrow and wide, and [images](write/images.md).
- [A long page](reference/long-page.md) for "On this page", and [pages deep in the navigation](reference/deep/nested/page.md).
- [A page without its own heading](reference/no-heading.md), and [one that hides its parts](reference/quiet.md).

## How to use it

Run `make preview` in the repository and open <http://localhost:4321/example-showcase/>. The site is staged again as
its files change. `make compare` writes screenshots of every page, as v0.3 and as v1.0.0 draw it, side by side.
