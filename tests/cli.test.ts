// The command end to end: staging, then Astro's build with the Markdown steps. Slow, so only what needs all of it.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Parser } from 'htmlparser2';
import { describe, expect, it } from 'vitest';

const cli = join(import.meta.dirname, '../scripts/cli.ts');

/** Every <script> start tag's attributes, with names in any case, as a browser reads them. */
function scripts(html: string): Record<string, string>[] {
  const found: Record<string, string>[] = [];
  const parser = new Parser({
    onopentag(name, attributes) {
      if (name === 'script') found.push(attributes);
    },
  });
  parser.end(html);
  return found;
}

function site(page: string, others: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'umccr-docs-cli-'));
  execFileSync('git', ['init', '-q', root]);
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'docs-site.yml'), 'slug: cli-test\ntitle: CLI test\n');
  writeFileSync(join(root, 'docs/index.md'), page);
  for (const [name, text] of Object.entries(others)) writeFileSync(join(root, 'docs', name), text);
  return root;
}

function run(...args: string[]) {
  const result = spawnSync('node', [cli, ...args], { encoding: 'utf8', env: { ...process.env, INIT_CWD: '' } });
  return { status: result.status, stderr: result.stderr };
}

describe('umccr-docs', { timeout: 60_000 }, () => {
  it('reports every problem in a page, at its line, every time it is checked', () => {
    const root = site(
      [
        '---\ntitle: Home\n---\n# Home\n\nA [link](missing.md).\n\n<script>alert(1)</script>\n',
        // Links to headings: this page's, and another's, after it in the build.
        '\n[Up](#home), [there](other.md#first-steps), [nowhere](#no-such), [elsewhere](other.md#setup)\n',
        // And to ids in the author's own HTML, inline or a block, as MkDocs counted them.
        '[lead](#lead-in), [box](#boxed), [old](other.md#old-name)\n',
        '\n<a id="lead-in"></a>**Lead in.** Text.\n\n<div id="boxed">Boxed</div>\n',
      ].join(''),
      { 'other.md': '# Other\n\n## First steps\n\nText with <a name="old-name"></a>an old anchor.\n' },
    );
    const expected = [
      'error: 4 problems in CLI test:',
      "  - docs/index.md:6: 'missing.md' is not a file in the docs folder",
      '  - docs/index.md:8: a <script> element is not allowed',
      "  - docs/index.md:10: link '#no-such' goes to #no-such, which this page has no heading or anchor for",
      "  - docs/index.md:10: link 'other.md#setup' goes to #setup, which other.md has no heading or anchor for",
    ].join('\n');
    // Astro would reuse an unchanged page as it rendered it before, without the steps that find these.
    for (const attempt of [1, 2]) {
      const { status, stderr } = run('check', '--config', join(root, 'docs-site.yml'));
      expect({ attempt, status, stderr: stderr.trim() }).toEqual({ attempt, status: 1, stderr: expected });
    }
  });

  it('builds a site into --site-dir', () => {
    const root = site('# Home\n\nHello.\n');
    const out = join(root, 'out');
    const { status } = run('build', '--config', join(root, 'docs-site.yml'), '--site-dir', out);
    expect(status).toBe(0);
    const home = readFileSync(join(out, 'index.html'), 'utf8');
    expect(home).toContain('Hello.');
    // Every script is a file the page loads: docs-platform's Content Security Policy runs no inline script.
    const tags = scripts(home);
    expect(tags.length).toBeGreaterThan(0);
    expect(tags.filter((attributes) => !('src' in attributes))).toEqual([]);
  });
});
