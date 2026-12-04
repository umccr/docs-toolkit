/**
 * `umccr-docs export-kb`: a site's pages as documents for OrcaSonar's knowledge base. The port of export_kb.py.
 *
 * The export starts from the pages as staging prepares them for the build (scripts/stage/stage.ts), so documents always
 * match the published pages: in a vault, wikilinks resolved, Bases rendered as tables and Tasks queries as lists,
 * callouts converted. On top of that:
 *
 * - front matter is left out: the metadata file carries what retrieval needs;
 * - links between pages become absolute docs.umccr.org URLs, so a passage quoted out of context still points somewhere;
 * - each page gets `<path>.md.metadata.json` beside it, in the typed metadata format Bedrock knowledge bases read
 *   (`{"metadataAttributes": {"site": {"value": {"type": "STRING", "stringValue": ...}}}}`).
 *
 * `doc_id` is `<slug>:<path without .md>`, as v0.3 made it: the page's file, but the home page as `index`. It does not
 * change when a page is edited, so OrcaSonar's citations and its `/documents/{id}` links stay valid across releases.
 * Other files (images, attachments) are not exported.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

import type { SiteConfig } from '../config/site-config.ts';
import { mapProse, rewriteLinks } from '../lib/markdown-text.ts';
import { encodePath, type StagedSite } from '../lib/site.ts';
import { DOCS_ORIGIN, siteUrlFor } from '../lib/slug.ts';
import { resolveLink } from '../../src/markdown/remark-links.ts';
import { prepareSite } from '../stage/stage.ts';

export const METADATA_SUFFIX = '.metadata.json';

const IMAGE = /\.(apng|avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i;

/**
 * The page's path below the site root, as v0.3 published it: `a/b.md` is `a/b/`, and `a/index.md` and `a/README.md`
 * are `a/`.
 */
export function pagePath(path: string): string {
  const stem = path.replace(/\.md$/i, '');
  const name = posix.basename(stem).toLowerCase();
  if (name === 'index' || name === 'readme') {
    const folder = posix.dirname(stem);
    return folder === '.' ? '' : `${folder}/`;
  }
  return `${stem}/`;
}

export function docId(slug: string, path: string): string {
  return `${slug}:${path.replace(/\.md$/i, '')}`;
}

/** The `.metadata.json` content for text attributes. Retrieval can filter on any of them, `site` above all. */
export function metadataFile(attributes: Record<string, string>) {
  return {
    metadataAttributes: Object.fromEntries(
      Object.entries(attributes).map(([name, value]) => [name, { value: { type: 'STRING', stringValue: value } }]),
    ),
  };
}

/** The page's title, as a reader would see it: front matter `title`, else its first heading, else its name. */
export function documentTitle(meta: Record<string, unknown>, body: string, path: string): string {
  if (typeof meta.title === 'string' && meta.title.trim()) return meta.title.trim();
  const heading = /^#[ \t]+(.+?)[ \t#]*$/m.exec(body);
  if (heading) return heading[1]!.trim();
  const stem = posix.basename(path).replace(/\.md$/i, '');
  if (['index', 'readme'].includes(stem.toLowerCase())) return posix.basename(posix.dirname(path)).replace(/^\.$/, '') || 'Home';
  return stem;
}

/**
 * Relative links between pages, and to images, as absolute URLs on the docs site: inline links and reference
 * definitions alike, so a passage quoted on its own keeps links that work. A link that leaves the docs folder points
 * at the file on GitHub, as on the page.
 */
export function absoluteLinks(body: string, source: string, site: StagedSite): string {
  const markdown = rewriteLinks(body, (url, kind) => {
    const isImage = kind === 'image' || (kind === 'reference' && IMAGE.test(url.split(/[?#]/, 1)[0]!));
    const resolved = resolveLink(url, source, isImage, site);
    if (!('url' in resolved)) return undefined;
    return resolved.url.startsWith('/') ? `${DOCS_ORIGIN}${resolved.url}` : resolved.url;
  });
  // The HTML the Obsidian adapter writes, a note's properties and Tasks' group labels, links to notes at their URLs.
  const own = new RegExp(`(\\shref=")(/${site.slug}/)`, 'g');
  return mapProse(markdown, (part) => part.replace(own, `$1${DOCS_ORIGIN}$2`));
}

export interface ExportOptions {
  /** The commit the site was built from, recorded with each document. */
  commit?: string;
  today?: Date;
  log?: (line: string) => void;
}

/**
 * Writes `<path>.md` and `<path>.md.metadata.json` for every page into `outDir`, replacing what is there. Returns how
 * many documents it wrote.
 */
export function exportKb(config: SiteConfig, slug: string, outDir: string, options: ExportOptions = {}): number {
  const { commit = '', today = new Date(), log = console.log } = options;
  const prepared = prepareSite({ config, slug, now: today });
  const siteUrl = siteUrlFor(slug);
  const updated = today.toISOString().slice(0, 10);

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  let written = 0;
  for (const page of [...prepared.pages].sort((a, b) => (a.exportPath < b.exportPath ? -1 : 1))) {
    if (!page.body.trim()) continue;
    const body = `${absoluteLinks(page.body, page.source, prepared.site).trim()}\n`;
    const target = join(outDir, page.exportPath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body);
    const metadata = metadataFile({
      doc_id: docId(slug, page.exportPath),
      site: slug,
      title: documentTitle(page.meta, body, page.exportPath),
      url: siteUrl + encodePath(pagePath(page.exportPath)),
      commit,
      updated,
    });
    writeFileSync(`${target}${METADATA_SUFFIX}`, `${JSON.stringify(metadata, null, 2)}\n`);
    written++;
  }
  log(`Exported ${written} documents to ${outDir}`);
  return written;
}
