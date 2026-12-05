/**
 * A page's id, which is its URL below the site: the path of its staged file without `.md`, and a folder's `index.md`
 * as the folder. Case, spaces and other characters stay as they are, so every page keeps the URL MkDocs gave it:
 * `Projects/My Project.md` is `/<slug>/Projects/My%20Project/`. Staging has already made each README.md its folder's
 * index.md, as MkDocs did.
 */
export function pageId(stagedPath: string): string {
  const path = stagedPath.replace(/\.md$/i, '');
  if (path === 'index') return 'index';
  return path.endsWith('/index') ? path.slice(0, -'/index'.length) : path;
}
