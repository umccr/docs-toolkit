/**
 * The catalogue: on the platform site's home page (docs/site/index.md in umccr/docs-platform), the registered sites
 * from /_platform/data/catalog.json, drawn into #umccr-catalogue, and the question box, drawn into #umccr-ask, which
 * asks or searches every site in the chat panel. The list #umccr-ask holds in the page becomes its suggested
 * questions. Other pages have neither, and this does nothing there.
 */
import { hasChat, modeGroup, modeSwitch, startChat, type ChatMode } from './chat/bus.ts';
import { element } from './chat/dom.ts';

export const CATALOGUE_URL = '/_platform/data/catalog.json';
const ONBOARDING_URL = '/platform/onboarding/';

export interface CatalogueSite {
  slug: string;
  title: string;
  description?: string;
  url: string;
}

/** Two letters for a site's card: the first letters of its first two words, leaving out "UMCCR". */
export function siteInitials(title: string): string {
  const words = title.split(/\s+/).filter((word) => word && word.toUpperCase() !== 'UMCCR');
  const letters = words.length > 1 ? words[0]!.charAt(0) + words[1]!.charAt(0) : (words[0] ?? '').slice(0, 2);
  return letters.toUpperCase() || '?';
}

function siteCard(initials: string, title: string, description: string, path: string, href: string): HTMLElement {
  const card = element('a', 'umccr-catalogue__site');
  card.href = href;
  card.append(
    element('span', 'umccr-catalogue__initials', initials),
    element('span', 'umccr-catalogue__title', title),
    element('span', 'umccr-catalogue__description', description),
    element('span', 'umccr-catalogue__path', path),
  );
  return card;
}

/** A site's own path on this host, or null for anything that is not one. */
function sitePath(url: unknown): string | null {
  return typeof url === 'string' && /^\/[a-z0-9-]+\/$/.test(url) ? url : null;
}

/** The sites into `target`, with a last card on how to add one. */
export function renderCatalogue(target: HTMLElement, sites: readonly CatalogueSite[]): void {
  const head = element('h2', 'umccr-catalogue__head', 'Sites');
  head.append(element('span', 'umccr-catalogue__count', String(sites.length)));
  const grid = element('div', 'umccr-catalogue');
  for (const site of sites) {
    const path = sitePath(site.url);
    if (!path) continue;
    grid.append(siteCard(siteInitials(site.title), site.title, site.description ?? '', path, path));
  }
  const add = siteCard(
    '+',
    'Publish your documentation',
    'Link a repository and publish its Markdown or Obsidian documentation here.',
    'Onboarding a repository →',
    ONBOARDING_URL,
  );
  add.classList.add('umccr-catalogue__site--add');
  grid.append(add);
  target.replaceChildren(head, grid);
}

export async function loadCatalogue(target: HTMLElement, fetcher: typeof fetch = fetch): Promise<void> {
  target.textContent = 'Loading…';
  try {
    const response = await fetcher(CATALOGUE_URL, { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const catalogue = (await response.json()) as { sites?: unknown };
    const sites = Array.isArray(catalogue.sites) ? (catalogue.sites as CatalogueSite[]) : [];
    renderCatalogue(
      target,
      sites.filter((site) => typeof site?.title === 'string'),
    );
  } catch {
    target.textContent = 'The catalogue could not be loaded. Refresh the page to try again.';
  }
}

/** The question box into `target`, which asks, or searches, every site in the chat panel. */
export function renderAsk(target: HTMLElement): void {
  const suggestions = [...target.querySelectorAll('li')].map((item) => item.textContent?.trim() ?? '').filter(Boolean);
  target.replaceChildren();
  target.classList.add('umccr-ask');

  let mode: ChatMode = 'ask';
  const box = element('form', 'umccr-ask__box');
  const input = element('input', 'umccr-ask__input');
  input.type = 'text';
  input.maxLength = 1000;
  input.placeholder = 'Ask a question or search all UMCCR documentation…';
  input.setAttribute('aria-label', 'Ask a question or search all UMCCR documentation');
  const modes = modeGroup();
  modeSwitch(modes, (value) => {
    mode = value;
  });
  box.append(input, modes);
  box.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (text) {
      input.value = '';
      startChat({ text, mode, allSites: true });
    }
  });
  target.append(box);

  if (suggestions.length > 0) {
    const row = element('div', 'umccr-ask__suggestions', 'Suggested:');
    for (const text of suggestions) {
      const chip = element('button', 'umccr-ask__suggestion', text);
      chip.type = 'button';
      chip.addEventListener('click', () => startChat({ text, mode: 'ask', allSites: true }));
      row.append(chip);
    }
    target.append(row);
  }
}

function render() {
  const catalogue = document.getElementById('umccr-catalogue');
  if (catalogue) void loadCatalogue(catalogue);
  const ask = document.getElementById('umccr-ask');
  if (ask && hasChat()) renderAsk(ask);
}

render();
