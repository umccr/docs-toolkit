/**
 * A site's mkdocs.yml, written as the docs-site.yml that replaces it from v1.0.0. `umccr-docs check` prints it for a
 * site that has not moved yet, so the move is a copy and paste.
 */
import { stringify } from 'yaml';

import { slugFromSiteUrl } from '../lib/slug.ts';

/** Why each key the converted file leaves out is not needed, or what to do instead. */
const LEFT_OUT: Record<string, string> = {
  site_url: 'the site URL comes from slug',
  repo_name: 'the repository name comes from repository',
  edit_uri: "each page's GitHub link comes from repository, branch and docs",
  edit_uri_template: "each page's GitHub link comes from repository, branch and docs",
  validation: 'links and anchors are always checked, and a broken one stops the build',
  use_directory_urls: 'every page keeps its directory URL, /<slug>/<page>/',
  site_author: 'no page shows it',
  copyright: 'no page shows it',
  not_in_nav: 'a page left out of nav is still published, without a warning',
  exclude_docs: 'every Markdown file git would commit is published; move drafts out of the docs folder',
  draft_docs: 'every Markdown file git would commit is published; move drafts out of the docs folder',
  extra_css: 'sites cannot add stylesheets; ask for what you need in umccr/docs-toolkit',
  plugins: 'search is always on, and no other plugin is supported',
};

/** Whether `raw` reads as MkDocs's configuration rather than docs-site.yml. */
export function isMkdocsConfig(raw: Record<string, unknown>): boolean {
  return ['site_name', 'site_url', 'docs_dir', 'repo_url', 'edit_uri'].some((key) => key in raw);
}

/** `raw`, a mkdocs.yml, as docs-site.yml text, and a note for each key it leaves out. */
export function fromMkdocs(raw: Record<string, unknown>): { text: string; dropped: string[] } {
  const dropped: string[] = [];
  const extra = mapping(raw.extra);
  const platform = mapping(extra.platform);
  const converted: Record<string, unknown> = {};

  converted.slug = slugFromSiteUrl(raw.site_url) ?? '<slug>';
  if (converted.slug === '<slug>') dropped.push('slug: set it to the site\'s slug, as in https://docs.umccr.org/<slug>/');
  converted.title = raw.site_name ?? '<title>';
  if (raw.site_description !== undefined) converted.description = raw.site_description;
  if (typeof raw.repo_url === 'string') converted.repository = raw.repo_url.replace(/\.git$/, '').replace(/\/+$/, '');

  const editUri = typeof raw.edit_uri === 'string' ? /^(?:edit|blob)\/([^/]+)\//.exec(raw.edit_uri) : null;
  if (editUri && editUri[1] !== 'main') converted.branch = editUri[1];
  converted.docs = typeof raw.docs_dir === 'string' ? raw.docs_dir : 'docs';

  if (platform.home !== undefined) converted.home = platform.home;
  if (platform.source_format !== undefined && platform.source_format !== 'markdown') {
    converted.format = platform.source_format;
  }
  if (platform.properties !== undefined) converted.properties = platform.properties;
  if (platform.obsidian !== undefined) converted.obsidian = platform.obsidian;
  if (raw.nav !== undefined) converted.nav = raw.nav;

  const handled = new Set(['site_name', 'site_description', 'repo_url', 'docs_dir', 'nav', 'extra']);
  for (const key of Object.keys(raw)) {
    if (handled.has(key)) continue;
    if (key === 'plugins' && searchOnly(raw.plugins)) continue;
    dropped.push(`${key}: ${LEFT_OUT[key] ?? 'not a setting of docs.umccr.org sites; left out'}`);
  }
  for (const key of Object.keys(extra)) {
    if (key !== 'platform') dropped.push(`extra.${key}: not a setting of docs.umccr.org sites; left out`);
  }
  for (const key of Object.keys(platform)) {
    if (key === 'engine') dropped.push('extra.platform.engine: every site builds with Astro');
    else if (!['home', 'source_format', 'properties', 'obsidian'].includes(key)) {
      dropped.push(`extra.platform.${key}: not a setting of docs.umccr.org sites; left out`);
    }
  }

  return { text: stringify(converted, { lineWidth: 0 }), dropped };
}

function mapping(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** `plugins: [search]`, which says nothing that is not true of every site. */
function searchOnly(plugins: unknown): boolean {
  return Array.isArray(plugins) && plugins.every((plugin) => plugin === 'search');
}
