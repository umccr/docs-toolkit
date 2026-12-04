// @vitest-environment happy-dom
// The header's search box and account menu, and the platform's catalogue, with their components' markup.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { componentHtml } from './helpers/component.ts';

const { CHAT_START } = await import('../src/scripts/chat/bus.ts');
const { pageRows } = await import('../src/scripts/search.ts');
const { initials, signedInUser } = await import('../src/scripts/account.ts');
const { loadCatalogue, renderAsk, siteInitials } = await import('../src/scripts/catalogue.ts');

async function mount(html: string): Promise<HTMLElement> {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  document.body.append(holder);
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  return holder;
}

/** What the chat panel is handed, as events on the document. */
let started: unknown[];
const listen = (event: Event) => started.push((event as CustomEvent).detail);

beforeEach(() => {
  started = [];
  document.body.replaceChildren();
  document.addEventListener(CHAT_START, listen);
});

afterEach(() => {
  document.removeEventListener(CHAT_START, listen);
  vi.unstubAllGlobals();
});

describe('search', () => {
  const section = (title: string, anchor: string, scores: number[]) => ({
    title,
    url: `/platform/runbook/${anchor}`,
    excerpt: `${title} text`,
    weighted_locations: scores.map((balanced_score, location) => ({ weight: 1, balanced_score, location })),
  });

  it('shows the sections of a page that match best, best first, with the page’s own text beside its title', () => {
    const page = {
      url: '/platform/runbook/',
      excerpt: 'best section text',
      meta: { title: 'Runbook' },
      sub_results: [
        { title: 'Runbook', url: '/platform/runbook/', excerpt: 'intro text' },
        section('Keys', '#keys', [1]),
        section('Releases', '#releases', [3, 2]),
        section('Readers', '#readers', [2]),
        section('Sites', '#sites', [0.5]),
      ],
    };
    const rows = pageRows(page);
    expect(rows.excerpt).toBe('intro text');
    expect(rows.sections.map((part) => part.title)).toEqual(['Releases', 'Readers', 'Keys']);
    expect(pageRows({ url: '/p/', excerpt: 'page text', meta: {} })).toEqual({ excerpt: 'page text', sections: [] });
  });

  it('starts with a row that asks the docs, which Enter picks, and ends with one that searches every site', async () => {
    await mount(`${componentHtml('Search')}<umccr-chat></umccr-chat>`);
    const input = document.querySelector<HTMLInputElement>('[data-umccr-search-input]')!;
    input.value = 'release keys';
    input.dispatchEvent(new Event('input'));
    // Pagefind is not there outside a built site; the rows still are.
    const ask = document.querySelector<HTMLAnchorElement>('[data-umccr-search-ask]')!;
    await vi.waitFor(() => expect(ask.closest('[hidden]')).toBeNull());
    expect(ask.textContent).toBe('Ask the docs:“release keys”— get an answer with sources↵');
    expect(document.querySelector('[data-umccr-search-all]')!.textContent).toBe(
      'Search all UMCCR documentation for “release keys”',
    );

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(started).toEqual([{ text: 'release keys', mode: 'ask', allSites: false }]);

    // Handing over closed the box; typing opens it again. The arrow keys go from the Ask row to the last one.
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(ask.closest('[hidden]')).toBeNull());
    for (const _ of [1, 2]) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(input.getAttribute('aria-activedescendant')).toBe('umccr-search-all');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(started[1]).toEqual({ text: 'release keys', mode: 'search', allSites: true });
  });
});

describe('the account menu', () => {
  const token = (claims: object) =>
    `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;

  /** Amplify's keys, as the sign-in page leaves them. */
  function signIn(claims: object) {
    const client = 'CognitoIdentityServiceProvider.client1';
    localStorage.setItem(`${client}.LastAuthUser`, 'user-1');
    localStorage.setItem(`${client}.user-1.idToken`, token(claims));
  }

  beforeEach(() => localStorage.clear());

  it('reads who is signed in from the ID token Amplify stored', () => {
    signIn({ email: 'jo.bloggs@example.org' });
    expect(signedInUser()).toEqual({ name: 'Jo Bloggs', email: 'jo.bloggs@example.org' });
    signIn({ given_name: 'Zoë', family_name: 'Ng', email: 'z@example.org' });
    expect(signedInUser()).toEqual({ name: 'Zoë Ng', email: 'z@example.org' });
    expect(initials('Zoë Ng')).toBe('ZN');
  });

  it('shows "?" with no sign-in it can read', async () => {
    localStorage.setItem('CognitoIdentityServiceProvider.c.LastAuthUser', 'u');
    localStorage.setItem('CognitoIdentityServiceProvider.c.u.idToken', 'not-a-token');
    expect(signedInUser()).toBeNull();
    await mount(componentHtml('Account'));
    expect(document.querySelector('[data-account-button]')!.textContent?.trim()).toBe('?');
  });

  it('opens a menu with the reader’s name, every site and sign-out', async () => {
    signIn({ name: 'Jo Bloggs', email: 'jo@example.org' });
    await mount(componentHtml('Account'));
    const button = document.querySelector<HTMLButtonElement>('[data-account-button]')!;
    const menu = document.querySelector<HTMLElement>('[data-account-menu]')!;
    expect(button.textContent).toBe('JB');
    expect(menu.hidden).toBe(true);
    button.click();
    expect(menu.hidden).toBe(false);
    expect([...menu.children].map((child) => child.textContent)).toEqual([
      'Jo Bloggsjo@example.org',
      'All UMCCR documentation',
      'Sign out',
    ]);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(menu.hidden).toBe(true);
  });
});

describe('the catalogue', () => {
  it('shows each registered site, then how to add one', async () => {
    const target = document.createElement('div');
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          sites: [
            { slug: 'platform', title: 'UMCCR Docs Platform', description: 'The platform.', url: '/platform/' },
            { slug: 'bad', title: 'Elsewhere', url: 'https://example.org/' },
          ],
        }),
      ),
    );
    await loadCatalogue(target, fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledWith('/_platform/data/catalog.json', { credentials: 'same-origin', cache: 'no-store' });
    expect(target.querySelector('.umccr-catalogue__count')!.textContent).toBe('2');
    const cards = [...target.querySelectorAll<HTMLAnchorElement>('.umccr-catalogue__site')];
    expect(cards.map((card) => card.getAttribute('href'))).toEqual(['/platform/', '/platform/onboarding/']);
    expect(cards[0]!.textContent).toBe('DPUMCCR Docs PlatformThe platform./platform/');
    expect(cards[1]!.classList.contains('umccr-catalogue__site--add')).toBe(true);
  });

  it('says so when the catalogue cannot be loaded', async () => {
    const target = document.createElement('div');
    await loadCatalogue(target, (async () => new Response('', { status: 403 })) as typeof fetch);
    expect(target.textContent).toBe('The catalogue could not be loaded. Refresh the page to try again.');
  });

  it('names a site by two letters, leaving out UMCCR', () => {
    expect(siteInitials('UMCCR Docs Platform')).toBe('DP');
    expect(siteInitials('OrcaSonar')).toBe('OR');
    expect(siteInitials('')).toBe('?');
  });

  it('asks every site from the question box, and offers the page’s questions', async () => {
    const holder = await mount('<div id="umccr-ask"><ul><li>How do I add a site?</li><li>What is a vault?</li></ul></div>');
    renderAsk(holder.querySelector('#umccr-ask')!);
    const input = holder.querySelector<HTMLInputElement>('.umccr-ask__input')!;
    input.value = 'Who can read?';
    holder.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    holder.querySelector<HTMLButtonElement>('[data-mode="search"]')!.click();
    input.value = 'tokens';
    holder.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    holder.querySelector<HTMLButtonElement>('.umccr-ask__suggestion')!.click();
    expect(started).toEqual([
      { text: 'Who can read?', mode: 'ask', allSites: true },
      { text: 'tokens', mode: 'search', allSites: true },
      { text: 'How do I add a site?', mode: 'ask', allSites: true },
    ]);
    expect(holder.querySelectorAll('.umccr-ask__suggestion')).toHaveLength(2);
  });
});
