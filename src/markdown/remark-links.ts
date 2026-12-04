/**
 * Links and images between a site's files, as MkDocs resolved them, run by Astro on every page before it becomes HTML.
 *
 * A link is written relative to the page's own file, as it works on GitHub and in an editor: `../guide/setup.md`,
 * `img/a.png`. Each becomes the URL of what it points at below the site, `/<slug>/guide/setup/`, so it works from any
 * page and Astro serves an image as the file it is rather than processing it. A link that leaves the docs folder points
 * at the file on GitHub instead. A link to a file that is not there is a problem, as in MkDocs's strict build; one with
 * no extension, such as `guide/`, is left as it is written, as MkDocs left it. A link to a heading of a page,
 * `setup.md#install` or `#install`, is recorded, and checked once every page is rendered (scripts/lib/anchors.ts).
 *
 * Links in the page's own HTML are left as written, as MkDocs left them.
 */
import { posix } from 'node:path';

import type { Definition, Image, Link, Root } from 'mdast';
import { visit } from 'unist-util-visit';
import type { VFile } from 'vfile';

import { decodeAnchor, recordAnchorLink } from '../../scripts/lib/anchors.ts';
import { reportProblems } from '../../scripts/lib/problems.ts';
import { encodePath, type StagedSite } from '../../scripts/lib/site.ts';
import { pageSource } from './source.ts';

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const IMAGE = /\.(apng|avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i;

export interface Options {
  site: StagedSite;
}

export type Resolution = { url: string } | { problem: string } | { unchanged: true };

/**
 * Where `url`, written in the page at `page` (its path in the docs folder), points on the published site. `isImage`
 * when the page shows it as an image, which must then be published too.
 */
export function resolveLink(url: string, page: string, isImage: boolean, site: StagedSite): Resolution {
  if (!url || /^[#?/\\]/.test(url) || SCHEME.test(url)) return { unchanged: true };
  const [, path = '', rest = ''] = /^([^?#]*)(.*)$/s.exec(url) ?? [];
  if (!path) return { unchanged: true };
  const decoded = decode(path);
  const target = posix.normalize(posix.join(posix.dirname(page), decoded));

  if (target === '..' || target.startsWith('../')) {
    const inRepository = posix.normalize(posix.join(site.docsPath || '.', posix.dirname(page), decoded));
    if (inRepository === '..' || inRepository.startsWith('../')) return { problem: `link '${url}' leaves the repository` };
    if (isImage) return { problem: `image '${url}' is outside the docs folder; move it inside so it is published` };
    if (!site.repository) {
      return {
        problem: `link '${url}' leaves the docs folder; set repository in docs-site.yml so it can point at GitHub`,
      };
    }
    const file = inRepository.replace(/\/$/, '') === '.' ? '' : `/blob/${site.branch}/${encodePath(inRepository)}`;
    return { url: `${site.repository}${file}${rest}` };
  }

  const route = site.routes[target];
  if (route !== undefined) return { url: `/${site.slug}/${encodePath(route)}${rest}` };
  // A path with no extension, such as a folder, is no file of the site's: MkDocs left it as it was written.
  if (posix.extname(target) === '') return { unchanged: true };
  return { problem: `'${url}' is not a file in the docs folder` };
}

function decode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/**
 * The page and anchor a link to a heading of the site goes to, `setup.md#install` or `#install`, for checking once
 * every page is rendered (scripts/lib/anchors.ts); undefined for any other link.
 */
export function anchorTarget(url: string, page: string, site: StagedSite): { file: string; anchor: string } | undefined {
  const [, path = '', fragment] = /^([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/s.exec(url) ?? [];
  if (!fragment || SCHEME.test(url) || /^[/\\]/.test(path)) return undefined;
  const file = path ? posix.normalize(posix.join(posix.dirname(page), decode(path))) : page;
  if (site.routes[file] === undefined || !/\.md$/i.test(file)) return undefined;
  return { file, anchor: decodeAnchor(fragment) };
}

export function remarkLinks({ site }: Options) {
  return (tree: Root, file: VFile): void => {
    const page = pageSource(file);
    if (!page.umccr) return;
    const inDocs = site.docsPath ? posix.relative(site.docsPath, page.umccr.source) : page.umccr.source;
    const problems: string[] = [];
    visit(tree, ['link', 'image', 'definition'], (node) => {
      const reference = node as Link | Image | Definition;
      const line = reference.position ? `:${page.line(reference.position.start.line)}` : '';
      const isImage = reference.type === 'image' || (reference.type === 'definition' && IMAGE.test(reference.url));
      const anchor = isImage ? undefined : anchorTarget(reference.url, inDocs, site);
      if (anchor) {
        recordAnchorLink({
          at: `${page.shown}${line}`,
          url: reference.url,
          route: site.routes[anchor.file]!,
          page: anchor.file === inDocs ? undefined : anchor.file,
          anchor: anchor.anchor,
        });
      }
      const resolved = resolveLink(reference.url, inDocs, isImage, site);
      if ('url' in resolved) reference.url = resolved.url;
      if ('problem' in resolved) {
        problems.push(`${page.shown}${line}: ${resolved.problem}`);
        // Astro would look for the image as a file of its own and stop with an error that says less.
        if (isImage) reference.url = 'about:blank';
      }
    });
    reportProblems(`${page.shown} has links that do not work:`, problems);
  };
}
