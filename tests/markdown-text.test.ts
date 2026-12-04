// The port of tests/test_markdown.py: what counts as code, and link rewriting that leaves code alone.
import { describe, expect, it } from 'vitest';

import { headingAnchor, maskCode, proseAndCode, rewriteLinks, segments } from '../scripts/lib/markdown-text.ts';

const MARK = '<b>MARK</b>';

// What Python-Markdown, with the platform's extensions, rendered as code: the rule the Obsidian adapter keeps.
const CASES: [string, string, boolean][] = [
  ['an indented block on its own', `    ${MARK}\n`, true],
  ['an indented line continuing a paragraph', `Para\n    ${MARK}\n`, false],
  ['an indented block after a paragraph', `Para\n\n    ${MARK}\n`, true],
  ['an indented block after a heading', `# Heading\n\n    ${MARK}\n`, true],
  ['a tab-indented block', `Para\n\n\t${MARK}\n`, true],
  ["a code block's later lines", `Para\n\n    one\n\n    ${MARK}\n`, true],
  ['the line after a code block', `Para\n\n    one\n${MARK}\n`, false],
  ["a list item's content", `- item\n\n    ${MARK}\n`, false],
  ["an ordered list item's content", `1. item\n\n    ${MARK}\n`, false],
  ["a list item's lazy content", `- item\nlazy\n\n    ${MARK}\n`, false],
  ["a nested list item's content", `- a\n- b\n    - nested\n\n        ${MARK}\n`, false],
  ['code in a list item', `- item\n\n        ${MARK}\n`, true],
  ['a paragraph after a list', `- item\n\npara\n\n    ${MARK}\n`, true],
  ['a dash line in a paragraph', `Para\n- not a list\n\n    ${MARK}\n`, true],
  ['a rule', `- - -\n\n    ${MARK}\n`, true],
  ["an admonition's content", `!!! note\n    text\n\n    ${MARK}\n`, false],
  ['a converted callout', `!!! note "Title"\n\n    line\n    ${MARK}\n`, false],
  ['code in an admonition', `!!! note\n    text\n\n        ${MARK}\n`, true],
  ['a list in an admonition', `!!! note\n    - item\n\n        ${MARK}\n`, false],
  ['a fence in an admonition', `!!! note\n\n    \`\`\`bash\n    # comment\n    ${MARK}\n    \`\`\`\n\nafter\n`, true],
  ['a fence in a list item', `1. step\n\n    \`\`\`html\n    ${MARK}\n    \`\`\`\n`, true],
  ["a collapsible block's content", `??? note\n\n    ${MARK}\n`, false],
  ["a content tab's content", `=== "Tab"\n\n    ${MARK}\n`, false],
  ["a definition's content", `Term\n:   definition\n\n    ${MARK}\n`, false],
  ["a footnote's content", `Text[^1]\n\n[^1]: note\n\n    ${MARK}\n`, false],
  ['a fence', `\`\`\`html\n${MARK}\n\`\`\`\n`, true],
  ['inline code', `Use \`${MARK}\` here\n`, true],
];

function isCodeAtMark(text: string): boolean {
  const position = text.indexOf('MARK');
  let offset = 0;
  for (const [part, code] of proseAndCode(text)) {
    if (offset <= position && position < offset + part.length) return code;
    offset += part.length;
  }
  throw new Error('the mark is in no part');
}

describe('segments', () => {
  it.each(CASES)('finds code as the engine did: %s', (_name, text, code) => {
    expect(isCodeAtMark(text)).toBe(code);
  });

  it('keeps every character', () => {
    const text = '- item\n\n    content\n\nPara\n\n    code\n\n!!! note\n\n    ```\n    x\n    ```\n';
    expect([...segments(text)].map((segment) => segment.text).join('')).toBe(text);
  });

  it('ends a fence with its container', () => {
    const text = '!!! note\n\n    ```bash\n    unclosed\n\nAfter the admonition\n';
    expect([...segments(text)].map((segment) => segment.fenced || segment.indented)).toEqual([false, true, false]);
  });
});

describe('maskCode', () => {
  it('keeps offsets and lines', () => {
    const text = '# Title\n\n```bash\n# comment\n```\n\n    # indented\n';
    const masked = maskCode(text);
    expect(masked.length).toBe(text.length);
    expect(masked.split('\n').length).toBe(text.split('\n').length);
    expect(masked).not.toContain('comment');
    expect(masked).not.toContain('indented');
    expect(masked.startsWith('# Title')).toBe(true);
  });
});

describe('rewriteLinks', () => {
  it('rewrites inline links, images and reference definitions', () => {
    const text =
      '[Guide](guide.md) ![Chart](chart.png) [Guide][guide] [^1]\n\n' +
      '[guide]: guide.md "The guide"\n' +
      '  [setup]: <setup notes.md>\n' +
      '[^1]: footnote.md is a footnote, not a reference\n';
    const seen: [string, string][] = [];
    const rewritten = rewriteLinks(text, (url, kind) => {
      seen.push([url, kind]);
      return `/new/${url}`;
    });
    expect(seen).toEqual([
      ['guide.md', 'reference'],
      ['setup notes.md', 'reference'],
      ['guide.md', 'link'],
      ['chart.png', 'image'],
    ]);
    expect(rewritten).toContain('[guide]: /new/guide.md "The guide"\n');
    expect(rewritten).toContain('  [setup]: </new/setup notes.md>\n');
    expect(rewritten).toContain('[^1]: footnote.md');
  });

  it('leaves code alone', () => {
    const text = '```md\n[guide]: guide.md\n[x](x.md)\n```\n\n    [guide]: guide.md\n\n`[x](x.md)`\n';
    expect(rewriteLinks(text, () => 'changed')).toBe(text);
  });

  it('rewrites links whose label is code', () => {
    const text = 'Run [`make check`](../Makefile), [`a[0]`](a.md) and [the `b` page](b.md).\n';
    expect(rewriteLinks(text, (url) => `/new/${url}`)).toBe(
      'Run [`make check`](/new/../Makefile), [`a[0]`](/new/a.md) and [the `b` page](/new/b.md).\n',
    );
  });

  it('rewrites a link after code that opens a bracket', () => {
    const text = '`[x` and [y](y.md), and [z](`z.md`)\n';
    expect(rewriteLinks(text, (url) => `/new/${url}`)).toBe('`[x` and [y](/new/y.md), and [z](`z.md`)\n');
  });
});

describe('headingAnchor', () => {
  it('makes the ids Astro gives headings', () => {
    expect(headingAnchor('Pages & views')).toBe('pages--views');
    expect(headingAnchor('Set up <code>x</code>')).toBe('set-up-x');
    expect(headingAnchor('Use <scr<b>ipt>')).toBe('use-ipt');
  });
});
