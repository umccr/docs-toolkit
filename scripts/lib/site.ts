// The staged site's settings, src/data/site.json: what staging writes and the Astro configuration and steps read.
import { existsSync, readFileSync } from 'node:fs';

import type { StarlightUserConfig } from '@astrojs/starlight/types';

/** Where the site came from and when it was built, for each page's footer. */
export interface Provenance {
  /** The repository, as owner/repo. */
  source: string;
  sourceUrl?: string;
  /** The commit built, shortened to 12 characters. */
  commit: string;
  /** When, as "2 Dec 2026 10:18 UTC". */
  built: string;
}

export interface StagedSite {
  slug: string;
  title: string;
  description?: string;
  sidebar: NonNullable<StarlightUserConfig['sidebar']>;
  /** The site's repository on GitHub, and the branch its GitHub links point at. */
  repository?: string;
  branch: string;
  /** The docs folder, relative to the repository: '' at its root. */
  docsPath: string;
  /**
   * The URL of each page and file below the site, `/`-separated and not encoded, by its path in the docs folder:
   * `guide/setup.md` is `guide/setup/`, `index.md` is ``, `img/a.png` is `img/a.png`.
   */
  routes: Record<string, string>;
  provenance: Provenance;
}

const UNSTAGED: StagedSite = {
  slug: 'unstaged',
  title: 'No site is staged',
  sidebar: [],
  branch: 'main',
  docsPath: '',
  routes: {},
  provenance: { source: '', commit: '', built: '' },
};

export function readStagedSite(path: URL): StagedSite {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as StagedSite) : UNSTAGED;
}

/** A path below the site as a URL path: each segment encoded, the `/` between them kept. */
export function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}
