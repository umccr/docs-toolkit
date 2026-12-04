// The browser tab, as today's theme names it: "Page - Site", and the site's name alone on its home page. A page whose
// front matter hides "On this page" (`hide: [toc]`) has none, as in today's theme; `hide: [navigation]` is
// PageFrame.astro's.
import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import site from 'virtual:umccr/site';

import { hidden, isHome } from './lib/navigation.ts';

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const title = isHome(route) ? site.title : `${route.entry.data.title} - ${site.title}`;
  for (const entry of route.head) {
    if (entry.tag === 'title') entry.content = title;
    if (entry.tag === 'meta' && entry.attrs?.property === 'og:title') entry.attrs.content = title;
  }
  if (hidden(route).includes('toc')) route.toc = undefined;
});
