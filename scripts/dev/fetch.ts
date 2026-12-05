/**
 * `umccr-docs fetch <owner/repo>`: a site's repository, cloned into `.sites/` for a local preview, or brought up to
 * date when it is already there. Git ignores `.sites/`. The site pipeline never uses this: docs-platform's fetch build
 * clones the pushed commit itself.
 *
 * A private repository clones with the credentials git already has, so give its SSH address when HTTPS needs a token:
 * `umccr-docs fetch git@github.com:umccr/<repo>.git`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { DocsError } from '../lib/errors.ts';

const OWNER_REPO = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const GIT_ADDRESS = /^(?:https:\/\/|ssh:\/\/|git@)[^\s]+$/;
const BRANCH = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]+$/;

export interface Fetched {
  /** Where the site is, relative to the toolkit. */
  folder: string;
  /** What git did: cloned, or updated. */
  action: 'cloned' | 'updated';
}

export type Git = (args: string[]) => void;

const runGit: Git = (args) => {
  execFileSync('git', args, { stdio: 'inherit' });
};

/** Clones `repository` into `<root>/.sites/<name>`, or fast-forwards the clone already there. */
export function fetchSite(repository: string, root: string, { branch, git = runGit }: { branch?: string; git?: Git } = {}): Fetched {
  let address: string;
  if (OWNER_REPO.test(repository)) address = `https://github.com/${repository}.git`;
  else if (GIT_ADDRESS.test(repository)) address = repository;
  else throw new DocsError(`'${repository}' is not a GitHub repository: give owner/repo, or its https:// or git@ address`);
  if (branch !== undefined && !BRANCH.test(branch)) throw new DocsError(`'${branch}' is not a branch name`);

  const name = address.replace(/\.git$/, '').split(/[/:]/).pop()!;
  if (!name || name === '.' || name === '..') throw new DocsError(`'${repository}' names no repository`);
  const folder = join('.sites', name);
  const target = join(root, folder);

  if (existsSync(join(target, '.git'))) {
    // Never discards what is there: a clone with changes of its own stops, and says why.
    git(['-C', target, 'pull', '--ff-only', ...(branch ? ['origin', branch] : [])]);
    return { folder, action: 'updated' };
  }
  if (existsSync(target)) throw new DocsError(`${folder} exists and is not a git clone: move it away first`);
  git(['clone', '--depth', '1', ...(branch ? ['--branch', branch] : []), '--', address, target]);
  return { folder, action: 'cloned' };
}
