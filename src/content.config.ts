// The staged site's pages (src/content/docs/), which `umccr-docs build` writes from the site's Markdown.
import { docsSchema } from '@astrojs/starlight/schema';
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

import { pageId } from './markdown/page-id.ts';

export const collections = {
  docs: defineCollection({
    // Astro's own loader rather than Starlight's, which skips files whose names start with `_`: every page is
    // published, as MkDocs published it, and keeps its URL (pageId).
    loader: glob({ base: './src/content/docs', pattern: '**/*.md', generateId: ({ entry }) => pageId(entry) }),
    schema: (context) =>
      docsSchema({
        extend: z.object({
          // Written by staging: where the page came from, and its own front matter, which UMCCR's components read.
          umccr: z
            .object({
              // The page's file, relative to the repository, and how many lines its front matter was longer than the
              // staged one, so problems are reported at the line in the site's own file.
              source: z.string(),
              lineShift: z.number().int(),
              // For a vault's note, whose lines the Obsidian adapter moved: where each run of its lines came from.
              lines: z.array(z.tuple([z.number().int(), z.number().int()])).optional(),
              // The page's file on GitHub, for the link under its title.
              sourceUrl: z.url().optional(),
              meta: z.record(z.string(), z.unknown()),
            })
            .optional(),
        }),
      })(context).superRefine((page, issues) => {
        // Staging writes every page's front matter, so none of these should appear; refused all the same, as each
        // would put the site's own markup or links into the page.
        const refuse = (path: string[], why: string) =>
          issues.addIssue({ code: 'custom', path, message: `'${path.join('.')}' is not allowed in a page: ${why}` });
        if (page.head.length > 0) refuse(['head'], "it adds tags to the page's <head>");
        if (page.hero) refuse(['hero'], 'it is rendered as HTML');
        if (page.banner) refuse(['banner'], 'it is rendered as HTML');
        if (typeof page.editUrl === 'string') refuse(['editUrl'], "the GitHub link comes from the site's docs-site.yml");
        if (typeof page.prev === 'object' && page.prev.link) refuse(['prev', 'link'], 'pages link to each other by nav');
        if (typeof page.next === 'object' && page.next.link) refuse(['next', 'link'], 'pages link to each other by nav');
        if (Object.keys(page.sidebar.attrs).length > 0) refuse(['sidebar', 'attrs'], 'it sets attributes on a link');
      }),
  }),
};
