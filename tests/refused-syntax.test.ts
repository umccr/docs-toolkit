// Material's syntax that v1.0.0 refuses, at its line, and the prose and code that look like it but pass.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseSiteConfig } from '../scripts/config/site-config.ts';
import { DocsError } from '../scripts/lib/errors.ts';
import { refusedSyntax } from '../scripts/stage/refused-syntax.ts';
import { prepareSite } from '../scripts/stage/stage.ts';

const lines = (text: string) => refusedSyntax(text).map(({ line, found }) => [line, found]);

describe('refusedSyntax', () => {
  it('finds each construct, with its line and what to write instead', () => {
    const page = [
      '# Setup', // 1
      '', // 2
      '=== "macOS"', // 3
      '', // 4
      '    Press ++cmd+k++ to search.', // 5
      '', // 6
      '## Install { #install }', // 7
      '', // 8
      '[Download](x.zip){ .md-button }', // 9
      '', // 10
      'This is ==important== text.', // 11
      '', // 12
      'API', // 13
      ': The interface.', // 14
      '', // 15
      '*[API]: Application Programming Interface', // 16
      '', // 17
      'Run `#!python print(1)` first.', // 18
      '', // 19
      'Some text.', // 20
      '{: .note }', // 21
    ].join('\n');
    expect(lines(page)).toEqual([
      [3, '=== "macOS"'],
      [5, '++cmd+k++'],
      [7, '{ #install }'],
      [9, '{ .md-button }'],
      [11, '==important=='],
      [14, ': The interface.'],
      [16, '*[API]:'],
      [18, '`#!python print(1)`'],
      [21, '{: .note }'],
    ]);
    expect(lines('`--verbose`\n: Print more.\n\nRun `x`{ .y }')).toEqual([
      [2, ': Print more.'],
      [4, '{ .y }'],
    ]);
    expect(refusedSyntax(page).map(({ message }) => message)).toEqual([
      'content tabs (=== "macOS") are not supported: use a heading for each tab',
      'keys written ++cmd+k++ are not supported: write <kbd>Ctrl</kbd>+<kbd>K</kbd>',
      'an attribute list ({ #install }) is not supported: leave it out; a heading takes its id from its text',
      'an attribute list ({ .md-button }) is not supported: leave it out; a heading takes its id from its text',
      'highlighting (==important==) is not supported: write <mark>important</mark>',
      'a definition list (: The interface.) is not supported: use a list with each term in bold, or a table',
      'an abbreviation (*[API]:) is not supported: spell the term out where it first appears',
      'inline code highlighting (`#!python print(1)`) is not supported: write plain inline code, without #!python',
      'an attribute list ({: .note }) is not supported: leave it out; a heading takes its id from its text',
    ]);
  });

  it('finds them inside callouts and list items', () => {
    expect(lines('!!! note\n\n    Press ++ctrl+c++.\n\n- item\n\n    ==marked==\n')).toEqual([
      [3, '++ctrl+c++'],
      [7, '==marked=='],
    ]);
  });

  it('never reads code', () => {
    const page = [
      '```md',
      '=== "Tab"',
      '++ctrl+k++ ==x== {: .y }',
      '*[HTML]: markup',
      'Term',
      ': definition',
      '```',
      '',
      '    ==indented code==',
      '',
      'Write `++ctrl+k++`, `==x==` and `{ .md-button }` no more.',
      '',
      '```bash',
      '#!/bin/bash',
      '```',
    ].join('\n');
    expect(lines(page)).toEqual([]);
  });

  it.each([
    ['comparisons', 'If a == b and b == c, then a == c. Also a===b.'],
    ['C++', 'Written in C++ and C++17, built with g++ -O2; x++y++ too.'],
    ['templates and braces', 'Set {{ .Values.image }} and ${HOME}; the set {a, b}; a { name } placeholder.'],
    ['JSON in prose', 'Send { "key": 1 } to it.'],
    ['a colon in a sentence', 'Note: this is fine.\n\nTerm\n:not a definition'],
    ['emoji at the start of a line', 'Done\n:white_check_mark: shipped'],
    ['table alignment', '| A | B |\n| :--- | ---: |\n| 1 | 2 |'],
    ['a setext heading', 'Title\n=====\n\nSub\n---'],
    ['a list after a heading', '# Title\n: not a term, a heading is above'],
    ['a link with braces in its text', '[the {id} field](x.md) is required'],
    ['a title in braces mid-line', 'The { .class } syntax is gone, said mid-sentence.'],
    ['inline code that starts a line', 'Renamed to\n`Pipeline`: the old one is deleted.\n`a` === "b" is false.'],
  ])('passes %s', (_name, text) => {
    expect(lines(text)).toEqual([]);
  });
});

describe('staging', () => {
  it('reports each construct at its line in the site’s file', () => {
    const root = mkdtempSync(join(tmpdir(), 'umccr-docs-refused-'));
    execFileSync('git', ['init', '-q', root]);
    const files = {
      'docs/index.md': '---\ntitle: Home\n---\n# Home\n\nPress ++ctrl+k++.\n',
      'docs/guide.md': '# Guide\n\n=== "One"\n\n    Text.\n',
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const config = parseSiteConfig({ slug: 'example', title: 'Example' }, join(root, 'docs-site.yml'));
    let details: readonly string[] = [];
    try {
      prepareSite({ config });
    } catch (error) {
      if (!(error instanceof DocsError)) throw error;
      details = error.details;
    }
    expect(details).toEqual([
      'docs/guide.md:3: content tabs (=== "One") are not supported: use a heading for each tab',
      'docs/index.md:6: keys written ++ctrl+k++ are not supported: write <kbd>Ctrl</kbd>+<kbd>K</kbd>',
    ]);
  });
});
