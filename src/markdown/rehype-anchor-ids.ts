/**
 * Records the ids a page has, once its headings have theirs, so links to them can be checked when every page is
 * rendered (scripts/lib/anchors.ts). Every element's `id` counts, and an `<a name>`, as MkDocs counted them, the
 * author's own HTML's included. Astro parses that HTML only after its Markdown plugins run, so this reads its tags.
 */
import { posix } from 'node:path';

import type { Root } from 'hast';
import { Parser } from 'htmlparser2';
import { visit } from 'unist-util-visit';
import type { VFile } from 'vfile';

import { recordIds } from '../../scripts/lib/anchors.ts';
import type { StagedSite } from '../../scripts/lib/site.ts';
import { pageSource } from './source.ts';

export interface Options {
  site: StagedSite;
}

export function rehypeAnchorIds({ site }: Options) {
  return (tree: Root, file: VFile): void => {
    const { umccr } = pageSource(file);
    if (!umccr) return;
    const route = site.routes[site.docsPath ? posix.relative(site.docsPath, umccr.source) : umccr.source];
    if (route === undefined) return;
    const ids: string[] = [];
    visit(tree, (node) => {
      if (node.type === 'element') {
        if (typeof node.properties.id === 'string') ids.push(node.properties.id);
        if (node.tagName === 'a' && typeof node.properties.name === 'string') ids.push(node.properties.name);
      } else if (node.type === 'raw') {
        ids.push(...rawIds(node.value));
      }
    });
    recordIds(route, ids);
  };
}

/** The ids in HTML as the author wrote it: each start tag's `id`, and an `<a name>`. */
export function rawIds(html: string): string[] {
  const ids: string[] = [];
  const parser = new Parser({
    onopentag(name, attributes) {
      if (attributes.id) ids.push(attributes.id);
      if (name === 'a' && attributes.name) ids.push(attributes.name);
    },
  });
  parser.end(html);
  return ids;
}
