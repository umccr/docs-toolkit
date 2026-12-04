/**
 * `umccr-docs verify-site`: the checks on a built site before it is published, the last ones before a reader's
 * browser. The port of verify.py, with the same rules and messages ([Checks and errors](../../docs/checks.md)).
 *
 * Every file is checked as what it is served as: no hidden files, credentials or source maps, nothing over the size
 * limits, no text that looks like a secret, and no document holding markup that could run code. A page's scripts are
 * the theme's alone: each loads a file Astro built into the site's `_astro/` folder, which staging keeps a site's own
 * files out of (scripts/stage/stage.ts), and none is inline, so docs-platform's Content Security Policy runs them all
 * and nothing else.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, posix } from 'node:path';

import { decodeDocument, NOT_UTF8, type ScriptAllowed, unsafeHtml } from '../lib/active-content.ts';
import { contentTypeFor, isDocument } from '../lib/media-types.ts';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_SITE_BYTES = 500 * 1024 * 1024;

// Never published: source maps expose source, the rest are credentials or state.
const FORBIDDEN_SUFFIXES = new Set(['.map', '.pem', '.key', '.p12', '.pfx', '.tfstate', '.sqlite', '.db']);
const FORBIDDEN_NAMES = new Set(['id_rsa', 'id_ed25519', 'credentials', 'terraform.tfvars']);

const TEXT_SUFFIXES = new Set(['.html', '.htm', '.js', '.css', '.json', '.xml', '.txt', '.md', '.csv', '.yml', '.yaml']);

// A match's `value` group, when it has one, is the credential itself.
const SECRET_PATTERNS: [RegExp, string][] = [
  [/\b(?<value>AKIA[0-9A-Z]{16})\b/g, 'an AWS access key ID'],
  [/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g, 'a private key'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/g, 'a GitHub token'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, 'a Slack token'],
  [/aws_secret_access_key\s*[=:]\s*(?<value>\S{20,})/gi, 'an AWS secret access key'],
];

/**
 * The example credentials in AWS's own documentation, such as
 * https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-files.html, which pages may quote as they are: AWS
 * issues no such key.
 */
export const AWS_EXAMPLE_CREDENTIALS = [
  'AKIAIOSFODNN7EXAMPLE', // pragma: allowlist secret
  'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', // pragma: allowlist secret
  'AKIAI44QH8DHBEXAMPLE', // pragma: allowlist secret
  'je7MtGbClwBF/2Zp9Utk/h3yCo8nvbEXAMPLEKEY', // pragma: allowlist secret
];

/** Where Astro writes the theme's scripts, with a hash in each name. A site's own file can never be there. */
export const THEME_SCRIPT_DIR = '_astro/';

/** Files every site has: its front page, the page for a missing one, and search's index. */
const REQUIRED: [string, string][] = [
  ['index.html', 'index.html is missing from the site root'],
  ['404.html', '404.html is missing from the site root'],
  ['pagefind/pagefind.js', "pagefind/pagefind.js is missing: the site has no search index"],
];

export interface VerifyOptions {
  /** The site's slug: scripts given by absolute path must load from `/<slug>/`. */
  slug?: string;
}

/** Every problem with the built site in `siteDir`, as lines to print. An empty list means it may be published. */
export function verifySite(siteDir: string, { slug }: VerifyOptions = {}): string[] {
  if (!existsSync(siteDir) || !statSync(siteDir).isDirectory()) return [`${siteDir} does not exist`];
  const problems: string[] = [];
  for (const [required, problem] of REQUIRED) {
    if (!isFile(join(siteDir, required))) problems.push(problem);
  }

  const scripts = new ThemeScripts(siteDir, slug);
  let total = 0;
  for (const relative of walk(siteDir)) {
    const path = join(siteDir, relative);
    const stat = lstatSync(path);
    if (relative.split('/').some((part) => part.startsWith('.'))) problems.push(`${relative}: hidden files are not published`);
    const name = posix.basename(relative).toLowerCase();
    const suffix = extname(name);
    if (FORBIDDEN_SUFFIXES.has(suffix) || FORBIDDEN_NAMES.has(name)) {
      problems.push(`${relative}: this kind of file must not be published`);
    }
    if (stat.isSymbolicLink()) {
      problems.push(`${relative}: symlinks are not published`);
      continue;
    }
    total += stat.size;
    if (stat.size > MAX_FILE_BYTES) {
      problems.push(`${relative}: ${megabytes(stat.size)} MB is over the ${megabytes(MAX_FILE_BYTES)} MB limit`);
      continue;
    }
    const document = isDocument(contentTypeFor(relative));
    if (!TEXT_SUFFIXES.has(suffix) && !document) continue;
    const data = readFileSync(path);
    for (const description of secrets(new TextDecoder().decode(data))) {
      problems.push(`${relative}: looks like it contains ${description}`);
    }
    if (document) problems.push(...documentProblems(relative, data, scripts));
  }
  if (total > MAX_SITE_BYTES) {
    problems.push(`the site is ${megabytes(total)} MB, over the ${megabytes(MAX_SITE_BYTES)} MB limit`);
  }
  if (isFile(join(siteDir, 'index.html')) && !scripts.loadedBy('index.html')) {
    problems.push("index.html loads none of the theme's scripts: the site was not built by this toolkit");
  }
  problems.push(...scripts.slugProblems());
  return problems;
}

const megabytes = (bytes: number) => Math.floor(bytes / (1024 * 1024));

function isFile(path: string): boolean {
  return existsSync(path) && lstatSync(path).isFile();
}

/** Every file and symlink below `root`, as sorted `/`-separated paths. */
function walk(root: string, prefix = ''): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...walk(root, relative));
    else found.push(relative);
  }
  return found.sort();
}

/** What `text` looks like it contains, once each, leaving out AWS's documented examples. */
export function secrets(text: string): string[] {
  const found: string[] = [];
  for (const [pattern, description] of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const value = match.groups?.value;
      const start = value === undefined ? undefined : match.index + match[0].lastIndexOf(value);
      if (start === undefined || !isAwsExample(text.slice(start))) {
        found.push(description);
        break;
      }
    }
  }
  return found;
}

/** Whether `value`, which may be quoted and run on into the markup after it, is one of AWS's examples. */
function isAwsExample(value: string): boolean {
  const unquoted = value.replace(/^["'`]+/, '');
  return AWS_EXAMPLE_CREDENTIALS.some(
    (example) => unquoted.startsWith(example) && !/^[A-Za-z0-9/+=]/.test(unquoted.slice(example.length)),
  );
}

/**
 * What could run code in a file the site serves as a document. A page may load the theme's scripts; nothing else may
 * run one.
 */
function documentProblems(relative: string, data: Uint8Array, scripts: ThemeScripts): string[] {
  const text = decodeDocument(data);
  if (text === undefined) return [`${relative}: ${NOT_UTF8}`];
  const page = /\.html?$/i.test(relative);
  const found = unsafeHtml(text, page ? { scriptAllowed: scripts.allowedOn(relative) } : {});
  return found.map((description) => `${relative}: ${description} is not allowed`);
}

/**
 * The theme's scripts on the site's pages. A `<script>` may stay when it loads a file Astro built into `_astro/`, by
 * nothing but its `src`, as a module or a classic script, and with `data-` attributes for it. Inline scripts, other
 * hosts and other folders are refused, and so is a script inside SVG, where `href` names what to run.
 */
class ThemeScripts {
  private readonly checked = new Map<string, boolean>();
  private readonly pagesLoading = new Set<string>();
  /** The first folder of each absolute `src`: the site the browser loads it from. */
  private readonly sites = new Set<string>();

  private readonly siteDir: string;
  private readonly slug: string | undefined;

  constructor(siteDir: string, slug: string | undefined) {
    this.siteDir = siteDir;
    this.slug = slug;
  }

  allowedOn(page: string): ScriptAllowed {
    return (attributes) => {
      const names = Object.keys(attributes);
      if (!names.includes('src')) return false;
      for (const name of names) {
        if (name === 'src' || name.startsWith('data-')) continue;
        if (name === 'type' && ['', 'module', 'text/javascript'].includes(attributes.type!.trim().toLowerCase())) continue;
        return false;
      }
      const path = this.servedPath(page, attributes.src!);
      if (path === undefined) return false;
      let allowed = this.checked.get(path);
      if (allowed === undefined) {
        allowed = this.isThemeScript(path);
        this.checked.set(path, allowed);
      }
      if (allowed) this.pagesLoading.add(page);
      return allowed;
    };
  }

  loadedBy(page: string): boolean {
    return this.pagesLoading.has(page);
  }

  /** Scripts loaded from another site's folder, which this check never saw. */
  slugProblems(): string[] {
    const others = [...this.sites].filter((site) => site !== this.slug).sort();
    if (this.slug !== undefined) {
      return others.map((site) => `pages load scripts from /${site}/, which is not this site's /${this.slug}/`);
    }
    return this.sites.size > 1 ? [`pages load scripts from more than one site: /${others.join('/, /')}/`] : [];
  }

  /**
   * The path in the site that `src` loads on `page`, or undefined when it may load anything else: another host, a
   * query, or a path a browser could read differently. An absolute path starts with the site's slug, as every
   * page's does.
   */
  private servedPath(page: string, src: string): string | undefined {
    const value = src.trim();
    if (!value || /^[a-z][a-z0-9+.-]*:|[\\?#%]|^\/\//i.test(value)) return undefined;
    let path: string;
    if (value.startsWith('/')) {
      const slash = value.indexOf('/', 1);
      if (slash < 0) return undefined;
      this.sites.add(value.slice(1, slash));
      path = value.slice(slash + 1);
    } else {
      path = posix.join(posix.dirname(page), value);
    }
    path = posix.normalize(path);
    return path === '..' || path.startsWith('../') || path.startsWith('/') ? undefined : path;
  }

  private isThemeScript(path: string): boolean {
    if (!path.startsWith(THEME_SCRIPT_DIR) || !path.endsWith('.js') || path.slice(THEME_SCRIPT_DIR.length).includes('/')) {
      return false;
    }
    return isFile(join(this.siteDir, path));
  }
}
