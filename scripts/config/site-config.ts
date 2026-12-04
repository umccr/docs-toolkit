/**
 * A site's settings, `docs-site.yml` at the root of its repository: only what the site decides. The toolkit works out
 * the rest, such as the site's URL from its slug and the GitHub link of each page from `repository` and `docs`.
 *
 * Every value is checked when the file is read, and every problem is reported at once.
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

import { parseDocument } from 'yaml';

import { unsafeHtml } from '../lib/active-content.ts';
import { DocsError } from '../lib/errors.ts';
import { slugProblem } from '../lib/slug.ts';
import { fromMkdocs, isMkdocsConfig } from './from-mkdocs.ts';

export const CONFIG_FILE = 'docs-site.yml';

export const FORMATS = ['markdown', 'obsidian'] as const;
export type Format = (typeof FORMATS)[number];

/** A page in `nav`: its path in the docs folder, and the title the sidebar shows, when given. */
export interface NavPage {
  kind: 'page';
  title?: string;
  path: string;
}

/** A link in `nav`, to another site or to another page of docs.umccr.org (`/platform/`). */
export interface NavLink {
  kind: 'link';
  title: string;
  url: string;
}

export interface NavSection {
  kind: 'section';
  title: string;
  items: NavItem[];
}

export type NavItem = NavPage | NavLink | NavSection;

export interface ObsidianSettings {
  /** Folders to prefer, in order, when a wikilink's name matches notes in more than one folder. */
  preferFolders: string[];
  /** Explicit sort order for text properties in Bases views, lowest first, e.g. priority: [Low, Medium, High]. */
  sortOrders: Record<string, string[]>;
}

export interface SiteConfig {
  /** The file the settings were read from. */
  file: string;
  slug: string;
  title: string;
  description?: string;
  /** The site's repository on GitHub, https://github.com/<owner>/<repo>. */
  repository?: string;
  /** The branch the GitHub links point at. */
  branch: string;
  /** The folder of pages, relative to the file's folder. */
  docs: string;
  /** A page to publish as the site's front page, relative to `docs`, such as `Home.md`. */
  home?: string;
  /** The sidebar, in order. Without it, pages are listed by folder and file name, as MkDocs listed them. */
  nav?: NavItem[];
  format: Format;
  /** Front matter properties shown in a table at the top of each page (Obsidian vaults). */
  properties: string[];
  obsidian: ObsidianSettings;
}

/** The keys the file may have. */
const KEYS = [
  'slug',
  'title',
  'description',
  'repository',
  'branch',
  'docs',
  'home',
  'nav',
  'format',
  'properties',
  'obsidian',
] as const;

const REPOSITORY = /^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const BRANCH = /^(?!.*\.\.)(?!\/)[A-Za-z0-9._/-]+(?<!\/)$/;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** The folder of `file`: relative paths in it, `docs` and `home`, are relative to there. */
export function configRoot(config: SiteConfig): string {
  return dirname(config.file);
}

export function docsDir(config: SiteConfig): string {
  return resolve(configRoot(config), config.docs);
}

/**
 * The settings in `file`. Without a docs-site.yml but with a mkdocs.yml beside where it was looked for, the error
 * holds the mkdocs.yml written as docs-site.yml, to save in its place.
 */
export function loadSiteConfig(file: string): SiteConfig {
  const path = resolve(file);
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    const mkdocs = resolve(dirname(path), 'mkdocs.yml');
    if (basename(path) === CONFIG_FILE && existsSync(mkdocs)) return loadSiteConfig(mkdocs);
    throw new DocsError(`${file} does not exist`);
  }

  const document = parseDocument(text, { version: '1.2', uniqueKeys: true, prettyErrors: false });
  const errors = [...document.errors, ...document.warnings].map((error) => error.message);
  if (errors.length > 0) {
    throw new DocsError(`${basename(path)} is not plain YAML; custom tags such as !ENV are not supported:`, errors);
  }
  const raw: unknown = document.toJS();
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new DocsError(`${basename(path)} must be a mapping of keys to values`);
  }
  const values = raw as Record<string, unknown>;
  if (basename(path) === 'mkdocs.yml' || isMkdocsConfig(values)) {
    const { text: converted, dropped } = fromMkdocs(values);
    throw new DocsError(
      `${file} is a MkDocs configuration. From v1.0.0 a site's settings are in ${CONFIG_FILE}, with simpler keys. ` +
        `Save this as ${CONFIG_FILE} beside it, and delete ${basename(path)}; comments are not carried over:\n\n` +
        converted +
        (dropped.length > 0 ? `\nLeft out of it:` : ''),
      dropped,
    );
  }
  return parseSiteConfig(values, path);
}

/** Checks `raw`, the YAML of `file`, and returns it as settings. Throws a DocsError with every problem. */
export function parseSiteConfig(raw: Record<string, unknown>, file: string): SiteConfig {
  const problems: string[] = [];
  const name = basename(file);

  for (const key of Object.keys(raw)) {
    if (!(KEYS as readonly string[]).includes(key)) {
      problems.push(`'${key}' is not a key of ${name}; its keys are ${KEYS.join(', ')}`);
    }
  }

  const text = (key: string, required: boolean): string | undefined => {
    const value = raw[key];
    if (value === undefined || value === null) {
      if (required) problems.push(`${key} is required`);
      return undefined;
    }
    if (typeof value !== 'string' || value.trim() === '') {
      problems.push(`${key} must be text`);
      return undefined;
    }
    return value;
  };

  const slug = text('slug', true);
  if (slug !== undefined) {
    const problem = slugProblem(slug);
    if (problem) problems.push(problem);
  }
  const title = text('title', true);
  const description = text('description', false);

  const repository = text('repository', false);
  if (repository !== undefined && !REPOSITORY.test(repository)) {
    problems.push(`repository must be a GitHub repository, https://github.com/<owner>/<repo> (found '${repository}')`);
  }
  const branch = text('branch', false) ?? 'main';
  if (!BRANCH.test(branch)) problems.push(`branch '${branch}' is not a branch name`);

  const docs = text('docs', false) ?? 'docs';
  if (docs.startsWith('/') || SCHEME.test(docs)) problems.push(`docs must be a folder relative to ${name}`);

  const home = text('home', false);
  if (home !== undefined && (home.startsWith('/') || !home.toLowerCase().endsWith('.md'))) {
    problems.push(`home must be a page in the docs folder, such as Home.md (found '${home}')`);
  }

  const format = raw.format ?? 'markdown';
  if (!(FORMATS as readonly unknown[]).includes(format)) {
    problems.push(`format must be one of ${FORMATS.join(', ')}`);
  }

  const properties = stringList(raw.properties, 'properties', problems);
  const obsidian = obsidianSettings(raw.obsidian, problems);
  const nav = raw.nav === undefined || raw.nav === null ? undefined : navItems(raw.nav, 'nav', problems);

  // Titles and descriptions end up in the page's markup.
  for (const [where, value] of strings(raw)) {
    for (const description of unsafeHtml(value)) problems.push(`${where}: ${description} is not allowed`);
  }

  if (problems.length > 0 || slug === undefined || title === undefined) {
    throw new DocsError(`${name} has ${problems.length === 1 ? 'a problem' : `${problems.length} problems`}:`, problems);
  }
  return {
    file,
    slug,
    title,
    ...(description === undefined ? {} : { description }),
    ...(repository === undefined ? {} : { repository }),
    branch,
    docs,
    ...(home === undefined ? {} : { home }),
    ...(nav === undefined ? {} : { nav }),
    format: format as Format,
    properties,
    obsidian,
  };
}

function stringList(value: unknown, where: string, problems: string[]): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    problems.push(`${where} must be a list of text`);
    return [];
  }
  return value;
}

function obsidianSettings(value: unknown, problems: string[]): ObsidianSettings {
  const settings: ObsidianSettings = { preferFolders: [], sortOrders: {} };
  if (value === undefined || value === null) return settings;
  if (typeof value !== 'object' || Array.isArray(value)) {
    problems.push('obsidian must be a mapping, with prefer_folders and sort_orders');
    return settings;
  }
  const { prefer_folders: preferFolders, sort_orders: sortOrders, ...rest } = value as Record<string, unknown>;
  for (const key of Object.keys(rest)) {
    problems.push(`'obsidian.${key}' is not a key of obsidian; its keys are prefer_folders, sort_orders`);
  }
  settings.preferFolders = stringList(preferFolders, 'obsidian.prefer_folders', problems);
  if (sortOrders !== undefined && sortOrders !== null) {
    if (typeof sortOrders !== 'object' || Array.isArray(sortOrders)) {
      problems.push('obsidian.sort_orders must map a property to a list of its values, lowest first');
    } else {
      for (const [property, values] of Object.entries(sortOrders)) {
        settings.sortOrders[property] = stringList(values, `obsidian.sort_orders.${property}`, problems);
      }
    }
  }
  return settings;
}

/**
 * `nav` as MkDocs wrote it: each item a page's path, or a one-key mapping of a title to a page's path, a link or a
 * list of items, which is a section.
 */
function navItems(value: unknown, where: string, problems: string[]): NavItem[] {
  if (!Array.isArray(value)) {
    problems.push(`${where} must be a list`);
    return [];
  }
  const items: NavItem[] = [];
  value.forEach((item: unknown, index) => {
    const at = `${where}[${index}]`;
    if (typeof item === 'string') {
      if (isLink(item)) problems.push(`${at}: a link needs a title, as in '- Title: ${item}'`);
      else items.push({ kind: 'page', path: item });
      return;
    }
    if (item === null || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).length !== 1) {
      problems.push(`${at} must be a page, or one 'Title: page', 'Title: link' or 'Title: [items]'`);
      return;
    }
    const [[title, target]] = Object.entries(item);
    if (typeof target === 'string') {
      if (isLink(target)) items.push({ kind: 'link', title, url: target });
      else if (SCHEME.test(target)) problems.push(`${at}: '${target}' must be an https:// link or a page`);
      else items.push({ kind: 'page', title, path: target });
    } else if (Array.isArray(target)) {
      items.push({ kind: 'section', title, items: navItems(target, `${at}.${title}`, problems) });
    } else {
      problems.push(`${at}.${title} must be a page, a link or a list of items`);
    }
  });
  return items;
}

/** A link rather than a page: to another site, or to a path of docs.umccr.org such as /platform/. */
function isLink(target: string): boolean {
  return /^https?:\/\//i.test(target) || target.startsWith('/');
}

/** Every string in a YAML value, mapping keys included (nav titles are keys), with where it is. */
export function* strings(value: unknown, where = ''): Generator<[string, string]> {
  if (typeof value === 'string') {
    yield [where, value];
  } else if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) yield* strings(item, `${where}[${index}]`);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      const inside = where ? `${where}.${key}` : key;
      yield [inside, key];
      yield* strings(item, inside);
    }
  }
}
