/**
 * Page and section titles, by MkDocs's rules, so the sidebar, the browser tab and search show what they showed before.
 *
 * A page's title is the first that is set of: its title in `nav`, its front matter `title`, the text of the heading
 * its page starts with when that is a level 1 heading, "Home" for the site's front page, and its file name.
 */
import type { Root } from 'mdast';
import { toString } from 'mdast-util-to-string';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

const parser = unified().use(remarkParse).use(remarkGfm);

/** The text of the level 1 heading a page's Markdown starts with, if it starts with one. */
export function leadingHeading(body: string): string | undefined {
  const tree = parser.parse(body) as Root;
  const first = tree.children[0];
  if (first?.type !== 'heading' || first.depth !== 1) return undefined;
  const text = toString(first, { includeHtml: false }).trim();
  return text || undefined;
}

/** A title from a file or folder name: `getting-started` is "Getting started"; `API_v2` stays as it is but spaced. */
export function nameToTitle(name: string): string {
  const title = name.replace(/[-_]/g, ' ');
  // Capitalised only when the name was all lowercase, as MkDocs does.
  return title.toLowerCase() === title ? title.charAt(0).toUpperCase() + title.slice(1) : title;
}

export interface TitleSources {
  navTitle?: string;
  meta: Record<string, unknown>;
  body: string;
  isHome: boolean;
  /** The file name without `.md`; a README is its folder's index. */
  name: string;
}

export function pageTitle({ navTitle, meta, body, isHome, name }: TitleSources): string {
  if (navTitle) return navTitle;
  const { title } = meta;
  if ((typeof title === 'string' && title.trim()) || typeof title === 'number') return String(title);
  return leadingHeading(body) ?? (isHome ? 'Home' : nameToTitle(name));
}
