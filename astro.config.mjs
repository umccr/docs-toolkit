// @ts-check
// Builds the site `umccr-docs build` staged (scripts/stage/stage.ts): its pages in src/content/docs/, its other files
// in src/content/files/ and its settings in src/data/site.json. One site at a time, served at
// https://docs.umccr.org/<slug>/ (docs/astro-starlight.md).
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { rehypeHeadingIds, unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import { defineConfig, passthroughImageService } from 'astro/config';

import { readStagedSite } from './scripts/lib/site.ts';
import { rehypeActiveContent } from './src/markdown/rehype-active-content.ts';
import { rehypeAnchorIds } from './src/markdown/rehype-anchor-ids.ts';
import { rehypeCodeBlocks } from './src/markdown/rehype-code-blocks.ts';
import { rehypeHeadingLinks } from './src/markdown/rehype-heading-links.ts';
import { rehypePageHeader } from './src/markdown/rehype-page-header.ts';
import { rehypeTables } from './src/markdown/rehype-tables.ts';
import { remarkCallouts } from './src/markdown/remark-callouts.ts';
import { remarkLinks } from './src/markdown/remark-links.ts';

const site = readStagedSite(new URL('./src/data/site.json', import.meta.url));
const pages = fileURLToPath(new URL('./src/content/docs/', import.meta.url));

/** The staged site's settings, for the components: `import site from 'virtual:umccr/site'` (src/env.d.ts). */
function stagedSite() {
  const id = 'virtual:umccr/site';
  return {
    name: 'umccr-staged-site',
    /** @param {string} source */
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    /** @param {string} module */
    load: (module) => (module === `\0${id}` ? `export default ${JSON.stringify(site)};` : undefined),
  };
}

/** UMCCR's components, which draw every part of a page in place of Starlight's own (src/components/). */
const components = Object.fromEntries(
  [
    'ContentPanel',
    'Footer',
    'Header',
    'MarkdownContent',
    'PageFrame',
    'PageSidebar',
    'PageTitle',
    'Pagination',
    'Search',
    'Sidebar',
    'SiteTitle',
    'TableOfContents',
    'ThemeProvider',
    'ThemeSelect',
    'TwoColumnContent',
  ].map((name) => [name, `./src/components/${name}.astro`]),
);

export default defineConfig({
  site: 'https://docs.umccr.org',
  base: `/${site.slug}/`,
  trailingSlash: 'always',
  // The site's images and other files, published as the site has them: not resized, converted or renamed.
  publicDir: './src/content/files',
  image: { service: passthroughImageService() },
  markdown: {
    // Code blocks are highlighted by the theme's own step (rehype-code-blocks.ts), not Astro's.
    syntaxHighlight: false,
    // remark and rehype, not Astro's default Sätteri: the toolkit's Markdown steps are unified plugins. Starlight adds
    // its own after these, so they see each page as its author wrote it.
    processor: unified({
      remarkPlugins: [
        // Links between the site's files become their URLs, and a link to a file that is not there is a problem.
        [remarkLinks, { site }],
        // Callouts, before Starlight's asides see them.
        remarkCallouts,
      ],
      rehypePlugins: [
        rehypeCodeBlocks,
        rehypeTables,
        // The title and the line under it, then every heading's id, then their permanent links.
        rehypePageHeader,
        rehypeHeadingIds,
        rehypeHeadingLinks,
        // The ids the page has, for checking links to them once every page is rendered.
        [rehypeAnchorIds, { site }],
        // No page may hold markup that could run code.
        [rehypeActiveContent, { display: (/** @type {string} */ path) => relative(pages, path) }],
      ],
    }),
  },
  integrations: [
    starlight({
      title: site.title,
      ...(site.description ? { description: site.description } : {}),
      sidebar: site.sidebar,
      components,
      customCss: [
        './src/styles/tokens.css',
        './src/styles/layout.css',
        './src/styles/typeset.css',
        './src/styles/code.css',
        './src/styles/search.css',
        './src/styles/vault.css',
        './src/styles/chat.css',
        './src/styles/home.css',
      ],
      routeMiddleware: './src/route-data.ts',
      // Today's theme lists every heading level under "On this page".
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 6 },
      // Code blocks are the theme's own, and so are headings' permanent links (rehype-heading-links.ts).
      expressiveCode: false,
      markdown: { headingLinks: false },
    }),
  ],
  vite: {
    plugins: [stagedSite()],
    // Every script stays a file the page loads: Astro writes a small one into the page otherwise, and pages carry no
    // inline script, so docs-platform's Content Security Policy refuses them all.
    build: { assetsInlineLimit: 0 },
  },
});
