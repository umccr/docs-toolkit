// @vitest-environment happy-dom
// The chat panel in a page, with Chat.astro's markup: asking and searching OrcaSonar, what it shows of the answers, and
// the conversation kept across page loads. OrcaSonar and the sign-in helper are fakes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { componentHtml } from './helpers/component.ts';

const auth = vi.hoisted(() => ({
  sonarApiUrl: 'https://sonar.dev.umccr.org/api/v1' as string | null,
  token: 'token-1' as string | null,
}));

vi.mock('../src/scripts/chat/auth.ts', () => ({
  loadAuth: async () => ({ sonarApiUrl: auth.sonarApiUrl, getIdToken: async () => auth.token }),
  signInHref: () => '/_auth/?rd=%2Fplatform%2F',
}));

const { SESSION_KEY } = await import('../src/scripts/chat/panel.ts');
const { startChat } = await import('../src/scripts/chat/bus.ts');

const CONVERSATION = `c_${'1'.repeat(32)}`;
const EXCHANGE = `x_${'2'.repeat(32)}`;

interface Call {
  url: string;
  method: string;
  body: Record<string, unknown> | undefined;
}

let calls: Call[];
let replies: Response[];

const sse = (...events: [string, unknown][]) =>
  new Response(events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const answer = (text: string) =>
  sse(
    ['meta', { exchangeId: EXCHANGE, conversationId: CONVERSATION }],
    ['delta', { text }],
    ['citations', [{ ref: 1, id: 'platform:runbook', title: 'Runbook', url: 'https://docs.umccr.org/platform/runbook/', site: 'platform', snippet: 'Releases.', score: 1 }]],
    ['done', { costUsd: 0.01 }],
  );

/** The panel, as a page has it, with `saved` from the last page; resolves once it has settled. */
async function mount(saved?: object): Promise<HTMLElement> {
  if (saved) sessionStorage.setItem(SESSION_KEY, JSON.stringify(saved));
  const holder = document.createElement('div');
  holder.innerHTML = componentHtml('Chat', { 'site.slug': 'platform', 'site.title': 'UMCCR Docs Platform' });
  document.body.append(holder);
  await settle();
  return holder.querySelector('umccr-chat')!;
}

/** Lets the panel's promises and timers run out. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

const q = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const texts = (selector: string) => [...document.querySelectorAll(selector)].map((node) => node.textContent?.trim());

async function ask(text: string) {
  q<HTMLTextAreaElement>('[data-chat-question]').value = text;
  q<HTMLFormElement>('[data-chat-form]').dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
}

beforeEach(() => {
  calls = [];
  replies = [];
  auth.sonarApiUrl = 'https://sonar.dev.umccr.org/api/v1';
  auth.token = 'token-1';
  sessionStorage.clear();
  document.body.replaceChildren();
  document.documentElement.className = '';
  // Answers show at once, without the reveal.
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) => ({ matches: query.includes('reduce'), media: query }) as MediaQueryList,
  );
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    return replies.shift() ?? json({ error: { code: 'internal', message: 'No reply set up.' } }, 500);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the chat panel', () => {
  it('opens from the launcher, asks about this site, and shows the answer as elements', async () => {
    await mount();
    q<HTMLButtonElement>('[data-chat-launcher]').click();
    await settle();
    expect(q('[data-chat-panel]').hidden).toBe(false);
    expect(document.documentElement.classList.contains('umccr-chat-open')).toBe(true);

    replies.push(answer('Releases are **tagged** [1].\n\n<script>alert(1)</script>'));
    await ask('How is a release made?');

    expect(calls).toEqual([
      {
        url: 'https://sonar.dev.umccr.org/api/v1/chat',
        method: 'POST',
        body: { query: 'How is a release made?', mode: 'ask', sites: ['platform'] },
      },
    ]);
    expect(texts('.umccr-chat__query')).toEqual(['How is a release made?']);
    const shown = q('.umccr-chat__answer');
    expect(shown.querySelector('strong')?.textContent).toBe('tagged');
    expect(shown.querySelector('script')).toBeNull();
    expect(shown.textContent).toContain('<script>alert(1)</script>');
    // The marker and the source link to the page on this host.
    const marker = shown.querySelector<HTMLAnchorElement>('.umccr-chat__cite a')!;
    expect(marker.textContent).toBe('[1]');
    expect(new URL(marker.href).pathname).toBe('/platform/runbook/');
    expect(texts('.umccr-chat__source > a')).toEqual(['Runbook']);
    expect(document.querySelectorAll('.umccr-chat__feedback button[aria-label="Helpful"]')).toHaveLength(1);
    // The conversation is kept for a follow-up, and for the next page.
    expect(JSON.parse(sessionStorage.getItem(SESSION_KEY)!)).toEqual({ open: true, conversationId: CONVERSATION });
    expect(q<HTMLTextAreaElement>('[data-chat-question]').placeholder).toBe('Ask a follow-up…');

    replies.push(answer('Yes.'));
    await ask('And a hotfix?');
    expect(calls[1]!.body).toEqual({ query: 'And a hotfix?', mode: 'ask', sites: ['platform'], conversationId: CONVERSATION });
  });

  it('records a rating', async () => {
    await mount();
    q<HTMLButtonElement>('[data-chat-launcher]').click();
    await settle();
    replies.push(answer('Done.'), new Response(null, { status: 204 }));
    await ask('Anything?');
    q<HTMLButtonElement>('.umccr-chat__feedback button[aria-label="Not helpful"]').click();
    await settle();
    expect(calls[1]).toEqual({
      url: 'https://sonar.dev.umccr.org/api/v1/feedback',
      method: 'POST',
      body: { exchangeId: EXCHANGE, rating: 'down' },
    });
    expect(q('.umccr-chat__feedback-label').textContent).toBe('Thanks for the feedback.');
  });

  it('shows the conversation again on the next page, open as it was, from OrcaSonar’s history', async () => {
    replies.push(
      json({
        conversationId: CONVERSATION,
        exchanges: [
          {
            exchangeId: EXCHANGE,
            at: '2026-12-04T01:00:00Z',
            question: 'Where are the keys?',
            answer: 'In *SSM* [1].',
            citations: [{ ref: 1, id: 'platform:runbook', url: 'https://docs.umccr.org/platform/runbook/', score: 1 }],
          },
        ],
      }),
    );
    await mount({ open: true, conversationId: CONVERSATION });
    expect(calls).toEqual([
      { url: `https://sonar.dev.umccr.org/api/v1/chat/history/${CONVERSATION}`, method: 'GET', body: undefined },
    ]);
    expect(q('[data-chat-panel]').hidden).toBe(false);
    expect(texts('.umccr-chat__query')).toEqual(['Where are the keys?']);
    expect(q('.umccr-chat__answer em').textContent).toBe('SSM');
    expect(document.querySelector('[data-chat-empty]')).toBeNull();
    // The page keeps the reader's focus.
    expect(document.activeElement).not.toBe(q('[data-chat-question]'));
  });

  it('starts afresh when history no longer has the conversation', async () => {
    replies.push(json({ error: { code: 'not-found', message: 'Gone.' } }, 404));
    await mount({ open: true, conversationId: CONVERSATION });
    expect(JSON.parse(sessionStorage.getItem(SESSION_KEY)!)).toEqual({ open: true });
    expect(texts('[data-chat-empty]')).toHaveLength(1);
    expect(q<HTMLTextAreaElement>('[data-chat-question]').placeholder).toBe('Ask a question…');
  });

  it('searches every site when handed a question by search or the catalogue', async () => {
    await mount();
    replies.push(
      json({
        results: [
          { id: 'orcasonar:design', title: 'Design', url: 'https://docs.umccr.org/orcasonar/design/', site: 'orcasonar', snippet: 'How it works.', score: 0.9 },
          { id: 'x', title: 'Elsewhere', url: 'https://example.org/x/', site: 'x', snippet: '', score: 0.5 },
        ],
      }),
    );
    startChat({ text: 'guardrail', mode: 'search', allSites: true });
    await settle();
    expect(calls[0]).toEqual({
      url: 'https://sonar.dev.umccr.org/api/v1/search',
      method: 'POST',
      body: { query: 'guardrail', topK: 8 },
    });
    // Only docs pages are shown.
    expect(texts('.umccr-chat__source > a')).toEqual(['Design']);
    expect(texts('.umccr-chat__source-site')).toEqual(['orcasonar']);
    expect(q('[data-mode="search"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('asks a reader whose sign-in has ended to sign in again', async () => {
    auth.token = null;
    await mount();
    q<HTMLButtonElement>('[data-chat-launcher]').click();
    await settle();
    await ask('Anything?');
    expect(calls).toEqual([]);
    expect(q<HTMLAnchorElement>('.umccr-chat__error a').getAttribute('href')).toBe('/_auth/?rd=%2Fplatform%2F');
  });

  it('says so where chat is not set up', async () => {
    auth.sonarApiUrl = null;
    await mount();
    q<HTMLButtonElement>('[data-chat-launcher]').click();
    await settle();
    expect(texts('.umccr-chat__empty')).toEqual(['Chat is not available on this site yet.']);
    expect(q<HTMLButtonElement>('[data-chat-send]').disabled).toBe(true);
  });

  it('opens and closes with Ctrl+I, and closes with Escape', async () => {
    await mount();
    const panel = q('[data-chat-panel]');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', ctrlKey: true, bubbles: true }));
    await settle();
    expect(panel.hidden).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', ctrlKey: true, bubbles: true }));
    expect(panel.hidden).toBe(true);
    q<HTMLButtonElement>('[data-chat-launcher]').click();
    await settle();
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.hidden).toBe(true);
    expect(JSON.parse(sessionStorage.getItem(SESSION_KEY)!)).toEqual({ open: false });
  });
});
