/**
 * OrcaSonar's answers and sources as elements. An answer's Markdown tree (markdown.ts) is built with createElement and
 * text nodes only, from a fixed set of elements; titles and snippets are text. Links to docs pages stay on this host,
 * so an answer from dev links to dev's pages.
 */
import { element, link } from './dom.ts';
import { MARKDOWN_TAGS, markdownTree, type MarkdownNode } from './markdown.ts';

export const DOCS_ORIGIN = 'https://docs.umccr.org';

/** What a source needs to be shown: a citation, a search result, or a page a saved answer cited. */
export interface SourceView {
  url: string;
  title?: string;
  ref?: number;
  snippet?: string;
}

/** A link to a docs page, on this host: docs.umccr.org's or this host's own pages only, or null. */
export function docsHref(url: string | undefined, here: Location = window.location): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url, here.origin);
    if (parsed.origin !== DOCS_ORIGIN && parsed.origin !== here.origin) return null;
    return here.origin + parsed.pathname + parsed.hash;
  } catch {
    return null;
  }
}

/** Sources by the number the answer cites them with. */
export function byRef(sources: readonly SourceView[]): Map<number, SourceView> {
  const map = new Map<number, SourceView>();
  for (const source of sources) if (source.ref && source.ref > 0) map.set(source.ref, source);
  return map;
}

/** A citation marker: [n], linked to the cited page once the citations have arrived. */
function citationMarker(ref: number, citations: Map<number, SourceView> | null): HTMLElement {
  const marker = element('sup', 'umccr-chat__cite');
  const citation = citations?.get(ref);
  const href = docsHref(citation?.url);
  if (citation && href) {
    const anchor = link(`[${ref}]`, href);
    anchor.title = citation.title ?? '';
    anchor.setAttribute('aria-label', `Source ${ref}${citation.title ? `: ${citation.title}` : ''}`);
    marker.append(anchor);
  } else {
    marker.textContent = `[${ref}]`;
  }
  return marker;
}

/** Builds Markdown nodes into parent, with createElement and text nodes only. */
export function buildMarkdown(
  parent: Node,
  nodes: readonly MarkdownNode[],
  citations: Map<number, SourceView> | null = null,
): void {
  for (const node of nodes) {
    if (typeof node === 'string') {
      parent.appendChild(document.createTextNode(node));
      continue;
    }
    if (node.tag === 'cite') {
      parent.appendChild(citationMarker(node.ref ?? 0, citations));
      continue;
    }
    if (!MARKDOWN_TAGS.includes(node.tag)) {
      buildMarkdown(parent, node.children, citations);
      continue;
    }
    let child: HTMLElement = document.createElement(node.tag);
    if (child instanceof HTMLAnchorElement && node.href) {
      // Docs pages open here, on this host; anything else in a new tab, so the conversation stays.
      const page = docsHref(node.href);
      child.href = page ?? node.href;
      if (!page) {
        child.target = '_blank';
        child.rel = 'noopener noreferrer';
      }
    } else if (child instanceof HTMLOListElement && node.start) {
      child.start = node.start;
    }
    buildMarkdown(child, node.children, citations);
    if (node.tag === 'table') {
      // Tables scroll sideways rather than widen the panel.
      const scroller = element('div', 'umccr-chat__table');
      scroller.append(child);
      child = scroller;
    }
    parent.appendChild(child);
  }
}

/** An answer's Markdown, built into `parent`. */
export function renderAnswer(parent: HTMLElement, markdown: string, citations: Map<number, SourceView> | null): void {
  parent.replaceChildren();
  buildMarkdown(parent, markdownTree(markdown), citations);
}

/**
 * Sources under an answer or search results, one card each with the site it is on. Cited ones are numbered and
 * ordered as the answer cites them.
 */
export function renderSources(container: HTMLElement, sources: readonly SourceView[], cited: boolean): void {
  const items = sources.filter((source) => docsHref(source.url));
  if (items.length === 0) return;
  if (cited) items.sort((a, b) => (a.ref ?? 0) - (b.ref ?? 0));
  container.append(element('p', 'umccr-chat__sources-title', 'Sources'));
  const list = element('ol', 'umccr-chat__sources');
  for (const source of items) {
    const href = docsHref(source.url)!;
    const item = element('li', 'umccr-chat__source');
    if (cited && source.ref && source.ref > 0) {
      item.value = source.ref;
      item.append(element('span', 'umccr-chat__ref', String(source.ref)));
    }
    item.append(link(source.title || source.url, href));
    item.append(element('span', 'umccr-chat__source-site', new URL(href).pathname.split('/')[1] ?? ''));
    if (source.snippet) item.append(element('span', 'umccr-chat__snippet', source.snippet));
    list.append(item);
  }
  container.append(list);
}
