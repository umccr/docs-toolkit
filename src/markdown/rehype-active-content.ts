/**
 * The scan for code in pages, as a step Astro runs on every page it renders from Markdown. A page may hold nothing
 * that could run code in the reader's browser (scripts/lib/active-content.ts). A page that does fails the check and
 * the build, with each finding's file and line, in the messages docs/checks.md lists.
 *
 * Astro runs its Markdown plugins after the Markdown becomes HTML and before raw HTML is parsed, so the author's own
 * HTML is still the text they wrote. The page as a whole decides what is found, as before: the page serialised, and
 * the strings of its front matter, which components print. Each node's own markup then says on which line.
 */
import type { Root, RootContent } from 'hast';
import { toHtml } from 'hast-util-to-html';
import { visit } from 'unist-util-visit';
import type { VFile } from 'vfile';

import { unsafeHtml } from '../../scripts/lib/active-content.ts';
import { reportProblems } from '../../scripts/lib/problems.ts';
import { pageSource } from './source.ts';

export interface Finding {
  description: string;
  /** The line of the page's Markdown it is on, unless only the page as a whole has it. */
  line?: number;
}

export interface Options {
  /** How the path of a page staging did not write is shown in messages; by default, as Astro gives it. */
  display?: (path: string) => string;
}

/** What in a rendered page could run code: what its own markup has, by line, then what only the whole page has. */
export function findActiveContent(tree: Root, frontmatter: unknown = {}): Finding[] {
  const page = new Set(unsafeHtml(toHtml(tree, { allowDangerousHtml: true })));
  for (const value of strings(frontmatter)) {
    for (const description of unsafeHtml(value)) page.add(description);
  }
  if (page.size === 0) return [];

  const located: Finding[] = [];
  visit(tree, (node) => {
    const line = node.position?.start.line;
    const markup = node.type === 'root' ? undefined : markupOf(node);
    if (line === undefined || markup === undefined) return;
    for (const description of unsafeHtml(markup)) {
      const known = located.some((finding) => finding.line === line && finding.description === description);
      if (page.has(description) && !known) located.push({ description, line });
    }
  });
  const reported = new Set(located.map((finding) => finding.description));
  const elsewhere = [...page].filter((description) => !reported.has(description)).map((description) => ({ description }));
  return [...located, ...elsewhere];
}

/** The markup a node adds to the page by itself: an element's tags without its children, or raw HTML as written. */
function markupOf(node: RootContent): string | undefined {
  switch (node.type) {
    case 'element':
      return toHtml({ ...node, children: [] });
    case 'raw':
      return node.value;
    case 'comment':
      return `<!--${node.value}-->`;
    default:
      return undefined;
  }
}

/** Every string in a front matter value, mapping keys included. */
function* strings(value: unknown): Generator<string> {
  if (typeof value === 'string') {
    yield value;
  } else if (Array.isArray(value)) {
    for (const item of value) yield* strings(item);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      yield key;
      yield* strings(item);
    }
  }
}

export function rehypeActiveContent(options: Options = {}) {
  return (tree: Root, file: VFile): void => {
    const page = pageSource(file, options.display);
    const found = findActiveContent(tree, page.frontmatter);
    reportProblems(
      `${page.shown} has markup that could run code in the reader's browser:`,
      found.map(({ description, line }) =>
        line === undefined
          ? `${page.shown}: the rendered page has ${description}, which is not allowed`
          : `${page.shown}:${page.line(line)}: ${description} is not allowed`,
      ),
    );
  };
}
