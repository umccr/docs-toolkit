// `umccr-docs fetch`: what it asks git to do, without the network.
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { fetchSite } from '../scripts/dev/fetch.ts';

function recording() {
  const calls: string[][] = [];
  return { calls, git: (args: string[]) => void calls.push(args) };
}

describe('fetchSite', () => {
  it('clones owner/repo from GitHub into .sites/', () => {
    const root = mkdtempSync(join(tmpdir(), 'umccr-docs-fetch-'));
    const { calls, git } = recording();
    expect(fetchSite('umccr/orcasonar', root, { git })).toEqual({ folder: '.sites/orcasonar', action: 'cloned' });
    expect(calls).toEqual([
      ['clone', '--depth', '1', '--', 'https://github.com/umccr/orcasonar.git', join(root, '.sites/orcasonar')],
    ]);
  });

  it('clones an SSH address and a branch', () => {
    const root = mkdtempSync(join(tmpdir(), 'umccr-docs-fetch-'));
    const { calls, git } = recording();
    fetchSite('git@github.com:umccr/management-knowledgebase.git', root, { git, branch: 'docs/try' });
    expect(calls[0]).toEqual([
      'clone',
      '--depth',
      '1',
      '--branch',
      'docs/try',
      '--',
      'git@github.com:umccr/management-knowledgebase.git',
      join(root, '.sites/management-knowledgebase'),
    ]);
  });

  it('updates a clone that is there, only by fast-forward', () => {
    const root = mkdtempSync(join(tmpdir(), 'umccr-docs-fetch-'));
    mkdirSync(join(root, '.sites/orcasonar/.git'), { recursive: true });
    const { calls, git } = recording();
    expect(fetchSite('umccr/orcasonar', root, { git }).action).toBe('updated');
    expect(calls).toEqual([['-C', join(root, '.sites/orcasonar'), 'pull', '--ff-only']]);
  });

  it('refuses what is not a repository, a bad branch, and a folder that is not a clone', () => {
    const root = mkdtempSync(join(tmpdir(), 'umccr-docs-fetch-'));
    const { git } = recording();
    expect(() => fetchSite('--upload-pack=x', root, { git })).toThrow('is not a GitHub repository');
    expect(() => fetchSite('umccr/x', root, { git, branch: '-x' })).toThrow('is not a branch name');
    mkdirSync(join(root, '.sites/x'), { recursive: true });
    expect(() => fetchSite('umccr/x', root, { git })).toThrow('is not a git clone');
  });
});
