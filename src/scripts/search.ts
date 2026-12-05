/**
 * The header's search box, on Pagefind's own API: the index Starlight builds with the site, under <base>pagefind/.
 * Results are built as elements from Pagefind's titles and excerpts; neither is ever parsed into the page as HTML.
 *
 * As in today's theme, the results start with a row that asks the docs the same question in the chat panel, which
 * Enter picks when no result is chosen, and end with one that searches every site there (src/scripts/chat/bus.ts).
 * Under each page come the sections of it that match best.
 */
import { hasChat, startChat, type ChatMode } from './chat/bus.ts';

/** A heading's part of a page, as Pagefind finds it. */
export interface PagefindSection {
  title: string;
  url: string;
  excerpt: string;
  locations?: number[];
  weighted_locations?: { weight: number; balanced_score: number; location: number }[];
}
export interface PagefindPage {
  url: string;
  excerpt: string;
  meta: { title?: string };
  sub_results?: PagefindSection[];
}
interface PagefindResult {
  data(): Promise<PagefindPage>;
}
interface Pagefind {
  options(options: { baseUrl: string; bundlePath: string }): Promise<void>;
  debouncedSearch(query: string, options?: object, wait?: number): Promise<{ results: PagefindResult[] } | null>;
}

const BASE = import.meta.env.BASE_URL;
const BUNDLE = `${BASE.replace(/\/$/, '')}/pagefind/`;
const SHOWN = 10;
/** Sections shown under a page. */
const SECTIONS = 3;

let pagefind: Promise<Pagefind> | undefined;

function loadPagefind(): Promise<Pagefind> {
  pagefind ??= import(/* @vite-ignore */ `${BUNDLE}pagefind.js`).then(async (module: Pagefind) => {
    await module.options({ baseUrl: BASE, bundlePath: BUNDLE });
    return module;
  });
  return pagefind;
}

/** Pagefind's excerpt, which marks the matched words with <mark>, as text and <mark> elements only. */
export function excerptNodes(excerpt: string, document: Document): Node[] {
  const template = document.createElement('template');
  template.innerHTML = excerpt;
  const nodes: Node[] = [];
  for (const child of template.content.childNodes) {
    if (child.nodeName === 'MARK') {
      const mark = document.createElement('mark');
      mark.textContent = child.textContent;
      nodes.push(mark);
    } else {
      nodes.push(document.createTextNode(child.textContent ?? ''));
    }
  }
  return nodes;
}

/**
 * What a page's result shows: the excerpt beside its title, and the sections under it that match best, best first.
 * A section is a part of the page under a heading (its URL has the heading's anchor); the part before the first
 * heading is the page's own, so its excerpt goes beside the title. With no sections, the page's excerpt does.
 */
export function pageRows(page: PagefindPage, shown = SECTIONS): { excerpt: string; sections: PagefindSection[] } {
  const parts = page.sub_results ?? [];
  const score = (section: PagefindSection) =>
    section.weighted_locations?.reduce((sum, location) => sum + location.balanced_score, 0) ??
    section.locations?.length ??
    0;
  const sections = parts
    .filter((part) => part.url.includes('#'))
    .map((section, order) => ({ section, order, score: score(section) }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, shown)
    .map(({ section }) => section);
  const own = parts.find((part) => !part.url.includes('#'));
  return { excerpt: own?.excerpt ?? (sections.length === 0 ? page.excerpt : ''), sections };
}

class UmccrSearch extends HTMLElement {
  // Its parts, from Search.astro's markup (data-umccr-search-*), found once it is on the page.
  #input!: HTMLInputElement;
  #output!: HTMLElement;
  #meta!: HTMLElement;
  #list!: HTMLOListElement;
  #ask!: HTMLAnchorElement;
  #all!: HTMLAnchorElement;
  #active = -1;
  #query = 0;
  #connected = false;

  connectedCallback() {
    if (this.#connected) return;
    this.#connected = true;
    const part = <T extends HTMLElement>(name: string) => this.querySelector<T>(`[data-umccr-search-${name}]`)!;
    this.#input = part('input');
    this.#output = part('output');
    this.#meta = part('meta');
    this.#list = part('results');
    this.#ask = part('ask');
    this.#all = part('all');
    this.#input.addEventListener('input', () => void this.#search());
    this.#input.addEventListener('focus', () => this.#open());
    this.#input.addEventListener('keydown', (event) => this.#key(event));
    this.querySelector('[data-umccr-search-open]')?.addEventListener('click', () => this.#focus());
    this.querySelector('[data-umccr-search-close]')?.addEventListener('click', () => this.#close());
    this.#ask.addEventListener('click', (event) => this.#handOver(event, 'ask', false));
    this.#all.addEventListener('click', (event) => this.#handOver(event, 'search', true));
    // The document's events reach this box only while it is on the page.
    document.addEventListener('keydown', (event) => {
      if (!this.isConnected) return;
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]');
      if ((event.key === '/' && !typing) || (event.key === 'k' && (event.metaKey || event.ctrlKey))) {
        event.preventDefault();
        this.#focus();
      }
    });
    document.addEventListener('pointerdown', (event) => {
      if (this.isConnected && !this.contains(event.target as Node)) this.#close(false);
    });
  }

  #focus() {
    this.classList.add('is-open');
    this.#input.focus();
    this.#input.select();
  }

  #open() {
    this.classList.add('is-open');
    if (this.#input.value.trim()) this.#show(true);
  }

  #close(blur = true) {
    this.classList.remove('is-open');
    this.#show(false);
    if (blur) this.#input.blur();
  }

  #show(shown: boolean) {
    this.#output.hidden = !shown;
    this.#input.setAttribute('aria-expanded', String(shown));
  }

  /** The chat panel takes the question: asked of this site, or searched across every site. */
  #handOver(event: Event, mode: ChatMode, allSites: boolean) {
    event.preventDefault();
    const text = this.#input.value.trim();
    if (!text) return;
    this.#close();
    startChat({ text, mode, allSites });
  }

  /** The rows that hand the question to the chat panel, for `query`. */
  #chatRows(query: string) {
    const chat = hasChat();
    for (const row of [this.#ask, this.#all]) row.parentElement!.hidden = !chat;
    const strong = document.createElement('strong');
    strong.textContent = 'Ask the docs:';
    const hint = document.createElement('span');
    hint.textContent = '— get an answer with sources';
    const key = document.createElement('kbd');
    key.textContent = '↵';
    this.#ask.replaceChildren(strong, `“${query}”`, hint, key);
    this.#all.textContent = `Search all UMCCR documentation for “${query}”`;
  }

  async #search() {
    const query = this.#input.value.trim();
    const run = ++this.#query;
    if (!query) {
      this.#show(false);
      return;
    }
    let found: { results: PagefindResult[] } | null;
    try {
      found = await (await loadPagefind()).debouncedSearch(query, {}, 120);
    } catch {
      if (run !== this.#query) return;
      this.#render(query, [], 'Search works in a built site: run umccr-docs build, or see the site in dev.');
      return;
    }
    if (found === null || run !== this.#query) return;
    const pages = await Promise.all(found.results.slice(0, SHOWN).map((result) => result.data()));
    if (run !== this.#query) return;
    const count = found.results.length;
    this.#render(query, pages, count === 0 ? 'No matching documents' : `${count} matching document${count === 1 ? '' : 's'}`);
  }

  #render(query: string, pages: PagefindPage[], meta: string) {
    this.#chatRows(query);
    this.#meta.textContent = meta;
    let index = 0;
    const row = (title: string, url: string, excerpt: string, section: boolean) => {
      const item = document.createElement('li');
      item.className = section ? 'umccr-search__result umccr-search__result--section' : 'umccr-search__result';
      const link = document.createElement('a');
      link.href = url;
      link.id = `umccr-search-result-${index++}`;
      link.setAttribute('role', 'option');
      const heading = document.createElement('span');
      heading.className = 'umccr-search__title';
      heading.textContent = title;
      link.append(heading);
      if (excerpt) {
        const text = document.createElement('span');
        text.className = 'umccr-search__excerpt';
        text.append(...excerptNodes(excerpt, document));
        link.append(text);
      }
      item.append(link);
      return item;
    };
    this.#list.replaceChildren(
      ...pages.flatMap((page) => {
        const { excerpt, sections } = pageRows(page);
        return [
          row(page.meta.title ?? page.url, page.url, excerpt, false),
          ...sections.map((section) => row(section.title, section.url, section.excerpt, true)),
        ];
      }),
    );
    this.#select(-1);
    this.#show(true);
  }

  /** The rows the arrow keys move through: the Ask row, the results, then the row for every site. */
  #options(): HTMLAnchorElement[] {
    return [...this.#output.querySelectorAll<HTMLAnchorElement>('a[role="option"]')].filter(
      (option) => !option.closest('[hidden]'),
    );
  }

  #select(index: number) {
    const options = this.#options();
    this.#active = options.length === 0 ? -1 : Math.max(-1, Math.min(index, options.length - 1));
    options.forEach((option, position) => option.classList.toggle('is-active', position === this.#active));
    const active = options[this.#active];
    if (active) {
      this.#input.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    } else {
      this.#input.removeAttribute('aria-activedescendant');
    }
  }

  #key(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.#close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.#select(this.#active + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.#select(this.#active - 1);
    } else if (event.key === 'Enter' && !event.isComposing) {
      // With nothing chosen, the first row: asking the docs, or the first result.
      const option = this.#options()[Math.max(this.#active, 0)];
      if (option) {
        event.preventDefault();
        option.click();
      }
    }
  }
}

if (!customElements.get('umccr-search')) customElements.define('umccr-search', UmccrSearch);
