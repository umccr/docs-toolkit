/**
 * OrcaSonar, UMCCR's documentation search and answer service, as the chat panel uses it: answers (`POST /chat`, as an
 * event stream), search (`POST /search`), ratings (`POST /feedback`) and a conversation from history
 * (`GET /chat/history/{conversationId}`).
 *
 * The types come from openapi.yaml beside this file, a copy of OrcaSonar's own (umccr/orcasonar,
 * app/schema/openapi.yaml), as schema.d.ts: `pnpm sonar-types` writes it again after the copy changes, and a test
 * fails while the two differ. Every call carries the reader's Cognito ID token from docs-platform's sign-in helper
 * (/_auth/token.js), never the docs session cookie.
 */
import type { components, paths } from './schema';
import { readEvents } from './events.ts';

type Schemas = components['schemas'];

export type Source = Schemas['Source'];
export type Citation = Schemas['Citation'];
export type CitedSource = Schemas['CitedSource'];
export type ChatRequest = Schemas['ChatRequest'];
export type SearchRequest = Schemas['SearchRequest'];
export type FeedbackRequest = Schemas['FeedbackRequest'];
export type HistoryExchange = Schemas['HistoryExchange'];
export type SearchResponse = paths['/search']['post']['responses'][200]['content']['application/json'];
export type Conversation =
  paths['/chat/history/{conversationId}']['get']['responses'][200]['content']['application/json'];

/** An answer's events, in the order openapi.yaml gives for `POST /chat`; `error` ends the stream early. */
export type ChatEvent =
  | { event: 'meta'; data: { exchangeId: string; conversationId: string } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'citations'; data: Citation[] }
  | { event: 'done'; data: { usage?: Schemas['Usage']; costUsd?: number } }
  | { event: 'error'; data: { code?: string; message?: string } };

/** docs-platform's sign-in helper, `window.umccrDocsAuth` once /_auth/token.js has loaded (app/auth-web/src/token.ts). */
export interface DocsAuth {
  /** OrcaSonar's API for this stage, from /_auth/env.js, or null where chat is not set up. */
  readonly sonarApiUrl: string | null;
  /** The reader's ID token, or null with no Cognito session. `forceRefresh` asks Cognito for a new one. */
  getIdToken(options?: { forceRefresh?: boolean }): Promise<string | null>;
}

/** What a call came to: its value, a reader who must sign in again, or OrcaSonar's refusal with its message. */
export type Reply<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'signed-out' }
  | { kind: 'refused'; status: number; message: string };

/** A conversation's id, as OrcaSonar writes them; anything else is never sent. */
export const CONVERSATION_ID = /^c_[0-9a-f]{32}$/;

const EVENTS = new Set(['meta', 'delta', 'citations', 'done', 'error']);

/** `promise`, or a rejection as soon as `signal` aborts: Amplify's token refresh cannot be cancelled itself. */
export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('Stopped waiting'));
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject);
  });
}

/** OrcaSonar's message in an error response (`{"error": {"code", "message"}}`), or ''. */
async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as Partial<Schemas['Error']> | null;
    return typeof body?.error?.message === 'string' ? body.error.message : '';
  } catch {
    return '';
  }
}

interface Call {
  method: 'GET' | 'POST';
  body?: unknown;
  accept: string;
  signal?: AbortSignal | undefined;
}

export class Sonar {
  readonly #auth: DocsAuth;
  readonly #base: string;
  readonly #fetch: typeof fetch;

  /** `auth` must have an API URL: check `sonarApiUrl` first. */
  constructor(auth: DocsAuth, fetcher: typeof fetch = (input, init) => fetch(input, init)) {
    if (!auth.sonarApiUrl) throw new Error('OrcaSonar is not set up on this site');
    this.#auth = auth;
    this.#base = auth.sonarApiUrl.replace(/\/+$/, '');
    this.#fetch = fetcher;
  }

  /** An answer as it is written: the response, whose events chatEvents reads. */
  async chat(request: ChatRequest, signal?: AbortSignal): Promise<Reply<Response>> {
    const call = { method: 'POST', body: request, accept: 'text/event-stream', signal } as const;
    return this.#reply(await this.#send('/chat', call), async (response) => response);
  }

  /** Passages that match, without an answer. */
  async search(request: SearchRequest, signal?: AbortSignal): Promise<Reply<SearchResponse>> {
    const call = { method: 'POST', body: request, accept: 'application/json', signal } as const;
    return this.#reply(await this.#send('/search', call), (response) => response.json() as Promise<SearchResponse>);
  }

  /** A rating of an answer. */
  async feedback(request: FeedbackRequest): Promise<Reply<void>> {
    const call = { method: 'POST', body: request, accept: 'application/json' } as const;
    return this.#reply(await this.#send('/feedback', call), async () => undefined);
  }

  /** One of the reader's conversations, oldest question first, to show again after a page load. */
  async conversation(conversationId: string, signal?: AbortSignal): Promise<Reply<Conversation>> {
    if (!CONVERSATION_ID.test(conversationId)) return { kind: 'refused', status: 400, message: '' };
    const call = { method: 'GET', accept: 'application/json', signal } as const;
    const response = await this.#send(`/chat/history/${conversationId}`, call);
    return this.#reply(response, (body) => body.json() as Promise<Conversation>);
  }

  /** The call with the reader's token, asking for a new token once if OrcaSonar refuses it; null when signed out. */
  async #send(path: string, call: Call, forceRefresh = false): Promise<Response | null> {
    const pending = this.#auth.getIdToken({ forceRefresh });
    const token = await (call.signal ? untilAborted(pending, call.signal) : pending);
    if (!token) return null;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: call.accept };
    if (call.body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await this.#fetch(this.#base + path, {
      method: call.method,
      mode: 'cors',
      credentials: 'omit',
      headers,
      body: call.body === undefined ? null : JSON.stringify(call.body),
      signal: call.signal ?? null,
    });
    if (response.status === 401 && !forceRefresh) return this.#send(path, call, true);
    return response;
  }

  async #reply<T>(response: Response | null, read: (response: Response) => Promise<T>): Promise<Reply<T>> {
    // A token refused even when new: the Cognito session has ended.
    if (!response || response.status === 401) return { kind: 'signed-out' };
    if (!response.ok) return { kind: 'refused', status: response.status, message: await errorMessage(response) };
    return { kind: 'ok', value: await read(response) };
  }
}

/**
 * Reads an answer's events from `response`, calling onEvent for each of OrcaSonar's and onChunk whenever bytes arrive.
 * Reading stops at the end of the stream or at the first event for which onEvent returns true.
 */
export function chatEvents(
  response: Response,
  onEvent: (event: ChatEvent) => boolean | void,
  onChunk?: () => void,
): Promise<void> {
  return readEvents(
    response,
    (name, data) => {
      if (!EVENTS.has(name) || data === null || typeof data !== 'object') return undefined;
      return onEvent({ event: name, data } as ChatEvent);
    },
    onChunk,
  );
}
