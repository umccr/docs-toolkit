// The port of tests/test_export_kb.py: documents for OrcaSonar, with the ids, paths and metadata v0.3 gave them.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseSiteConfig } from '../scripts/config/site-config.ts';
import { docId, documentTitle, exportKb, pagePath } from '../scripts/export/export-kb.ts';

function repository(files: Record<string, string>, settings: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'umccr-docs-kb-'));
  execFileSync('git', ['init', '-q', root]);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const config = parseSiteConfig(
    { slug: 'kb-test', title: 'KB test', repository: 'https://github.com/umccr/kb-test', ...settings },
    join(root, 'docs-site.yml'),
  );
  return { root, config };
}

const read = (path: string) => readFileSync(path, 'utf8');
const attribute = (metadata: string, name: string) =>
  (JSON.parse(metadata) as { metadataAttributes: Record<string, { value: { stringValue: string } }> }).metadataAttributes[
    name
  ]!.value.stringValue;

describe('paths, ids and titles', () => {
  it('follows the URLs pages have', () => {
    expect(pagePath('index.md')).toBe('');
    expect(pagePath('guide/setup.md')).toBe('guide/setup/');
    expect(pagePath('guide/README.md')).toBe('guide/');
    expect(pagePath('guide/index.md')).toBe('guide/');
  });

  it('makes ids from the slug and the path without .md', () => {
    expect(docId('orcasonar', 'design/api.md')).toBe('orcasonar:design/api');
    expect(docId('kb', 'guide/README.md')).toBe('kb:guide/README');
  });

  it('takes titles from front matter, then the first heading, then the name', () => {
    expect(documentTitle({ title: 'From front matter' }, '# Heading', 'a.md')).toBe('From front matter');
    expect(documentTitle({}, 'Intro\n\n# The heading #\n', 'a.md')).toBe('The heading');
    expect(documentTitle({}, 'No heading', 'guide/setup.md')).toBe('setup');
    expect(documentTitle({}, 'No heading', 'guide/README.md')).toBe('guide');
    expect(documentTitle({}, 'No heading', 'index.md')).toBe('Home');
  });
});

describe('exportKb', () => {
  it('exports every page with its metadata, and links as absolute docs URLs', () => {
    const { root, config } = repository({
      'README.md': 'The repository',
      'docs/index.md': '---\ntitle: Welcome\n---\n# Home\n\nSee [setup](guide/setup.md#install), [notes][n] and ![a chart](img/chart.png).\n\n[n]: <guide/My Notes.md>\n',
      'docs/guide/setup.md': '# Setup\n\nBack [home](../index.md), or the [repository](../../README.md).\n\n```md\n[code](x.md)\n```\n',
      'docs/guide/My Notes.md': '# Notes',
      'docs/guide/README.md': '# Guide',
      'docs/img/chart.png': 'png',
      'docs/empty.md': '---\ntitle: Empty\n---\n\n',
    });
    const out = join(root, 'kb');
    expect(exportKb(config, 'kb-test', out, { commit: 'abc', today: new Date('2026-12-04T10:00:00Z'), log: () => {} })).toBe(4);

    const home = read(join(out, 'index.md'));
    expect(home).not.toContain('title: Welcome');
    expect(home).toContain('[setup](https://docs.umccr.org/kb-test/guide/setup/#install)');
    expect(home).toContain('[n]: https://docs.umccr.org/kb-test/guide/My%20Notes/');
    expect(home).toContain('![a chart](https://docs.umccr.org/kb-test/img/chart.png)');
    const setup = read(join(out, 'guide/setup.md'));
    expect(setup).toContain('[home](https://docs.umccr.org/kb-test/)');
    expect(setup).toContain('[repository](https://github.com/umccr/kb-test/blob/main/README.md)');
    expect(setup).toContain('[code](x.md)');

    const metadata = read(join(out, 'index.md.metadata.json'));
    expect(attribute(metadata, 'doc_id')).toBe('kb-test:index');
    expect(attribute(metadata, 'title')).toBe('Welcome');
    expect(attribute(metadata, 'url')).toBe('https://docs.umccr.org/kb-test/');
    expect(attribute(metadata, 'commit')).toBe('abc');
    expect(attribute(metadata, 'updated')).toBe('2026-12-04');
    expect(attribute(read(join(out, 'guide/README.md.metadata.json')), 'doc_id')).toBe('kb-test:guide/README');
    expect(attribute(read(join(out, 'guide/README.md.metadata.json')), 'url')).toBe('https://docs.umccr.org/kb-test/guide/');
    expect(attribute(read(join(out, 'guide/My Notes.md.metadata.json')), 'url')).toBe(
      'https://docs.umccr.org/kb-test/guide/My%20Notes/',
    );
    expect(existsSync(join(out, 'empty.md'))).toBe(false);
    expect(existsSync(join(out, 'img/chart.png'))).toBe(false);
  });

  it('exports the home page as index, as v0.3 did', () => {
    const { root, config } = repository({ 'docs/Home.md': '# Home\n\nSee [[x]].', 'docs/Notes/a.md': '# A' }, { home: 'Home.md' });
    const out = join(root, 'kb');
    exportKb(config, 'kb-test', out, { log: () => {} });
    expect(existsSync(join(out, 'index.md'))).toBe(true);
    expect(existsSync(join(out, 'Home.md'))).toBe(false);
    expect(attribute(read(join(out, 'Notes/a.md.metadata.json')), 'doc_id')).toBe('kb-test:Notes/a');
  });

  it('exports a vault as the site has it, with the links the adapter writes in HTML made absolute too', () => {
    const { root, config } = repository(
      {
        'vault/Home.md': '# Home\n\nSee [[alpha]].\n',
        'vault/Projects/alpha.md': '---\ndomains: ["[[area]]"]\n---\n# Alpha\n',
        'vault/Projects/area.md': '# Area\n\n```html\n<a href="/kb-test/x/">a sample</a>\n```\n',
      },
      { docs: 'vault', home: 'Home.md', format: 'obsidian', properties: ['domains'] },
    );
    const out = join(root, 'kb');
    exportKb(config, 'kb-test', out, { log: () => {} });
    expect(read(join(out, 'index.md'))).toContain('See [alpha](https://docs.umccr.org/kb-test/Projects/alpha/).');
    expect(read(join(out, 'Projects/alpha.md'))).toContain(
      '<dd><a href="https://docs.umccr.org/kb-test/Projects/area/">area</a></dd>',
    );
    expect(read(join(out, 'Projects/area.md'))).toContain('<a href="/kb-test/x/">a sample</a>');
  });

  it('replaces a previous export', () => {
    const { root, config } = repository({ 'docs/index.md': '# Home' });
    const out = join(root, 'kb');
    mkdirSync(out);
    writeFileSync(join(out, 'stale.md'), 'old');
    exportKb(config, 'kb-test', out, { log: () => {} });
    expect(existsSync(join(out, 'stale.md'))).toBe(false);
  });
});
