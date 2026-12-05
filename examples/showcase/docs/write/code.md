# Code

Code blocks are dark in both colour schemes. A header names the block's title or its language, and a button copies
the code.

## Languages

```python
def greet(name: str) -> str:
    """Say hello."""
    return f"Hello, {name}"
```

```typescript
export function slug(title: string): string {
  return title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-');
}
```

```yaml
slug: example-showcase
title: Showcase
nav:
  - Home: index.md
```

```json
{ "slug": "example-showcase", "pages": 14, "published": true }
```

```diff
- docs_dir: docs
+ docs: docs
```

```sql
SELECT slug, title FROM sites WHERE published ORDER BY slug;
```

```sh
pnpm umccr-docs build --config docs-site.yml --site-dir site
```

## Titles and plain text

```yaml title="docs-site.yml"
slug: example-showcase
repository: https://github.com/umccr/docs-toolkit
```

```text
Plain text has no header.
```

```
A block with no language has none either.
```

## Long lines

A line longer than the page scrolls sideways inside its block:

```sh
pnpm umccr-docs build --config examples/showcase/docs-site.yml --site-dir build/astro/showcase --slug example-showcase
```

## Diagrams

A `mermaid` block is drawn as a diagram, fitted to the page. A click on one that had to shrink shows it at full size.

```mermaid
flowchart LR
    push["Push to main"] --> dispatcher["Dispatcher"] --> pipeline[("Site pipeline")]
    pipeline --> dev["docs.dev.umccr.org"] --> prod["docs.umccr.org"]
```

```mermaid
sequenceDiagram
    participant Reader
    participant Site as docs.umccr.org
    Reader->>Site: GET /example-showcase/
    Site-->>Reader: the page, then its diagrams
```

```mermaid
flowchart LR
    a["A very long first step"] --> b["A second step with a long name"] --> c["A third step"] --> d["A fourth step"] --> e["A fifth step"] --> f["A sixth step, which makes it wide"]
```

Maths in a label, which Mermaid draws with KaTeX:

```mermaid
flowchart LR
    reads["$$\sum_{i=1}^{n} r_i$$"] --> coverage["coverage"]
```
