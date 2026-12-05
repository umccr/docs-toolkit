/**
 * Links to a heading or anchor of a page, `setup.md#install` or `#install`, checked once every page is rendered, as
 * MkDocs did with `validation: anchors: warn`: a page's ids are known only once it is rendered, and a link can point at
 * a page rendered after it.
 *
 * While `umccr-docs check` or `build` runs Astro, the Markdown steps record each page's ids (rehype-anchor-ids.ts) and
 * each link to an anchor (remark-links.ts) here. Astro loads the steps as modules of its own, so the record is kept on
 * globalThis under a registered symbol, as problems.ts keeps its collector. Without a record, as in the preview server,
 * nothing is recorded or checked.
 */
const RECORD = Symbol.for('umccr-docs.anchors');

export interface AnchorLink {
  /** Where the link is written, as problems show it: `docs/index.md:12`. */
  at: string;
  /** The link as written. */
  url: string;
  /** The page it points at: its route below the site, `guide/setup/`, or `` for the front page. */
  route: string;
  /** The page as problems name it: its path in the docs folder, or undefined for the page the link is in. */
  page: string | undefined;
  /** The anchor, without its `#`, and decoded. */
  anchor: string;
}

interface AnchorRecord {
  ids: Map<string, Set<string>>;
  links: AnchorLink[];
}

function record(): AnchorRecord | undefined {
  return (globalThis as Record<symbol, AnchorRecord | undefined>)[RECORD];
}

/** Records the ids of the page at `route`. */
export function recordIds(route: string, ids: Iterable<string>): void {
  const found = record();
  if (!found) return;
  const known = found.ids.get(route) ?? new Set<string>();
  for (const id of ids) known.add(id);
  found.ids.set(route, known);
}

/** Records a link to an anchor, to check once every page is rendered. */
export function recordAnchorLink(link: AnchorLink): void {
  record()?.links.push(link);
}

/** An anchor as written after `#`, decoded as a browser finds it: `caf%C3%A9` is `café`. */
export function decodeAnchor(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

/**
 * Runs `work`, the build, recording the pages' ids and the links to anchors meanwhile; then a problem for each link to
 * an anchor its page does not have. A page that was not rendered is not checked: its link is a problem of its own.
 */
export async function checkingAnchors<T>(work: () => Promise<T>): Promise<{ result: T; problems: string[] }> {
  const global = globalThis as Record<symbol, AnchorRecord | undefined>;
  const previous = global[RECORD];
  const found: AnchorRecord = { ids: new Map(), links: [] };
  global[RECORD] = found;
  try {
    const result = await work();
    const problems = found.links
      .filter(({ route, anchor }) => found.ids.has(route) && !found.ids.get(route)!.has(anchor))
      .map(({ at, url, page, anchor }) => `${at}: link '${url}' goes to #${anchor}, which ${page ?? 'this page'} has no heading or anchor for`);
    return { result, problems: [...new Set(problems)] };
  } finally {
    global[RECORD] = previous;
  }
}
