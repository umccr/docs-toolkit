import { rehypeHeadingIds } from '@astrojs/markdown-remark';
import rehypeStringify from 'rehype-stringify';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { VFile } from 'vfile';
import { describe, expect, it } from 'vitest';

import { codeTitle, rehypeCodeBlocks } from '../src/markdown/rehype-code-blocks.ts';
import { rehypeHeadingLinks } from '../src/markdown/rehype-heading-links.ts';
import { formatUpdated, rehypePageHeader } from '../src/markdown/rehype-page-header.ts';
import { rehypeTables } from '../src/markdown/rehype-tables.ts';
import { remarkCallouts } from '../src/markdown/remark-callouts.ts';

/** A page as the theme's Markdown steps draw it, in the order astro.config.mjs runs them. */
async function render(markdown: string, frontmatter: Record<string, unknown> = { title: 'Page' }) {
  const file = new VFile({ value: markdown, data: { astro: { frontmatter } } });
  const html = String(
    await unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkDirective)
      .use(remarkCallouts)
      .use(remarkRehype)
      .use(rehypeCodeBlocks)
      .use(rehypeTables)
      .use(rehypePageHeader)
      .use(rehypeHeadingIds)
      .use(rehypeHeadingLinks)
      .use(rehypeStringify)
      .process(file),
  );
  return { html, headings: (file.data as { astro: { headings: { text: string }[] } }).astro.headings };
}

describe('callouts', () => {
  it('draws one as an aside with its icon, then its title and text', async () => {
    const { html } = await render(':::warning[Before you push]\nCheck first.\n:::');
    expect(html).toContain('<aside class="umccr-callout umccr-callout--amber umccr-callout--warning">');
    expect(html).toMatch(/<svg class="umccr-callout__icon"[^>]*>/);
    expect(html).toContain('<p class="umccr-callout__title">Before you push</p>');
    expect(html).toContain('<p>Check first.</p>');
  });

  it('names a callout after its kind without a title, and has no title or icon with `notitle`', async () => {
    expect((await render(':::tip\nText.\n:::')).html).toContain('<p class="umccr-callout__title">Tip</p>');
    const { html } = await render(':::note{notitle}\nText.\n:::');
    expect(html).not.toContain('umccr-callout__title');
    expect(html).not.toContain('<svg');
  });

  it('folds a collapsible one into details, open only when asked', async () => {
    const folded = (await render(':::info[More]{collapsible}\nHidden.\n:::')).html;
    expect(folded).toContain('<details class="umccr-callout umccr-callout--blue umccr-callout--info">');
    expect(folded).toMatch(/<summary class="umccr-callout__title">.*More<\/summary>/s);
    expect((await render(':::success[More]{collapsible open}\nShown.\n:::')).html).toContain('<details class="umccr-callout umccr-callout--green umccr-callout--success" open>');
  });

  it('draws a callout inside another', async () => {
    const { html } = await render('::::note[Outer]\nOuter.\n\n:::warning\nInner.\n:::\n::::');
    expect(html.match(/<aside/g)).toHaveLength(2);
    expect(html.indexOf('umccr-callout--note')).toBeLessThan(html.indexOf('umccr-callout--warning'));
  });

  it('leaves a directive of another name for Starlight', async () => {
    expect((await render(':::tabs\nText.\n:::')).html).not.toContain('umccr-callout');
  });
});

describe('code blocks', () => {
  it.each([
    ['python', undefined, 'python'],
    ['py', undefined, 'python'],
    ['sh', undefined, 'terminal'],
    ['console', undefined, 'terminal'],
    ['text', undefined, ''],
    [undefined, undefined, ''],
    ['rust', undefined, 'Rust'],
    ['unknownlang', undefined, 'unknownlang'],
    ['yaml', 'title="docs-site.yml"', 'docs-site.yml'],
    ['yaml', "title='single'", 'single'],
  ])('a %s block with %s is headed %j', (language, meta, title) => {
    expect(codeTitle(language, meta)).toBe(title);
  });

  it('highlights a block under its header, with a copy button', async () => {
    const { html } = await render('```python\ndef f(): pass\n```');
    expect(html).toContain('<div class="umccr-code umccr-code--titled" data-language="python">');
    expect(html).toContain('<div class="umccr-code__title">python</div>');
    expect(html).toContain('class="umccr-code__copy"');
    expect(html).toContain('<pre class="umccr-code__pre" tabindex="0">');
    expect(html).toContain('style="color:var(--umccr-code-token-keyword)"');
  });

  it('gives plain text no header, and its copy button no label', async () => {
    const { html } = await render('```text\nplain\n```');
    expect(html).toContain('<div class="umccr-code" data-language="text">');
    expect(html).not.toContain('umccr-code__title');
    expect(html).not.toContain('<span>Copy</span>');
  });

  it('marks a diff’s removed and added lines', async () => {
    const { html } = await render('```diff\n- old\n+ new\n same\n```');
    expect(html).toContain('class="line umccr-code__deleted"');
    expect(html).toContain('class="line umccr-code__inserted"');
  });

  it('keeps a diagram’s text for the browser to draw', async () => {
    const { html } = await render('```mermaid\nflowchart LR\n  a --> b\n```');
    expect(html).toContain('<pre class="mermaid"><code>flowchart LR\n  a --> b</code></pre>');
  });
});

describe('the top of a page', () => {
  const source = { title: 'Setup', umccr: { sourceUrl: 'https://github.com/umccr/x/blob/main/docs/setup.md', meta: { updated: '2026-11-20T00:00:00.000Z' } } };

  it('writes the title and the line under it on a page without its own heading', async () => {
    const { html } = await render('Lead.\n', source);
    expect(html).toMatch(/^<h1 id="setup">Setup<a class="umccr-headerlink"[^>]*><\/a><\/h1>\n<p class="umccr-page-meta"><span>Updated 20 Nov 2026<\/span><a href="https:\/\/github.com\/umccr\/x\/blob\/main\/docs\/setup.md"/);
  });

  it('puts the line after the page’s own heading', async () => {
    const { html } = await render('# Own title\n\nLead.\n', source);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toMatch(/Own title<a[^>]*><\/a><\/h1>\n<p class="umccr-page-meta">/);
  });

  it('leaves the line out with `hide: [meta]`', async () => {
    const { html } = await render('# Quiet\n', { title: 'Quiet', umccr: { sourceUrl: 'https://x', meta: { hide: ['meta'] } } });
    expect(html).not.toContain('umccr-page-meta');
  });

  it.each([
    ['2026-11-20', '20 Nov 2026'],
    ['2026-01-05T00:00:00.000Z', '5 Jan 2026'],
    ['last week', 'last week'],
    [undefined, undefined],
  ])('shows `updated: %s` as %s', (value, shown) => {
    expect(formatUpdated(value)).toBe(shown);
  });
});

describe('headings and tables', () => {
  it('gives each heading a permanent link, and leaves it out of the heading’s name', async () => {
    const { html, headings } = await render('# Page\n\n## Setting up\n');
    expect(html).toContain('<h2 id="setting-up">Setting up<a class="umccr-headerlink" href="#setting-up" title="Permanent link" aria-label="Permanent link"></a></h2>');
    expect(headings.map((heading) => heading.text)).toEqual(['Page', 'Setting up']);
  });

  it('puts each table in a box that scrolls', async () => {
    const { html } = await render('| a |\n| - |\n| 1 |\n');
    expect(html).toMatch(/<div class="umccr-table"><table>/);
  });
});
