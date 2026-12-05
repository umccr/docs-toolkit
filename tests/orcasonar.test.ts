// The OrcaSonar client: its types against the pinned openapi.yaml, the reader's token, and OrcaSonar's replies.
import { readFileSync } from 'node:fs';

import openapiTS, { astToString, COMMENT_HEADER } from 'openapi-typescript';
import { describe, expect, it } from 'vitest';

import { Sonar, chatEvents, type ChatEvent, type DocsAuth } from '../src/lib/orcasonar/client.ts';

const CONVERSATION = `c_${'a'.repeat(32)}`;

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A fake fetch that answers each call with the next response, and records what was sent. */
function fakeFetch(...responses: Response[]) {
  const sent: Sent[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers: init?.headers as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
    });
    const response = responses.shift();
    if (!response) throw new Error('no more responses');
    return response;
  }) as typeof fetch;
  return { fetcher, sent };
}

/** The sign-in helper, handing out `tokens` in turn and recording each forceRefresh. */
function fakeAuth(...tokens: (string | null)[]): DocsAuth & { refreshes: boolean[] } {
  const refreshes: boolean[] = [];
  return {
    sonarApiUrl: 'https://sonar.dev.umccr.org/api/v1/',
    refreshes,
    getIdToken: async (options) => {
      refreshes.push(Boolean(options?.forceRefresh));
      return tokens.length > 1 ? tokens.shift()! : tokens[0]!;
    },
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('the OrcaSonar types', () => {
  it('are what openapi-typescript writes from the pinned openapi.yaml (pnpm sonar-types)', async () => {
    const ast = await openapiTS(new URL('../src/lib/orcasonar/openapi.yaml', import.meta.url));
    const saved = readFileSync(new URL('../src/lib/orcasonar/schema.d.ts', import.meta.url), 'utf8');
    expect(COMMENT_HEADER + astToString(ast)).toBe(saved);
  });
});

describe('Sonar', () => {
  it('sends the reader’s ID token, not the docs cookie, to the API under its base URL', async () => {
    const { fetcher, sent } = fakeFetch(json({ results: [] }));
    const reply = await new Sonar(fakeAuth('token-1'), fetcher).search({ query: 'release', topK: 8, sites: ['platform'] });
    expect(reply).toEqual({ kind: 'ok', value: { results: [] } });
    expect(sent).toEqual([
      {
        url: 'https://sonar.dev.umccr.org/api/v1/search',
        method: 'POST',
        headers: { Authorization: 'Bearer token-1', Accept: 'application/json', 'Content-Type': 'application/json' },
        body: { query: 'release', topK: 8, sites: ['platform'] },
      },
    ]);
  });

  it('asks for a new token once when OrcaSonar refuses one, then gives up as signed out', async () => {
    const auth = fakeAuth('old', 'new');
    const { fetcher, sent } = fakeFetch(json({}, 401), json({ results: [] }));
    expect((await new Sonar(auth, fetcher).search({ query: 'x', topK: 8 })).kind).toBe('ok');
    expect(auth.refreshes).toEqual([false, true]);
    expect(sent.map((call) => call.headers.Authorization)).toEqual(['Bearer old', 'Bearer new']);

    const twice = fakeFetch(json({}, 401), json({}, 401));
    expect(await new Sonar(fakeAuth('t'), twice.fetcher).search({ query: 'x', topK: 8 })).toEqual({ kind: 'signed-out' });
  });

  it('calls nothing for a reader with no Cognito session', async () => {
    const { fetcher, sent } = fakeFetch();
    expect(await new Sonar(fakeAuth(null), fetcher).feedback({ exchangeId: 'x_1', rating: 'up' })).toEqual({
      kind: 'signed-out',
    });
    expect(sent).toEqual([]);
  });

  it('passes on OrcaSonar’s message when it refuses', async () => {
    const { fetcher } = fakeFetch(json({ error: { code: 'throttled', message: 'Slow down.' } }, 429), new Response('', { status: 503 }));
    const sonar = new Sonar(fakeAuth('t'), fetcher);
    expect(await sonar.search({ query: 'x', topK: 8 })).toEqual({ kind: 'refused', status: 429, message: 'Slow down.' });
    expect(await sonar.search({ query: 'x', topK: 8 })).toEqual({ kind: 'refused', status: 503, message: '' });
  });

  it('reads a conversation from history, and never sends an id OrcaSonar would not have made', async () => {
    const conversation = { conversationId: CONVERSATION, exchanges: [] };
    const { fetcher, sent } = fakeFetch(json(conversation));
    const sonar = new Sonar(fakeAuth('t'), fetcher);
    expect(await sonar.conversation(CONVERSATION)).toEqual({ kind: 'ok', value: conversation });
    expect(sent[0]).toMatchObject({ url: `https://sonar.dev.umccr.org/api/v1/chat/history/${CONVERSATION}`, method: 'GET' });
    expect(sent[0]!.headers['Content-Type']).toBeUndefined();
    expect((await sonar.conversation('../audit/usage')).kind).toBe('refused');
    expect(sent).toHaveLength(1);
  });

  it('needs an API URL', () => {
    expect(() => new Sonar({ sonarApiUrl: null, getIdToken: async () => 't' })).toThrow(/not set up/);
  });
});

describe('chatEvents', () => {
  it('passes on OrcaSonar’s events only, and stops where the handler says', async () => {
    const body = [
      'event: meta\ndata: {"exchangeId":"x_1","conversationId":"c_1"}',
      'event: ping\ndata: {}',
      'event: delta\ndata: {"text":"Hi"}',
      'event: delta\ndata: not json',
      'event: done\ndata: {"costUsd":0.01}',
      'event: delta\ndata: {"text":"late"}',
    ].join('\n\n');
    const events: ChatEvent[] = [];
    await chatEvents(new Response(`${body}\n\n`), (event) => {
      events.push(event);
      return event.event === 'done';
    });
    expect(events.map((event) => event.event)).toEqual(['meta', 'delta', 'done']);
  });
});
