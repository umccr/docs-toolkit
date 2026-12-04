/**
 * The top of every page, as today's theme writes it (theme/partials/content.html in v0.3): the title, then a line with
 * the page's `updated` date and a GitHub icon linking to its file. A page that starts with its own `# Heading` keeps
 * it, with the line after it; any other page gets its title from staging (scripts/stage/titles.ts). Front matter
 * `hide: [meta]` leaves the line out.
 *
 * Both are part of the page's content, so the lead paragraph after them, search and "On this page" see the page as
 * the reader does.
 */
import type { Element, ElementContent, Root } from 'hast';
import type { VFile } from 'vfile';

import { iconElement } from './remark-callouts.ts';

interface PageFrontMatter {
  title?: string;
  umccr?: { sourceUrl?: string; meta?: Record<string, unknown> };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `updated` as v0.3 showed it: a date as "2 Dec 2026", anything else as written. */
export function formatUpdated(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value);
  const date = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000)?Z)?$/.exec(text);
  if (!date) return text;
  return `${Number(date[3])} ${MONTHS[Number(date[2]) - 1]} ${date[1]}`;
}

function metaLine(frontMatter: PageFrontMatter): Element | undefined {
  const meta = frontMatter.umccr?.meta ?? {};
  const hide = Array.isArray(meta.hide) ? meta.hide : [];
  if (hide.includes('meta')) return undefined;
  const updated = formatUpdated(meta.updated);
  const source = frontMatter.umccr?.sourceUrl;
  if (!updated && !source) return undefined;
  const children: ElementContent[] = [];
  if (updated) children.push({ type: 'element', tagName: 'span', properties: {}, children: [{ type: 'text', value: `Updated ${updated}` }] });
  if (source) {
    children.push({
      type: 'element',
      tagName: 'a',
      properties: {
        href: source,
        className: ['umccr-page-meta__source'],
        title: 'View this page on GitHub',
        ariaLabel: 'View this page on GitHub',
      },
      children: [iconElement('github', 'umccr-page-meta__icon')],
    });
  }
  return { type: 'element', tagName: 'p', properties: { className: ['umccr-page-meta'] }, children };
}

export function rehypePageHeader() {
  return (tree: Root, file: VFile) => {
    const frontMatter = ((file.data as { astro?: { frontmatter?: PageFrontMatter } }).astro?.frontmatter ?? {}) as PageFrontMatter;
    const first = tree.children.findIndex((child) => child.type === 'element');
    const own = first >= 0 && (tree.children[first] as Element).tagName === 'h1';
    const line = metaLine(frontMatter);
    if (own) {
      if (line) tree.children.splice(first + 1, 0, { type: 'text', value: '\n' }, line);
      return;
    }
    const title: Element = {
      type: 'element',
      tagName: 'h1',
      properties: {},
      children: [{ type: 'text', value: frontMatter.title ?? '' }],
    };
    tree.children.unshift(title, { type: 'text', value: '\n' }, ...(line ? [line, { type: 'text' as const, value: '\n' }] : []));
  };
}
