import { describe, expect, it } from 'vitest';

import type { StagedSite } from '../scripts/lib/site.ts';
import { rawIds } from '../src/markdown/rehype-anchor-ids.ts';
import { anchorTarget, resolveLink } from '../src/markdown/remark-links.ts';

const site: StagedSite = {
  slug: 'example',
  title: 'Example',
  sidebar: [],
  repository: 'https://github.com/umccr/example',
  branch: 'main',
  docsPath: 'docs',
  routes: {
    'index.md': '',
    'Home.md': '',
    'guide/setup.md': 'guide/setup/',
    'guide/README.md': 'guide/',
    'Projects/My Project.md': 'Projects/My Project/',
    'img/a b.png': 'img/a b.png',
  },
  provenance: { source: 'umccr/example', commit: '', built: '' },
};

describe('links between the site’s files', () => {
  it.each([
    // [link, in page, becomes]
    ['guide/setup.md', 'index.md', '/example/guide/setup/'],
    ['setup.md#install', 'guide/README.md', '/example/guide/setup/#install'],
    ['../Home.md', 'guide/setup.md', '/example/'],
    ['../index.md?x=1', 'guide/setup.md', '/example/?x=1'],
    ['My%20Project.md', 'Projects/other.md', '/example/Projects/My%20Project/'],
    ['../img/a%20b.png', 'guide/setup.md', '/example/img/a%20b.png'],
    ['./README.md', 'guide/setup.md', '/example/guide/'],
  ])('%s in %s is %s', (url, page, expected) => {
    expect(resolveLink(url, page, false, site)).toEqual({ url: expected });
  });

  it('points a link that leaves the docs folder at the file on GitHub', () => {
    expect(resolveLink('../README.md#usage', 'index.md', false, site)).toEqual({
      url: 'https://github.com/umccr/example/blob/main/README.md#usage',
    });
    expect(resolveLink('../../src/my file.ts', 'guide/setup.md', false, site)).toEqual({
      url: 'https://github.com/umccr/example/blob/main/src/my%20file.ts',
    });
    expect(resolveLink('../', 'index.md', false, site)).toEqual({ url: 'https://github.com/umccr/example' });
  });

  it.each([
    '#heading',
    '?q=1',
    '/platform/',
    '//example.org/x',
    'https://example.org/a.md',
    'mailto:someone@example.org',
    'guide/',
    'guide',
    '',
  ])('leaves %s as it is written', (url) => {
    expect(resolveLink(url, 'index.md', false, site)).toEqual({ unchanged: true });
  });

  it('reports what does not work', () => {
    expect(resolveLink('missing.md', 'index.md', false, site)).toEqual({
      problem: "'missing.md' is not a file in the docs folder",
    });
    expect(resolveLink('../../../etc/passwd.txt', 'guide/setup.md', false, site)).toEqual({
      problem: "link '../../../etc/passwd.txt' leaves the repository",
    });
    expect(resolveLink('../logo.png', 'index.md', true, site)).toEqual({
      problem: "image '../logo.png' is outside the docs folder; move it inside so it is published",
    });
    const { repository: _, ...noRepository } = site;
    expect(resolveLink('../README.md', 'index.md', false, noRepository)).toEqual({
      problem: "link '../README.md' leaves the docs folder; set repository in docs-site.yml so it can point at GitHub",
    });
  });
});

describe('links to a heading, checked once every page is rendered', () => {
  it.each([
    // [link, in page, the page and heading it goes to]
    ['#install', 'guide/setup.md', { file: 'guide/setup.md', anchor: 'install' }],
    ['setup.md#install', 'guide/README.md', { file: 'guide/setup.md', anchor: 'install' }],
    ['../index.md?x=1#top', 'guide/setup.md', { file: 'index.md', anchor: 'top' }],
    ['My%20Project.md#caf%C3%A9', 'Projects/other.md', { file: 'Projects/My Project.md', anchor: 'café' }],
  ])('%s in %s', (url, page, expected) => {
    expect(anchorTarget(url, page, site)).toEqual(expected);
  });

  it.each([
    'guide/setup.md',
    '#',
    '../README.md#usage',
    'missing.md#x',
    'img/a%20b.png#x',
    '/platform/#x',
    'https://example.org/a.md#x',
  ])('leaves %s to the other checks', (url) => {
    expect(anchorTarget(url, 'index.md', site)).toBeUndefined();
  });

  // Astro parses the author's own HTML after the Markdown steps, so its ids are read from the tags.
  it.each([
    ['<a id="closing-a-project">', ['closing-a-project']],
    ['<A NAME="old-name"></A>', ['old-name']],
    ['<div id="box">\n<span id="caf&eacute;">x</span>\n</div>', ['box', 'café']],
    ['<span name="not-an-anchor">', []],
    ['<a id="">', []],
    ['</a>', []],
  ])('finds the ids in %s', (html, ids) => {
    expect(rawIds(html)).toEqual(ids);
  });
});
