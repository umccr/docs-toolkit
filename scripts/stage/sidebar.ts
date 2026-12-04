/**
 * The sidebar: the site's `nav` when it has one, and otherwise every page by folder and file name, as MkDocs listed
 * them. In Starlight's form, with each page by its id.
 */
import { posix } from 'node:path';

import type { NavItem } from '../config/site-config.ts';
import { DOCS_ORIGIN } from '../lib/slug.ts';
import { nameToTitle } from './titles.ts';

/** `nav` with each page as its staged path, such as `guide/setup.md` or `index.md` for the home note. */
export type ResolvedNav =
  | { kind: 'page'; output: string; title?: string }
  | { kind: 'link'; title: string; url: string }
  | { kind: 'section'; title: string; items: ResolvedNav[] };

export type SidebarItem =
  | { label: string; slug: string }
  | { label: string; link: string }
  | { label: string; items: SidebarItem[]; collapsed: false };

/**
 * `nav` with its pages found: `find` gives a path's staged path, whether `nav` names the page by its file (`Home.md`)
 * or by where it is published (`index.md`).
 */
export function resolveNav(
  nav: readonly NavItem[],
  find: (path: string) => string | undefined,
  problems: string[],
): ResolvedNav[] {
  return nav.flatMap((item): ResolvedNav[] => {
    switch (item.kind) {
      case 'link':
        // A path of docs.umccr.org, such as /platform/, is another site: Starlight would put this site's in front.
        return [{ kind: 'link', title: item.title, url: item.url.startsWith('/') ? DOCS_ORIGIN + item.url : item.url }];
      case 'section':
        return [{ kind: 'section', title: item.title, items: resolveNav(item.items, find, problems) }];
      case 'page': {
        const output = find(posix.normalize(item.path));
        if (output === undefined) {
          problems.push(`docs-site.yml: nav lists '${item.path}', which is not a page in the docs folder`);
          return [];
        }
        return [{ kind: 'page', output, ...(item.title === undefined ? {} : { title: item.title }) }];
      }
    }
  });
}

/** The title `nav` gives each page, by its staged path: the first, when it lists a page more than once. */
export function navTitles(nav: readonly ResolvedNav[], titles = new Map<string, string>()): Map<string, string> {
  for (const item of nav) {
    if (item.kind === 'page' && item.title !== undefined && !titles.has(item.output)) titles.set(item.output, item.title);
    if (item.kind === 'section') navTitles(item.items, titles);
  }
  return titles;
}

/**
 * Every page by folder and file name, as MkDocs listed a site without `nav`: in each folder its index first, then its
 * pages, then its folders, each a section titled from the folder's name.
 */
export function defaultNav(outputs: readonly string[]): ResolvedNav[] {
  const sorted = [...outputs].sort(compareMkdocs);
  const root: ResolvedNav[] = [];
  for (const output of sorted) {
    let branch = root;
    for (const folder of posix.dirname(output).split('/').filter((part) => part !== '.')) {
      const title = nameToTitle(folder);
      let section = branch.find((item) => item.kind === 'section' && item.title === title);
      if (!section) {
        section = { kind: 'section', title, items: [] };
        branch.push(section);
      }
      branch = (section as Extract<ResolvedNav, { kind: 'section' }>).items;
    }
    branch.push({ kind: 'page', output });
  }
  return root;
}

/** MkDocs's order (mkdocs.structure.files.file_sort_key): by folder, then a folder's index first, then by name. */
function compareMkdocs(a: string, b: string): number {
  const key = (path: string) => {
    const parts = path.split('/');
    const name = parts.at(-1)!;
    return { folders: parts.slice(0, -1), notIndex: name.replace(/\.md$/i, '') !== 'index', name };
  };
  const left = key(a);
  const right = key(b);
  const folders = compareTuples(left.folders, right.folders);
  if (folders !== 0) return folders;
  if (left.notIndex !== right.notIndex) return left.notIndex ? 1 : -1;
  return compareText(left.name, right.name);
}

/** Python's comparison of tuples of strings: element by element, and a tuple before any longer one it starts. */
function compareTuples(a: readonly string[], b: readonly string[]): number {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const order = compareText(a[index]!, b[index]!);
    if (order !== 0) return order;
  }
  return a.length - b.length;
}

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The sidebar in Starlight's form, with each page's id and title. */
export function toSidebar(
  nav: readonly ResolvedNav[],
  page: (output: string) => { id: string; title: string },
): SidebarItem[] {
  return nav.map((item): SidebarItem => {
    switch (item.kind) {
      case 'link':
        return { label: item.title, link: item.url };
      case 'section':
        return { label: item.title, items: toSidebar(item.items, page), collapsed: false };
      case 'page': {
        const { id, title } = page(item.output);
        return { label: item.title ?? title, slug: id };
      }
    }
  });
}
