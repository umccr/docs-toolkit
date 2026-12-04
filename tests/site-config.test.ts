import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

import { fromMkdocs } from '../scripts/config/from-mkdocs.ts';
import { loadSiteConfig, parseSiteConfig } from '../scripts/config/site-config.ts';
import { DocsError } from '../scripts/lib/errors.ts';

const file = '/repo/docs-site.yml';

function problems(raw: Record<string, unknown>): readonly string[] {
  try {
    parseSiteConfig(raw, file);
  } catch (error) {
    if (error instanceof DocsError) return error.details;
    throw error;
  }
  return [];
}

function scratch(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'umccr-docs-config-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

describe('docs-site.yml', () => {
  it('reads a site with only what it must have, filling in the rest', () => {
    expect(parseSiteConfig({ slug: 'orcasonar', title: 'OrcaSonar' }, file)).toEqual({
      file,
      slug: 'orcasonar',
      title: 'OrcaSonar',
      branch: 'main',
      docs: 'docs',
      format: 'markdown',
      properties: [],
      obsidian: { preferFolders: [], sortOrders: {} },
    });
  });

  it('reads every key', () => {
    const config = parseSiteConfig(
      {
        slug: 'management-knowledgebase',
        title: 'Management knowledgebase',
        description: 'Projects and decisions.',
        repository: 'https://github.com/umccr/management-knowledgebase',
        branch: 'trunk',
        docs: 'PlatformServices',
        home: 'Home.md',
        format: 'obsidian',
        properties: ['status', 'priority'],
        obsidian: { prefer_folders: ['Projects'], sort_orders: { priority: ['Low', 'Medium', 'High'] } },
        nav: [
          'Home.md',
          { Guide: 'guide.md' },
          { Platform: '/platform/' },
          { GitHub: 'https://github.com/umccr' },
          { Section: ['a.md', { B: 'b.md' }] },
        ],
      },
      file,
    );
    expect(config.obsidian).toEqual({ preferFolders: ['Projects'], sortOrders: { priority: ['Low', 'Medium', 'High'] } });
    expect(config.nav).toEqual([
      { kind: 'page', path: 'Home.md' },
      { kind: 'page', title: 'Guide', path: 'guide.md' },
      { kind: 'link', title: 'Platform', url: '/platform/' },
      { kind: 'link', title: 'GitHub', url: 'https://github.com/umccr' },
      {
        kind: 'section',
        title: 'Section',
        items: [
          { kind: 'page', path: 'a.md' },
          { kind: 'page', title: 'B', path: 'b.md' },
        ],
      },
    ]);
  });

  it('reports every problem at once', () => {
    expect(
      problems({
        slug: 'Not A Slug',
        description: 3,
        repository: 'https://gitlab.com/umccr/x',
        branch: '../main',
        docs: '/etc',
        home: 'Home.html',
        format: 'asciidoc',
        properties: 'status',
        obsidian: { prefer_folders: [1], colours: {} },
        nav: [{ A: 'a.md', B: 'b.md' }, 'https://example.org', { Bad: 'javascript:alert(1)' }],
        theme: 'material',
      }),
    ).toEqual([
      "'theme' is not a key of docs-site.yml; its keys are slug, title, description, repository, branch, docs, home, nav, format, properties, obsidian",
      "slug 'Not A Slug' must be lowercase letters, digits and inner hyphens, at most 49 characters",
      'title is required',
      'description must be text',
      "repository must be a GitHub repository, https://github.com/<owner>/<repo> (found 'https://gitlab.com/umccr/x')",
      "branch '../main' is not a branch name",
      'docs must be a folder relative to docs-site.yml',
      "home must be a page in the docs folder, such as Home.md (found 'Home.html')",
      'format must be one of markdown, obsidian',
      'properties must be a list of text',
      "'obsidian.colours' is not a key of obsidian; its keys are prefer_folders, sort_orders",
      'obsidian.prefer_folders must be a list of text',
      "nav[0] must be a page, or one 'Title: page', 'Title: link' or 'Title: [items]'",
      "nav[1]: a link needs a title, as in '- Title: https://example.org'",
      "nav[2]: 'javascript:alert(1)' must be an https:// link or a page",
    ]);
  });

  it('refuses markup that could run code in any value, nav titles included', () => {
    expect(
      problems({ slug: 'a', title: 'A<script>x</script>', nav: [{ '<img src=x onerror=alert(1)>': 'a.md' }] }),
    ).toEqual([
      'title: a <script> element is not allowed',
      'nav[0].<img src=x onerror=alert(1)>: an HTML event handler attribute is not allowed',
    ]);
  });

  it('refuses YAML tags it would not know', () => {
    const dir = scratch({ 'docs-site.yml': 'slug: a\ntitle: !ENV TITLE\n' });
    expect(() => loadSiteConfig(join(dir, 'docs-site.yml'))).toThrow(/is not plain YAML/);
  });

  it('offers a mkdocs.yml written as docs-site.yml, when there is no docs-site.yml', () => {
    const dir = scratch({
      'mkdocs.yml': 'site_name: OrcaSonar\nsite_url: https://docs.umccr.org/orcasonar/\ndocs_dir: docs\n',
    });
    let error: unknown;
    try {
      loadSiteConfig(join(dir, 'docs-site.yml'));
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(DocsError);
    expect((error as DocsError).message).toContain('is a MkDocs configuration');
    expect((error as DocsError).message).toContain('slug: orcasonar\ntitle: OrcaSonar\ndocs: docs\n');
  });

  it('says a missing file is missing', () => {
    expect(() => loadSiteConfig(join(scratch({}), 'docs-site.yml'))).toThrow(/does not exist/);
  });
});

describe('converting mkdocs.yml', () => {
  it('converts a live site, with a note for each key it leaves out', () => {
    const { text, dropped } = fromMkdocs({
      site_name: 'UMCCR documentation',
      site_description: 'The catalogue.',
      site_url: 'https://docs.umccr.org/platform/',
      repo_url: 'https://github.com/umccr/docs-platform',
      repo_name: 'umccr/docs-platform',
      edit_uri: 'edit/main/docs/site/',
      docs_dir: 'docs/site',
      validation: { anchors: 'warn' },
      plugins: ['search'],
      extra: { platform: { home: 'catalogue.md', engine: 'mkdocs' } },
      nav: [{ Catalogue: 'index.md' }],
    });
    expect(parse(text)).toEqual({
      slug: 'platform',
      title: 'UMCCR documentation',
      description: 'The catalogue.',
      repository: 'https://github.com/umccr/docs-platform',
      docs: 'docs/site',
      home: 'catalogue.md',
      nav: [{ Catalogue: 'index.md' }],
    });
    expect(dropped).toEqual([
      'site_url: the site URL comes from slug',
      'repo_name: the repository name comes from repository',
      "edit_uri: each page's GitHub link comes from repository, branch and docs",
      'validation: links and anchors are always checked, and a broken one stops the build',
      'extra.platform.engine: every site builds with Astro',
    ]);
    // What it writes is a valid docs-site.yml.
    expect(() => parseSiteConfig(parse(text), file)).not.toThrow();
  });

  it('carries an Obsidian vault and its branch over', () => {
    const { text } = fromMkdocs({
      site_name: 'Vault',
      site_url: 'https://docs.umccr.org/vault/',
      edit_uri: 'edit/trunk/notes/',
      docs_dir: 'notes',
      extra: {
        platform: {
          source_format: 'obsidian',
          properties: ['status'],
          obsidian: { prefer_folders: ['Projects'], sort_orders: { priority: ['Low', 'High'] } },
        },
      },
    });
    expect(parse(text)).toEqual({
      slug: 'vault',
      title: 'Vault',
      branch: 'trunk',
      docs: 'notes',
      format: 'obsidian',
      properties: ['status'],
      obsidian: { prefer_folders: ['Projects'], sort_orders: { priority: ['Low', 'High'] } },
    });
  });

  it('says what to fill in when the site URL is not a docs.umccr.org one', () => {
    const { text, dropped } = fromMkdocs({ site_name: 'X', site_url: 'https://example.org/' });
    expect(parse(text).slug).toBe('<slug>');
    expect(dropped[0]).toMatch(/^slug: set it/);
  });
});
