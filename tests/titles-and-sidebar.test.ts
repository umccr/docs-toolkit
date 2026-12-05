import { describe, expect, it } from 'vitest';

import { splitFrontMatter } from '../scripts/stage/front-matter.ts';
import { defaultNav, navTitles, resolveNav, toSidebar } from '../scripts/stage/sidebar.ts';
import { leadingHeading, nameToTitle, pageTitle } from '../scripts/stage/titles.ts';
import { pageId } from '../src/markdown/page-id.ts';

describe('page ids, which are their URLs', () => {
  it.each([
    ['index.md', 'index'],
    ['guide.md', 'guide'],
    ['guide/index.md', 'guide'],
    ['Projects/My Project.md', 'Projects/My Project'],
    ['Projects/_domains/_research.md', 'Projects/_domains/_research'],
  ])('%s is %s', (path, id) => expect(pageId(path)).toBe(id));
});

describe('front matter, as MkDocs split it', () => {
  it('reads YAML 1.1, as PyYAML did', () => {
    const page = splitFrontMatter('---\ntitle: A\nupdated: 2026-11-05\ndraft: yes\n---\n# A\n');
    expect(page.meta).toEqual({ title: 'A', updated: new Date('2026-11-05T00:00:00Z'), draft: true });
    expect(page.body).toBe('# A\n');
    expect(page.lines).toBe(5);
  });

  it('ends at ... too', () => {
    expect(splitFrontMatter('---\na: 1\n...\nbody').meta).toEqual({ a: 1 });
  });

  it('leaves front matter that is not a valid mapping in the page, and says why', () => {
    const broken = splitFrontMatter('---\na: [1\n---\nbody\n');
    expect(broken).toMatchObject({ meta: {}, body: '---\na: [1\n---\nbody\n', lines: 0 });
    expect(broken.invalid).toMatch(/not valid YAML/);
    expect(splitFrontMatter('---\n- a\n---\nbody\n').invalid).toMatch(/not a mapping/);
  });

  it('needs the closing line to end with a newline, as MkDocs did', () => {
    expect(splitFrontMatter('---\na: 1\n---').meta).toEqual({});
  });
});

describe('titles, by MkDocs rules', () => {
  it.each([
    ['getting-started', 'Getting started'],
    ['release_notes', 'Release notes'],
    ['API_v2', 'API v2'],
    ['My Project', 'My Project'],
  ])('the name %s is %s', (name, title) => expect(nameToTitle(name)).toBe(title));

  it('takes the leading level 1 heading, as text', () => {
    expect(leadingHeading('\n# The `umccr-docs` *command*\n\nText')).toBe('The umccr-docs command');
    expect(leadingHeading('Setext\n======\n')).toBe('Setext');
    expect(leadingHeading('Intro\n\n# Later\n')).toBeUndefined();
    expect(leadingHeading('## Second level\n')).toBeUndefined();
    expect(leadingHeading('```\n# code\n```\n')).toBeUndefined();
  });

  it('prefers nav, then front matter, then the heading, then Home, then the name', () => {
    const base = { meta: {}, body: '# Heading\n', isHome: false, name: 'file-name' };
    expect(pageTitle({ ...base, navTitle: 'Nav', meta: { title: 'Meta' } })).toBe('Nav');
    expect(pageTitle({ ...base, meta: { title: 'Meta' } })).toBe('Meta');
    expect(pageTitle(base)).toBe('Heading');
    expect(pageTitle({ ...base, body: 'Text', isHome: true })).toBe('Home');
    expect(pageTitle({ ...base, body: 'Text' })).toBe('File name');
  });
});

describe('the sidebar', () => {
  const pages = ['index.md', 'b.md', 'a.md', 'z/index.md', 'z/b.md', 'Upper/c.md', 'a-folder/x.md', 'a-folder/deep/y.md'];
  const titles = (output: string) => ({ id: pageId(output), title: `T:${output}` });

  it('without nav, lists pages as MkDocs did: index first, then pages, then folders by name', () => {
    expect(toSidebar(defaultNav(pages), titles)).toEqual([
      { label: 'T:index.md', slug: 'index' },
      { label: 'T:a.md', slug: 'a' },
      { label: 'T:b.md', slug: 'b' },
      {
        label: 'Upper',
        collapsed: false,
        items: [{ label: 'T:Upper/c.md', slug: 'Upper/c' }],
      },
      {
        label: 'A folder',
        collapsed: false,
        items: [
          { label: 'T:a-folder/x.md', slug: 'a-folder/x' },
          { label: 'Deep', collapsed: false, items: [{ label: 'T:a-folder/deep/y.md', slug: 'a-folder/deep/y' }] },
        ],
      },
      {
        label: 'Z',
        collapsed: false,
        items: [
          { label: 'T:z/index.md', slug: 'z' },
          { label: 'T:z/b.md', slug: 'z/b' },
        ],
      },
    ]);
  });

  it('follows nav, finding the home note by either name, and reports pages it cannot find', () => {
    const outputs = new Map([
      ['Home.md', 'index.md'],
      ['guide.md', 'guide.md'],
    ]);
    const find = (path: string) => ([...outputs.values()].includes(path) ? path : outputs.get(path));
    const problems: string[] = [];
    const nav = resolveNav(
      [
        { kind: 'page', title: 'Home', path: 'Home.md' },
        { kind: 'page', path: './index.md' },
        { kind: 'section', title: 'More', items: [{ kind: 'page', title: 'The guide', path: 'guide.md' }] },
        { kind: 'link', title: 'All documentation', url: '/platform/' },
        { kind: 'page', title: 'Gone', path: 'gone.md' },
      ],
      find,
      problems,
    );
    expect(problems).toEqual(["docs-site.yml: nav lists 'gone.md', which is not a page in the docs folder"]);
    expect(navTitles(nav)).toEqual(new Map([['index.md', 'Home'], ['guide.md', 'The guide']]));
    expect(toSidebar(nav, titles)).toEqual([
      { label: 'Home', slug: 'index' },
      { label: 'T:index.md', slug: 'index' },
      { label: 'More', collapsed: false, items: [{ label: 'The guide', slug: 'guide' }] },
      // Starlight would put the site's own path in front of /platform/.
      { label: 'All documentation', link: 'https://docs.umccr.org/platform/' },
    ]);
  });
});
