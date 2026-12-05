/**
 * Staging: a site's pages and files, put into this project in place of the last site's, for Astro to build.
 *
 *   pages (.md)       → src/content/docs/, each with front matter staging writes: its title, and a record of where it
 *                       came from (`umccr`), which holds the page's own front matter for UMCCR's components
 *   every other file  → src/content/files/, Astro's public folder, copied as it is
 *   docs-site.yml     → src/data/site.json: the site's title, slug, sidebar, the URL of every file, and provenance
 *
 * Only files git would commit are staged. Every page keeps the URL MkDocs gave it (src/markdown/page-id.ts), and the
 * home note and README.md files become their folder's index, as they did. Every problem found is reported at once.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { configRoot, docsDir, type SiteConfig } from '../config/site-config.ts';
import { decodeDocument, NOT_UTF8, unsafeHtml } from '../lib/active-content.ts';
import { DocsError } from '../lib/errors.ts';
import { isInside, repoRootFor, sourceFiles, symlinksLeaving } from '../lib/files.ts';
import { contentTypeFor, isDocument } from '../lib/media-types.ts';
import { encodePath, type Provenance, type StagedSite } from '../lib/site.ts';
import { pageId } from '../../src/markdown/page-id.ts';
import { adaptNote, findTasks, localDate, Note, removeComments, type Report, Vault } from '../obsidian/adapter.ts';
import { mapped } from '../obsidian/mapped.ts';
import { convertAdmonitions } from './admonitions.ts';
import { splitFrontMatter } from './front-matter.ts';
import { defaultNav, navTitles, resolveNav, toSidebar } from './sidebar.ts';
import { refusedSyntax } from './refused-syntax.ts';
import { pageTitle } from './titles.ts';

export const TOOLKIT_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FAVICON = join(TOOLKIT_ROOT, 'src/assets/logo.svg');

/** Where staging puts the site in a project laid out as this one is. */
export function stagedPaths(root: string = TOOLKIT_ROOT) {
  return {
    pages: join(root, 'src/content/docs'),
    files: join(root, 'src/content/files'),
    site: join(root, 'src/data/site.json'),
  };
}

/** Markdown extensions MkDocs read as pages; from v1.0.0 a page is a .md file. */
const OTHER_MARKDOWN = /\.(markdown|mdown|mkdn|mkd|mdwn)$/i;
/** Pages that would run code as Astro builds them. */
const COMPONENT_PAGES = /\.(mdx|mdoc)$/i;

/**
 * Paths of the published site that Astro, Pagefind and the toolkit write: a site's own file there would be replaced,
 * or would replace the platform's.
 */
const RESERVED = [/^_astro\//, /^pagefind\//, /^favicon\.svg$/, /^404\.html$/, /^sitemap-[^/]*\.xml$/];

export interface StageOptions {
  config: SiteConfig;
  /** The slug the site is built for, from the pipeline's registry: it must be the one in docs-site.yml. */
  slug?: string;
  env?: NodeJS.ProcessEnv;
  now?: Date;
  /** The project to stage into: this one, unless a test gives another. */
  into?: string;
}

export interface Staged {
  site: StagedSite;
  pages: number;
  files: number;
  /** What to warn about without failing, such as front matter left in a page because it is not valid YAML. */
  warnings: string[];
}

export interface Page {
  /** The page's file, relative to the docs folder. */
  source: string;
  /** Where staging writes it: its source, but the home page as `index.md` and each README.md as its folder's index. */
  output: string;
  /** Its id, which is its URL below the site (src/markdown/page-id.ts). */
  id: string;
  /** Its own front matter. */
  meta: Record<string, unknown>;
  /** Its Markdown after the front matter. */
  body: string;
  frontMatterLines: number;
  /**
   * For a vault's note, which the adapter changed: the line of the note's body each line of `body` came from, so
   * problems are reported at the note's own lines.
   */
  lines?: number[];
  /**
   * Its path in `export-kb`'s documents, which OrcaSonar's document ids are made of: its source, but the home page as
   * `index.md`, as v0.3 exported it.
   */
  exportPath: string;
}

/** A site worked out from its settings and files, ready to be written into the project or exported. */
export interface PreparedSite {
  site: StagedSite;
  pages: Page[];
  /** The titles staging gives the pages, by their output path. */
  titles: Map<string, string>;
  /** The other files to publish, relative to the docs folder. */
  files: string[];
  /** The docs folder, as an absolute path, and relative to the repository. */
  docs: string;
  docsPath: string;
  warnings: string[];
}

export function stage(options: StageOptions): Staged {
  const prepared = prepareSite(options);
  const { site, pages, titles, docs, docsPath, warnings } = prepared;
  const inRepository = (path: string) => (docsPath ? `${docsPath}/${path}` : path);
  const { config } = options;

  const staged = stagedPaths(options.into);
  rmSync(staged.pages, { recursive: true, force: true });
  rmSync(staged.files, { recursive: true, force: true });
  for (const page of pages) {
    const source = inRepository(page.source);
    const frontMatter = {
      title: titles.get(page.output)!,
      ...(typeof page.meta.description === 'string' ? { description: page.meta.description } : {}),
      umccr: {
        source,
        lineShift: page.frontMatterLines - STAGED_FRONT_MATTER_LINES,
        ...(page.lines ? { lines: linePairs(page.lines, page.frontMatterLines) } : {}),
        ...(config.repository ? { sourceUrl: `${config.repository}/blob/${config.branch}/${encodePath(source)}` } : {}),
        meta: page.meta,
      },
    };
    // MkDocs' `!!! note` callouts, as the directives the theme draws (admonitions.ts).
    write(join(staged.pages, page.output), `---\n${oneLineJson(frontMatter)}\n---\n${convertAdmonitions(page.body).text}`);
  }
  for (const file of prepared.files) {
    mkdirSync(dirname(join(staged.files, file)), { recursive: true });
    copyFileSync(join(docs, file), join(staged.files, file));
  }
  copyFileSync(FAVICON, join(mkdirp(staged.files), 'favicon.svg'));
  write(staged.site, `${JSON.stringify(site, null, 2)}\n`);

  return { site, pages: pages.length, files: prepared.files.length, warnings };
}

/**
 * The site in `config`'s docs folder, worked out: its pages, their URLs, titles and sidebar, and its other files.
 * Throws a DocsError with every problem found.
 */
export function prepareSite({ config, slug, env = process.env, now = new Date() }: StageOptions): PreparedSite {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (slug !== undefined && slug !== config.slug) {
    problems.push(`the site is built as '${slug}', but docs-site.yml's slug is '${config.slug}'`);
  }

  const repoRoot = repoRootFor(configRoot(config));
  if (!existsSync(docsDir(config)) || !statSync(docsDir(config)).isDirectory()) {
    throw new DocsError(`the docs folder ${relative(process.cwd(), docsDir(config)) || '.'} does not exist`);
  }
  // As git gives the repository: through any symlink in its path, such as macOS's /var to /private/var.
  const docs = realpathSync(docsDir(config));
  if (!isInside(repoRoot, docs)) throw new DocsError(`the docs folder ${docs} is outside the repository`);
  const docsPath = toPosix(relative(repoRoot, docs));
  const inRepository = (path: string) => (docsPath ? `${docsPath}/${path}` : path);

  let files = sourceFiles(repoRoot, docs);
  const leaving = new Set(symlinksLeaving(repoRoot, docs, files));
  for (const file of leaving) problems.push(`${inRepository(file)} is a symlink leading outside the repository`);
  files = files.filter((file) => !leaving.has(file));

  const pageSources = files.filter((file) => /\.md$/i.test(file));
  const others = files.filter((file) => !/\.md$/i.test(file));
  for (const file of others) {
    if (OTHER_MARKDOWN.test(file)) problems.push(`${inRepository(file)}: rename it to .md, the only page extension`);
    if (COMPONENT_PAGES.test(file)) problems.push(`${inRepository(file)}: pages are Markdown, .md, which runs no code`);
  }

  // Where each page is published: as it is, but for the home note and README.md files, which are their folder's index.
  const outputs = new Map(pageSources.map((source) => [source, source.replace(/\.md$/i, '.md')]));
  const home = config.home === undefined ? undefined : posix.normalize(config.home);
  if (home !== undefined) {
    if (!outputs.has(home)) problems.push(`docs-site.yml: home '${config.home}' is not a page in the docs folder`);
    else if (outputs.has('index.md') && home !== 'index.md') {
      problems.push(`the docs folder has both index.md and the home page ${home}; keep one`);
    } else {
      outputs.set(home, 'index.md');
    }
  }
  for (const source of pageSources) {
    if (posix.basename(source) !== 'README.md' || source === home) continue;
    const index = posix.join(posix.dirname(source), 'index.md');
    const homeIsIndex = index === 'index.md' && home !== undefined;
    if (outputs.has(index) || homeIsIndex) {
      const instead = homeIsIndex ? `the home page ${home}` : index;
      problems.push(`${inRepository(source)}: ${instead} is its folder's index page, which MkDocs published instead; keep one`);
    } else {
      outputs.set(source, index);
    }
  }

  const pages: Page[] = [];
  const texts = new Map<string, string>();
  const byId = new Map<string, string>();
  for (const [source, output] of outputs) {
    const id = pageId(output);
    const other = byId.get(id);
    if (other !== undefined) {
      const url = id === 'index' ? '' : `${id}/`;
      problems.push(`${inRepository(source)} and ${inRepository(other)} would both be published at /${config.slug}/${url}`);
      continue;
    }
    byId.set(id, source);
    const text = readFileSync(join(docs, source), 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const split = splitFrontMatter(text);
    if (split.invalid) warnings.push(`${inRepository(source)}: ${split.invalid}, so it is shown as part of the page`);
    texts.set(source, text);
    // Material's syntax that the toolkit no longer draws, at its line in the file (refused-syntax.ts); a vault's note
    // is checked without its comments, below.
    if (config.format !== 'obsidian') {
      for (const { line, message } of refusedSyntax(split.body)) {
        problems.push(`${inRepository(source)}:${line + split.lines}: ${message}`);
      }
    }
    const exportPath = source === home ? 'index.md' : source;
    pages.push({ source, output, id, meta: split.meta, body: split.body, frontMatterLines: split.lines, exportPath });
  }

  // Every published file, by its path in the docs folder, and its URL below the site.
  const routes: Record<string, string> = {};
  for (const page of pages) routes[page.source] = page.id === 'index' ? '' : `${page.id}/`;
  if (home !== undefined && home !== 'index.md' && routes['index.md'] === undefined) routes['index.md'] = '';
  const pageFiles = new Set(pages.map((page) => (page.id === 'index' ? 'index.html' : `${page.id}/index.html`)));
  for (const file of others) {
    if (OTHER_MARKDOWN.test(file) || COMPONENT_PAGES.test(file)) continue;
    const shown = inRepository(file);
    if (RESERVED.some((pattern) => pattern.test(file))) {
      problems.push(`${shown}: the platform publishes its own files at ${file.split('/')[0]}`);
      continue;
    }
    if (pageFiles.has(file)) problems.push(`${shown}: a page is published at this path`);
    if (isDocument(contentTypeFor(file))) {
      // Published as it is, and opened as a document: it may not hold markup that could run code either.
      const text = decodeDocument(readFileSync(join(docs, file)));
      if (text === undefined) problems.push(`${shown}: ${NOT_UTF8}`);
      else for (const description of unsafeHtml(text)) problems.push(`${shown}: ${description} is not allowed`);
    }
    routes[file] = file;
  }

  if (config.format === 'obsidian') adaptVault({ config, pages, texts, routes, now, inRepository, problems, warnings });

  const find = (path: string): string | undefined => {
    if ([...outputs.values()].includes(path)) return path;
    return outputs.get(path);
  };
  const nav = config.nav ? resolveNav(config.nav, find, problems) : defaultNav([...outputs.values()]);
  const titlesFromNav = navTitles(nav);

  if (problems.length > 0) {
    throw new DocsError(`${problems.length === 1 ? 'A problem' : `${problems.length} problems`} with the site:`, problems);
  }

  const titles = new Map<string, string>();
  for (const page of pages) {
    const title = pageTitle({
      ...(titlesFromNav.has(page.output) ? { navTitle: titlesFromNav.get(page.output)! } : {}),
      meta: page.meta,
      body: page.body,
      isHome: page.id === 'index',
      name: posix.basename(page.source, posix.extname(page.source)).replace(/^README$/, 'index'),
    });
    titles.set(page.output, title);
  }

  const site: StagedSite = {
    slug: config.slug,
    title: config.title,
    ...(config.description === undefined ? {} : { description: config.description }),
    sidebar: toSidebar(nav, (output) => ({ id: pageId(output), title: titles.get(output)! })),
    ...(config.repository === undefined ? {} : { repository: config.repository }),
    branch: config.branch,
    docsPath,
    routes,
    provenance: provenance(config, repoRoot, env, now),
  };
  return {
    site,
    pages,
    titles,
    files: others.filter((file) => routes[file] !== undefined),
    docs,
    docsPath,
    // A Bases table can show the same missing note on every page that has it: one warning is enough.
    warnings: [...new Set(warnings)],
  };
}

/**
 * A vault's notes as plain Markdown (scripts/obsidian/adapter.ts), in place: each page's body, and where its lines came
 * from. Refused syntax is looked for in each note without its comments, which are not published.
 */
function adaptVault({
  config,
  pages,
  texts,
  routes,
  now,
  inRepository,
  problems,
  warnings,
}: {
  config: SiteConfig;
  pages: Page[];
  texts: ReadonlyMap<string, string>;
  routes: Readonly<Record<string, string>>;
  now: Date;
  inRepository: (path: string) => string;
  problems: string[];
  warnings: string[];
}): void {
  const notes = pages.map((page) => new Note(page.source, page.meta, texts.get(page.source) ?? ''));
  const vault = new Vault(notes, {
    preferFolders: config.obsidian.preferFolders,
    url: (note) => `/${config.slug}/${encodePath(routes[note.source] ?? '')}`,
  });
  const context = {
    vault,
    tasks: findTasks(vault),
    settings: { properties: config.properties, sortOrders: config.obsidian.sortOrders },
    today: localDate(now),
  };
  pages.forEach((page, index) => {
    const shown = inRepository(page.source);
    const at = (line: number | undefined) => (line === undefined ? shown : `${shown}:${line + page.frontMatterLines}`);
    const report: Report = {
      problem: (line, message) => problems.push(`${at(line)}: ${message}`),
      warning: (line, message) => warnings.push(`${at(line)}: ${message}`),
    };
    const uncommented = removeComments(mapped(page.body));
    for (const { line, message } of refusedSyntax(uncommented.text)) report.problem(uncommented.lines[line - 1], message);
    const adapted = adaptNote(page.body, notes[index]!, context, report);
    page.body = adapted.text;
    if (adapted.lines.some((line, at) => line !== at + 1)) page.lines = adapted.lines;
  });
}

/** The lines staging's front matter takes before a page's body: `---`, the JSON, `---`. */
const STAGED_FRONT_MATTER_LINES = 3;

/**
 * Where the lines of a page the adapter changed came from, for src/markdown/source.ts: [line in the staged file, line
 * in the site's file] where each run of lines that follow one another starts.
 */
function linePairs(lines: readonly number[], frontMatterLines: number): [number, number][] {
  const pairs: [number, number][] = [];
  lines.forEach((line, index) => {
    const staged = STAGED_FRONT_MATTER_LINES + index + 1;
    const source = frontMatterLines + line;
    const run = pairs.at(-1);
    if (!run || source !== run[1] + (staged - run[0])) pairs.push([staged, source]);
  });
  return pairs;
}

/**
 * JSON on one line, which is YAML too: Astro reads it as the page's front matter, and no value can end it early or be
 * read as another type, as a date or `yes` could in YAML. U+2028 and U+2029 are line breaks to YAML, so they are
 * escaped.
 */
function oneLineJson(value: unknown): string {
  return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function provenance(config: SiteConfig, repoRoot: string, env: NodeJS.ProcessEnv, now: Date): Provenance {
  let commit = env.UMCCR_DOCS_COMMIT ?? '';
  if (!commit) {
    try {
      commit = execFileSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      commit = '';
    }
  }
  const month = now.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
  const time = now.toISOString().slice(11, 16);
  return {
    source: env.UMCCR_DOCS_SOURCE_REPO || (config.repository?.replace('https://github.com/', '') ?? ''),
    ...(config.repository ? { sourceUrl: config.repository } : {}),
    commit: commit.slice(0, 12),
    built: `${now.getUTCDate()} ${month} ${now.getUTCFullYear()} ${time} UTC`,
  };
}

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function mkdirp(path: string): string {
  mkdirSync(path, { recursive: true });
  return path;
}

const toPosix = (path: string) => path.split(sep).join('/');
