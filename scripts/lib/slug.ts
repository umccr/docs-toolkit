// Slug rules. They mirror the site registry in umccr/docs-platform (`infrastructure/sites.ts`).

export const DOCS_ORIGIN = 'https://docs.umccr.org';

// The same limit as MAX_SLUG_LENGTH in docs-platform's infrastructure/sites.ts.
export const MAX_SLUG_LENGTH = 49;

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

// `sites` is the internal S3 prefix the edge rewrites into.
const RESERVED_SLUGS = new Set(['sites']);

/** Why `slug` cannot be a site's slug, or undefined when it can. */
export function slugProblem(slug: string): string | undefined {
  if (!SLUG_PATTERN.test(slug) || slug.length > MAX_SLUG_LENGTH) {
    return `slug '${slug}' must be lowercase letters, digits and inner hyphens, at most ${MAX_SLUG_LENGTH} characters`;
  }
  if (RESERVED_SLUGS.has(slug)) return `slug '${slug}' is reserved`;
  return undefined;
}

export function siteUrlFor(slug: string): string {
  return `${DOCS_ORIGIN}/${slug}/`;
}

/** The slug in a docs.umccr.org site URL, such as MkDocs's `site_url`. */
export function slugFromSiteUrl(siteUrl: unknown): string | undefined {
  if (typeof siteUrl !== 'string') return undefined;
  const prefix = `${DOCS_ORIGIN}/`;
  if (!siteUrl.startsWith(prefix) || !siteUrl.endsWith('/')) return undefined;
  const slug = siteUrl.slice(prefix.length, -1);
  return slug && !slug.includes('/') ? slug : undefined;
}
