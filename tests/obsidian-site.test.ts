// The port of tests/test_preprocess.py: a vault staged as a site, with problems and warnings at the vault's own lines,
// and the line map that keeps them there once Astro renders the pages.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { VFile } from 'vfile';
import { describe, expect, it } from 'vitest';

import { loadSiteConfig, parseSiteConfig } from '../scripts/config/site-config.ts';
import { DocsError } from '../scripts/lib/errors.ts';
import { applyEdits, lineAt, mapped } from '../scripts/obsidian/mapped.ts';
import { prepareSite, stage, stagedPaths } from '../scripts/stage/stage.ts';
import { pageSource } from '../src/markdown/source.ts';

const EXAMPLE = new URL('../examples/obsidian-vault/docs-site.yml', import.meta.url).pathname;
const now = new Date('2026-10-28T03:00:00Z');

function vault(files: Record<string, string>, settings: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'umccr-docs-vault-'));
  execFileSync('git', ['init', '-q', root]);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const config = parseSiteConfig(
    {
      slug: 'test-vault',
      title: 'Test vault',
      repository: 'https://github.com/umccr/test-vault',
      docs: 'vault',
      format: 'obsidian',
      obsidian: { prefer_folders: ['Projects'] },
      ...settings,
    },
    join(root, 'docs-site.yml'),
  );
  return { root, config };
}

function problemsOf(work: () => unknown): readonly string[] {
  try {
    work();
  } catch (error) {
    if (error instanceof DocsError) return error.details;
    throw error;
  }
  return [];
}

describe('the example vault', () => {
  const prepared = prepareSite({ config: loadSiteConfig(EXAMPLE), now });
  const body = (source: string) => prepared.pages.find((page) => page.source === source)!.body;

  it('stages with no problems or warnings', () => {
    expect(prepared.warnings).toEqual([]);
    // The home note is the front page; the folder Obsidian keeps its settings in is never published.
    expect(prepared.pages.find((page) => page.source === 'Home.md')).toMatchObject({ output: 'index.md', id: 'index' });
    expect(prepared.files.some((file) => file.startsWith('.obsidian'))).toBe(false);
  });

  it('renders Bases and Tasks, callouts, comments and properties', () => {
    const home = body('Home.md');
    expect(home).not.toContain('```base');
    expect(home).toContain('| [alpha](Projects/alpha.md) | [platform-area](Projects/_domains/platform-area.md) | Ada | High |');
    expect(home.indexOf('[alpha]')).toBeLessThan(home.indexOf('[gamma]'));
    expect(home).not.toContain('An Obsidian comment');
    expect(home).toContain('!!! tip "How this page works"');
    expect(home).not.toContain('```tasks');
    expect(home).toContain('<div class="umccr-tasks-group" role="heading" aria-level="4">Inbox/</div>');
    expect(home).toContain('- [ ] Grace: **ship it** once [beta](Projects/beta.md) is ready ');
    expect(home).toContain('4 tasks.');
    expect(body('Status/ada.md')).toContain(
      '(<span class="umccr-task-link">[alpha > Actions & Follow-up](../Projects/alpha.md#actions--follow-up)</span>)',
    );
    const area = body('Projects/_domains/platform-area.md');
    expect(['alpha', 'beta', 'gamma'].every((name) => area.includes(`[${name}](../${name}.md)`))).toBe(true);
    const inbox = body('Inbox/alpha.md');
    expect(inbox).toContain('[alpha](../Projects/alpha.md)');
    expect(inbox).toContain('[Inbox/alpha](alpha.md)');
    const alpha = body('Projects/alpha.md');
    expect(alpha).toContain('<dt>Lead</dt><dd>Ada</dd>');
    expect(alpha).toContain(
      '<dd><a href="/example-vault/Projects/_domains/platform-area/">platform-area</a></dd>',
    );
    expect(alpha).toContain('`[[not-a-link]]`');
  });
});

describe('a vault’s problems and warnings', () => {
  it('publishes a link to a missing note as text, and warns once for each place', () => {
    const { config } = vault({
      'vault/index.md': '# Home\n\nSee [[missing]].\n',
      'vault/Projects/alpha.md': '---\ndomains:\n  - "[[missing]]"\n---\n# Alpha\n',
      'vault/Projects/beta.md': '---\ndomains:\n  - "[[missing]]"\n---\n# Beta\n',
      'vault/Projects/index.md':
        '# Projects\n\n```base\nfilters: file.inFolder("Projects")\nviews:\n  - type: table\n    order: [file.name, domains]\n```\n',
    }, { properties: ['domains'] });
    const prepared = prepareSite({ config, now });
    expect([...prepared.warnings].sort()).toEqual([
      'vault/Projects/alpha.md: frontmatter [[missing]] does not match any note',
      'vault/Projects/beta.md: frontmatter [[missing]] does not match any note',
      'vault/Projects/index.md: frontmatter [[missing]] does not match any note',
      'vault/index.md:3: [[missing]] does not match any note',
    ]);
    const page = (source: string) => prepared.pages.find((each) => each.source === source)!.body;
    expect(page('index.md')).toContain('See [[missing]].\n');
    expect(page('Projects/index.md')).toContain('| [alpha](alpha.md) | \\[\\[missing\\]\\] |');
    expect(page('Projects/alpha.md')).toContain('<dd>[[missing]]</dd>');
  });

  it('reports problems at the lines of the vault’s files, front matter and comments counted', () => {
    const { config } = vault({
      'vault/index.md': '---\ntitle: Home\n---\n# Home\n\n%% a comment\nover two lines %%\n\n[[duplicate]] and ![[diagram.png]]\n',
      'vault/Inbox/duplicate.md': '# One\n',
      'vault/Decisions/duplicate.md': '# Two\n',
      'vault/bases.md': '# Bases\n\n```base\nfilters:\n  and:\n    - file.hasTag("x")\n```\n',
      'vault/tasks.md': '# Tasks\n\n```tasks\nnot done\nshow tree\n```\n',
    });
    expect(problemsOf(() => prepareSite({ config, now }))).toEqual([
      'vault/bases.md:3: Bases block: filter expression \'file.hasTag("x")\' is not supported',
      'vault/index.md:9: [[duplicate]] is ambiguous: it matches Decisions/duplicate.md, Inbox/duplicate.md',
      'vault/index.md:9: embeds (![[diagram.png]]) are not supported',
      "vault/tasks.md:3: Tasks block: 'show tree' is not supported",
    ]);
  });

  it('refuses Material’s syntax in a note, but not in its comments', () => {
    const { config } = vault({
      'vault/index.md': '# Home\n\n%% ==draft== notes\n++ctrl+k++ %%\n\nPress ++ctrl+k++.\n',
    });
    expect(problemsOf(() => prepareSite({ config, now }))).toEqual([
      'vault/index.md:6: keys written ++ctrl+k++ are not supported: write <kbd>Ctrl</kbd>+<kbd>K</kbd>',
    ]);
  });

  it('leaves wikilinks alone in a Markdown site', () => {
    const { config } = vault({ 'vault/index.md': '# Home\n\n[[not converted]]\n' }, { format: 'markdown' });
    expect(prepareSite({ config, now }).pages[0]!.body).toBe('# Home\n\n[[not converted]]\n');
  });
});

describe('the line map', () => {
  it('maps edits back to the lines they came from', () => {
    const text = mapped('one\ntwo\nthree\nfour\n');
    // A line becomes three, two lines become none, and a word is replaced.
    const edited = applyEdits(text, [
      { start: 0, end: 3, text: 'ONE\nmore\nmore' },
      { start: 4, end: 14, text: '' },
      { start: 14, end: 18, text: 'FOUR' },
    ]);
    expect(edited.text).toBe('ONE\nmore\nmore\nFOUR\n');
    expect(edited.lines).toEqual([1, 1, 1, 4, 5]);
    expect(lineAt(edited, edited.text.indexOf('FOUR'))).toBe(4);
    expect(() => applyEdits(text, [{ start: 0, end: 5, text: '' }, { start: 2, end: 3, text: '' }])).toThrow('overlap');
  });

  it('takes a problem Astro finds in a converted note to its line in the vault', () => {
    const { config } = vault({
      'vault/index.md':
        '---\ntitle: Home\nstatus: active\n---\n# Home\n\n```base\nviews:\n  - type: table\n```\n\nSee [the guide](missing.md).\n',
    }, { properties: ['status'] });
    const into = mkdtempSync(join(tmpdir(), 'umccr-docs-project-'));
    stage({ config, into, now });
    const staged = readFileSync(join(stagedPaths(into).pages, 'index.md'), 'utf8');
    const [, json = '{}', body = ''] = /^---\n(.*)\n---\n([\s\S]*)$/.exec(staged) ?? [];
    const frontmatter = JSON.parse(json) as Record<string, unknown>;
    expect((frontmatter.umccr as { lines?: unknown }).lines).toBeDefined();

    const page = pageSource(
      new VFile({ path: join(stagedPaths(into).pages, 'index.md'), value: body, data: { astro: { frontmatter } } }),
    );
    const at = (text: string) => body.split('\n').findIndex((line) => line.includes(text)) + 1;
    expect(page.line(at('# Home'))).toBe(5);
    expect(page.line(at('See [the guide]'))).toBe(12);
    // The properties card and the table, which the adapter wrote, are at the lines of what they came from.
    expect(page.line(at('umccr-properties'))).toBe(5);
    expect(page.line(at('umccr-base-note'))).toBeGreaterThanOrEqual(7);
    expect(page.line(at('umccr-base-note'))).toBeLessThanOrEqual(10);
  });
});
