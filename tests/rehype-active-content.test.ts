// The scan for code in pages as Astro runs it: Markdown to HTML as Astro does (GFM, raw HTML kept as written), then
// the step, before raw HTML is parsed.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { VFile } from 'vfile';
import { describe, expect, it } from 'vitest';

import { HANDLER, SCRIPT, SCRIPT_URL } from '../scripts/lib/active-content.ts';
import { findActiveContent, rehypeActiveContent, type Options } from '../src/markdown/rehype-active-content.ts';

async function render(markdown: string, frontmatter: object = {}, options: Options = {}): Promise<void> {
  const file = new VFile({ path: 'docs/page.md', value: markdown, data: { astro: { frontmatter } } });
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeActiveContent, options);
  await processor.run(processor.parse(file), file);
}

async function findings(markdown: string, frontmatter: object = {}) {
  const tree = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: true })
    .run(unified().use(remarkParse).parse(markdown));
  return findActiveContent(tree as Parameters<typeof findActiveContent>[0], frontmatter);
}

describe('rehypeActiveContent', () => {
  it('lets an ordinary page through, markup shown in code included', async () => {
    const page = [
      '# Guide',
      '',
      'Press <kbd>Ctrl</kbd>+<kbd>K</kbd>, see [the guide](../guide/) or <https://example.org>, and never `<script>`.',
      '',
      '```html',
      '<script>alert(1)</script>',
      '```',
      '',
      '<div class="umccr-guides" markdown>',
      '',
      '- [Onboarding](onboarding.md): add a configuration file.',
      '',
      '</div>',
      '',
      '- [ ] a task',
    ].join('\n');
    await expect(render(page, { title: 'Guide', description: 'How to <em>start</em>' })).resolves.toBeUndefined();
  });

  it('stops the build with every finding and its line', async () => {
    const page = [
      '# Page',
      '',
      '<script>alert(1)</script>',
      '',
      'Text with <img src=x onerror=alert(1)> inside.',
      '',
      '[A link](javascript:alert(1)) and [another](&#106;avascript:alert(2)).',
    ].join('\n');
    await expect(render(page)).rejects.toThrow(
      [
        "docs/page.md has markup that could run code in the reader's browser:",
        `  - docs/page.md:3: ${SCRIPT} is not allowed`,
        `  - docs/page.md:5: ${HANDLER} is not allowed`,
        `  - docs/page.md:7: ${SCRIPT_URL} is not allowed`,
      ].join('\n'),
    );
  });

  it('reports what only the rendered page has, such as front matter, without a line', async () => {
    await expect(render('# Page', { title: 'Hi <img src=x onerror=alert(1)>' })).rejects.toThrow(
      `docs/page.md: the rendered page has ${HANDLER}, which is not allowed`,
    );
  });

  it("counts lines in the file, front matter included, though Astro renders the body alone", async () => {
    const source = '---\ntitle: Page\n---\n\nIntro.\n\n<script>alert(1)</script>\n';
    const path = join(mkdtempSync(join(tmpdir(), 'umccr-docs-')), 'page.md');
    writeFileSync(path, source);
    const file = new VFile({ path, value: source.slice(source.indexOf('Intro.')), data: { astro: { frontmatter: {} } } });
    const processor = unified().use(remarkParse).use(remarkRehype, { allowDangerousHtml: true }).use(rehypeActiveContent);
    await expect(processor.run(processor.parse(file), file)).rejects.toThrow(`${path}:7: ${SCRIPT} is not allowed`);
  });

  it('shows the path as told', async () => {
    const display = (path: string) => path.replace(/^docs\//, 'PlatformServices/');
    await expect(render('<iframe src=x></iframe>', {}, { display })).rejects.toThrow('PlatformServices/page.md:1: ');
  });
});

describe('findActiveContent', () => {
  it('finds markup in comments and in multi-line HTML, at the line it starts on', async () => {
    const page = ['Intro', '', '<!-- <img src=x onerror=alert(1)> -->', '', '<div>', '<a', '  href="javascript:x">x</a>', '</div>'];
    expect(await findings(page.join('\n'))).toEqual([
      { description: HANDLER, line: 3 },
      { description: SCRIPT_URL, line: 5 },
    ]);
  });

  it('finds nothing in a page without markup that runs', async () => {
    expect(await findings('# Title\n\nPlain *text* and `<script>` in code.')).toEqual([]);
  });
});
