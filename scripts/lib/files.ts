// Which files make up a site.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

/**
 * The git repository holding `dir`. Outside a checkout, such as the source the site pipeline unzips, which has no
 * .git, it is the folder the command runs in when `dir` is inside it (the pipeline runs at the repository's root),
 * and otherwise `dir` itself.
 */
export function repoRootFor(dir: string, cwd: string = process.cwd()): string {
  try {
    const root = execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return realpathSync(root.trim());
  } catch {
    const real = realpathSync(dir);
    const here = realpathSync(cwd);
    return isInside(here, real) ? here : real;
  }
}

/** Whether `path` is `root` or inside it. */
export function isInside(root: string, path: string): boolean {
  const between = relative(root, path);
  return between === '' || (!between.startsWith('..') && !isAbsolute(between));
}

const isHidden = (relativePath: string) => relativePath.split('/').some((part) => part.startsWith('.'));

/**
 * Files under `docsDir` that git would commit: tracked files plus new files git does not ignore. Anything git ignores
 * (local scratch, `.local/`, editor state) is never built, so a local preview matches the pipeline, which only has
 * what was pushed. Dotfiles and dot-folders, such as `.obsidian/`, are left out too.
 *
 * Returned as `/`-separated paths relative to `docsDir`, sorted.
 */
export function sourceFiles(repoRoot: string, docsDir: string): string[] {
  const docs = realpathSync(docsDir);
  let listed: string | undefined;
  try {
    listed = execFileSync(
      'git',
      ['-C', repoRoot, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', relative(repoRoot, docs) || '.'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 },
    );
  } catch {
    listed = undefined;
  }

  if (listed !== undefined) {
    const files = new Set<string>();
    for (const entry of listed.split('\0')) {
      if (!entry) continue;
      const path = join(repoRoot, entry);
      if (!exists(path)) continue; // deleted in the working tree
      const inDocs = relative(docs, path).split(sep).join('/');
      if (!isHidden(inDocs)) files.add(inDocs);
    }
    return [...files].sort(byCodeUnit);
  }

  // Not a git checkout: every file that is not hidden.
  const files: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const inDocs = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), inDocs);
      else if (entry.isFile() || entry.isSymbolicLink()) files.push(inDocs);
    }
  };
  walk(docs, '');
  return files.sort(byCodeUnit);
}

function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** Files under `base` that are symlinks resolving outside `root`, or to nothing. */
export function symlinksLeaving(root: string, base: string, files: readonly string[]): string[] {
  const realRoot = realpathSync(root);
  return files.filter((file) => {
    const path = join(base, file);
    if (!lstatSync(path).isSymbolicLink()) return false;
    if (!existsSync(path)) return true;
    return !isInside(realRoot, realpathSync(path));
  });
}

/** Sorts as Python sorts strings, by code unit, whatever the locale. */
export const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
