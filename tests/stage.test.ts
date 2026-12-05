import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseSiteConfig } from '../scripts/config/site-config.ts';
import { DocsError } from '../scripts/lib/errors.ts';
import { stage, stagedPaths } from '../scripts/stage/stage.ts';

/** A site repository in a scratch folder, with git, and the files given under it. */
function repository(files: Record<string, string>, settings: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'umccr-docs-site-'));
  execFileSync('git', ['init', '-q', root]);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const config = parseSiteConfig(
    { slug: 'example', title: 'Example', repository: 'https://github.com/umccr/example', ...settings },
    join(root, 'docs-site.yml'),
  );
  const into = mkdtempSync(join(tmpdir(), 'umccr-docs-project-'));
  return { root, config, into, paths: stagedPaths(into) };
}

const now = new Date('2026-12-02T03:04:00Z');
const env = { UMCCR_DOCS_COMMIT: 'aaaaaaaaaaaabbbbbbbb' };

function problemsOf(work: () => unknown): readonly string[] {
  try {
    work();
  } catch (error) {
    if (error instanceof DocsError) return error.details;
    throw error;
  }
  return [];
}

function frontMatter(path: string): Record<string, unknown> {
  const [, json = '{}'] = /^---\n(.*)\n---\n/.exec(readFileSync(path, 'utf8')) ?? [];
  return JSON.parse(json) as Record<string, unknown>;
}

describe('staging a site', () => {
  it('stages the pages and files git would commit, keeping their URLs', () => {
    const { root, config, into, paths } = repository({
      '.gitignore': 'docs/scratch.md\n',
      'docs/index.md': '# Welcome\n\nText.\n',
      'docs/guide/README.md': '---\ntitle: The guide\nupdated: 2026-11-05\ndescription: How to.\n---\n\n# Guide\n',
      'docs/Projects/My Project.md': '# My Project\n',
      'docs/img/a.png': 'png',
      'docs/scratch.md': '# Not published\n',
      'docs/.obsidian/app.json': '{}',
    });
    const staged = stage({ config, into, env, now });
    expect(staged).toMatchObject({ pages: 3, files: 1, warnings: [] });

    expect(existsSync(join(paths.pages, 'scratch.md'))).toBe(false);
    expect(existsSync(join(paths.files, '.obsidian/app.json'))).toBe(false);
    expect(readFileSync(join(paths.files, 'img/a.png'), 'utf8')).toBe('png');
    expect(existsSync(join(paths.files, 'favicon.svg'))).toBe(true);

    // README.md is its folder's index, with its own front matter kept for the components, and its title from it.
    const guide = join(paths.pages, 'guide/index.md');
    expect(frontMatter(guide)).toEqual({
      title: 'The guide',
      description: 'How to.',
      umccr: {
        source: 'docs/guide/README.md',
        lineShift: 2,
        sourceUrl: 'https://github.com/umccr/example/blob/main/docs/guide/README.md',
        meta: { title: 'The guide', updated: '2026-11-05T00:00:00.000Z', description: 'How to.' },
      },
    });
    expect(readFileSync(guide, 'utf8').split('\n').slice(3).join('\n')).toBe('\n# Guide\n');
    expect(frontMatter(join(paths.pages, 'Projects/My Project.md'))).toMatchObject({ title: 'My Project' });

    expect(staged.site).toEqual({
      slug: 'example',
      title: 'Example',
      // By code unit, as MkDocs sorted: Projects/ before guide/.
      sidebar: [
        { label: 'Welcome', slug: 'index' },
        { label: 'Projects', collapsed: false, items: [{ label: 'My Project', slug: 'Projects/My Project' }] },
        { label: 'Guide', collapsed: false, items: [{ label: 'The guide', slug: 'guide' }] },
      ],
      repository: 'https://github.com/umccr/example',
      branch: 'main',
      docsPath: 'docs',
      routes: {
        'index.md': '',
        'guide/README.md': 'guide/',
        'Projects/My Project.md': 'Projects/My Project/',
        'img/a.png': 'img/a.png',
      },
      provenance: {
        source: 'umccr/example',
        sourceUrl: 'https://github.com/umccr/example',
        commit: 'aaaaaaaaaaaa',
        built: '2 Dec 2026 03:04 UTC',
      },
    });
    expect(JSON.parse(readFileSync(paths.site, 'utf8'))).toEqual(staged.site);
    expect(root).toBeTruthy();
  });

  it('publishes the home note as the front page, where links to either name go', () => {
    const { config, into, paths } = repository(
      { 'docs/Home.md': 'Dashboard.\n', 'docs/other.md': '# Other\n' },
      { home: 'Home.md', nav: [{ Dashboard: 'Home.md' }, 'other.md'] },
    );
    const { site } = stage({ config, into, env, now });
    expect(existsSync(join(paths.pages, 'index.md'))).toBe(true);
    expect(frontMatter(join(paths.pages, 'index.md'))).toMatchObject({
      title: 'Dashboard',
      umccr: { source: 'docs/Home.md' },
    });
    expect(site.routes).toMatchObject({ 'Home.md': '', 'index.md': '' });
    expect(site.sidebar).toEqual([
      { label: 'Dashboard', slug: 'index' },
      { label: 'Other', slug: 'other' },
    ]);
  });

  it('replaces the last site staged', () => {
    const first = repository({ 'docs/old.md': '# Old\n', 'docs/old.png': 'x' });
    stage({ config: first.config, into: first.into, env, now });
    const second = repository({ 'docs/index.md': '# New\n' });
    stage({ config: second.config, into: first.into, env, now });
    expect(existsSync(join(first.paths.pages, 'old.md'))).toBe(false);
    expect(existsSync(join(first.paths.files, 'old.png'))).toBe(false);
  });

  it('warns about front matter that is not valid YAML, which stays in the page as MkDocs left it', () => {
    const { config, into } = repository({ 'docs/index.md': '---\ntitle: [oops\n---\n# Page\n' });
    expect(stage({ config, into, env, now }).warnings).toEqual([
      expect.stringMatching(/^docs\/index\.md: its front matter is not valid YAML: .*, so it is shown as part of the page$/),
    ]);
  });

  it('reports every problem at once, and stages nothing', () => {
    const { root, config, into, paths } = repository(
      {
        'docs/index.md': '# Home\n',
        'docs/Home.md': '# Also home\n',
        'docs/guide.md': '# Guide\n',
        'docs/guide/index.md': '# Guide too\n',
        'docs/README.md': '# Read me\n',
        'docs/notes.markdown': '# Notes\n',
        'docs/widget.mdx': '# Widget\n',
        'docs/_astro/x.js': 'alert(1)',
        'docs/favicon.svg': '<svg/>',
        'docs/page/index.html': '<p>hi</p>',
        'docs/page.md': '# Page\n',
        'docs/diagram.svg': '<svg><script>alert(1)</script></svg>',
        'docs/latin1.html': '',
      },
      { slug: 'example', home: 'Home.md', nav: ['missing.md'] },
    );
    writeFileSync(join(root, 'docs/latin1.html'), Buffer.from([0x3c, 0x70, 0x3e, 0xe9, 0x3c, 0x2f, 0x70, 0x3e]));
    symlinkSync('/etc/hosts', join(root, 'docs/hosts.txt'));
    expect(problemsOf(() => stage({ config, slug: 'other', into, env, now }))).toEqual([
      "the site is built as 'other', but docs-site.yml's slug is 'example'",
      'docs/hosts.txt is a symlink leading outside the repository',
      'docs/notes.markdown: rename it to .md, the only page extension',
      'docs/widget.mdx: pages are Markdown, .md, which runs no code',
      'the docs folder has both index.md and the home page Home.md; keep one',
      "docs/README.md: the home page Home.md is its folder's index page, which MkDocs published instead; keep one",
      'docs/guide/index.md and docs/guide.md would both be published at /example/guide/',
      'docs/_astro/x.js: the platform publishes its own files at _astro',
      'docs/diagram.svg: a <script> element is not allowed',
      'docs/favicon.svg: the platform publishes its own files at favicon.svg',
      expect.stringMatching(/^docs\/latin1\.html: .*UTF-8/),
      'docs/page/index.html: a page is published at this path',
      "docs-site.yml: nav lists 'missing.md', which is not a page in the docs folder",
    ]);
    expect(existsSync(paths.site)).toBe(false);
  });

  it('refuses a docs folder outside the repository', () => {
    const { config, into } = repository({ 'docs/index.md': '# Home\n' }, { docs: '..' });
    expect(() => stage({ config, into, env, now })).toThrow(/outside the repository/);
  });
});
