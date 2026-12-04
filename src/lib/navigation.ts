// The navigation, as Starlight gives it to the components: what the breadcrumbs and the sidebar work out from it.
import type { StarlightRouteData } from '@astrojs/starlight/route-data';

export type SidebarEntry = StarlightRouteData['sidebar'][number];
export type SidebarGroup = Extract<SidebarEntry, { type: 'group' }>;
export type TocItem = NonNullable<StarlightRouteData['toc']>['items'][number];

/** Whether the page is the site's home page: Starlight's id for it is '', staging's `index`. */
export function isHome(route: Pick<StarlightRouteData, 'id' | 'entry'>): boolean {
  return route.id === '' || route.entry.id === '' || route.entry.id === 'index';
}

/**
 * The parts of the page its front matter's `hide` leaves out, as Material's did: `navigation`, `toc` ("On this
 * page"), `path` (the breadcrumbs), `footer` (the pager) and `meta` (the date and GitHub line).
 */
export function hidden(route: Pick<StarlightRouteData, 'entry'>): string[] {
  const hide = (route.entry.data as { umccr?: { meta?: Record<string, unknown> } }).umccr?.meta?.hide;
  return Array.isArray(hide) ? hide.filter((part): part is string => typeof part === 'string') : [];
}

/** Whether the current page is in the group, at any depth. */
export function hasCurrent(entry: SidebarEntry): boolean {
  return entry.type === 'link' ? entry.isCurrent : entry.entries.some(hasCurrent);
}

/** The groups the current page is in, outermost first, or none when it is not in the navigation. */
export function trail(entries: readonly SidebarEntry[]): SidebarGroup[] {
  for (const entry of entries) {
    if (entry.type === 'group' && hasCurrent(entry)) return [entry, ...trail(entry.entries)];
  }
  return [];
}

/** Where a group's breadcrumb leads: its first page, as in today's theme. */
export function firstLink(group: SidebarGroup): string | undefined {
  for (const entry of group.entries) {
    const href = entry.type === 'link' ? entry.href : firstLink(entry);
    if (href) return href;
  }
  return undefined;
}

/** The headings "On this page" lists: Starlight's own entry for the page's top, and the footnotes' heading, are not. */
export function tocItems(items: readonly TocItem[]): TocItem[] {
  return items.flatMap((item) => {
    const children = tocItems(item.children);
    if (item.slug === '_top' || item.slug === 'footnote-label') return children;
    return [{ ...item, children }];
  });
}
