/**
 * The chat panel (src/components/Chat.astro): asks OrcaSonar, UMCCR's documentation search and answer service, about
 * this site or every site. The launcher in the corner, or ⌘I or Ctrl+I, opens and closes it; search's rows and the
 * catalogue's question box open it with a question (bus.ts).
 *
 * On first open it loads docs-platform's sign-in helper (auth.ts): OrcaSonar checks the reader's Cognito ID token, not
 * the docs session cookie. Answers are Markdown, which the panel builds into elements itself, and titles and snippets
 * are text: nothing OrcaSonar returns is ever parsed as HTML.
 *
 * Every page loads in full, so the panel keeps whether it is open and the conversation's id in sessionStorage, and on
 * the next page shows the conversation again from OrcaSonar's history.
 */
import {
  CONVERSATION_ID,
  Sonar,
  chatEvents,
  type ChatRequest,
  type Citation,
  type HistoryExchange,
} from '../../lib/orcasonar/client.ts';
import { following, answerView, watchdog } from './answer.ts';
import { loadAuth, signInHref } from './auth.ts';
import { CHAT_START, modeSwitch, type ChatMode, type ChatStart } from './bus.ts';
import { element, icon, iconButton, link } from './dom.ts';
import { byRef, renderAnswer, renderSources } from './render.ts';

// An answer that sends nothing for this long has stalled, and a search that takes this long will not answer: the
// panel stops waiting, so the reader can ask again. OrcaSonar sends text every few seconds while it answers.
const ANSWER_STALL_MS = 90_000;
const SEARCH_TIMEOUT_MS = 45_000;

const UNAVAILABLE = 'Chat is unavailable right now. Try again shortly.';

/** What the panel keeps for the next page, in sessionStorage: this tab only, gone when it closes. */
export const SESSION_KEY = 'umccr-chat';

interface Saved {
  open?: boolean;
  conversationId?: string;
}

function readSaved(): Saved {
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(SESSION_KEY) ?? '{}');
    return saved !== null && typeof saved === 'object' ? (saved as Saved) : {};
  } catch {
    return {};
  }
}

function save(change: Saved): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ ...readSaved(), ...change }));
  } catch {
    // Storage unavailable: the panel works, but forgets at the next page.
  }
}

function signInAgain(): HTMLElement {
  const message = element('p', 'umccr-chat__error', 'Your sign-in has expired. ');
  message.append(link('Sign in again', signInHref()));
  return message;
}

/** OrcaSonar's refusal, with its own message when it gave one. */
function failure(refusal: { status: number; message: string }): HTMLElement {
  const fallback = refusal.status === 429 ? 'Too many questions at once. Wait a moment, then try again.' : UNAVAILABLE;
  return element('p', 'umccr-chat__error', refusal.message || fallback);
}

export class UmccrChat extends HTMLElement {
  // Its parts, from Chat.astro's markup (data-chat-*), found once it is on the page.
  #launcher!: HTMLButtonElement;
  #panel!: HTMLElement;
  #log!: HTMLElement;
  #empty!: HTMLElement;
  #form!: HTMLFormElement;
  #question!: HTMLTextAreaElement;
  #send!: HTMLButtonElement;
  #restart!: HTMLButtonElement;
  #close!: HTMLButtonElement;
  #scope!: HTMLInputElement;
  #modes!: { set(mode: ChatMode): void };
  #connected = false;

  #mode: ChatMode = 'ask';
  #sonar: Sonar | null = null;
  #starting: Promise<Sonar | null> | undefined;
  #restoring: Promise<void> | undefined;
  #conversationId: string | null = null;
  #busy = false;
  #unavailable = false;

  #part<T extends HTMLElement>(name: string): T {
    return this.querySelector<T>(`[data-chat-${name}]`)!;
  }

  connectedCallback() {
    if (this.#connected) return;
    this.#connected = true;
    this.#launcher = this.#part('launcher');
    this.#panel = this.#part('panel');
    this.#log = this.#part('log');
    this.#empty = this.#part('empty');
    this.#form = this.#part('form');
    this.#question = this.#part('question');
    this.#send = this.#part('send');
    this.#restart = this.#part('restart');
    this.#close = this.#part('close');
    this.#scope = this.#part('scope');
    this.#modes = modeSwitch(this.#part('modes'), (mode) => {
      this.#mode = mode;
      this.#placeholder();
    });
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) {
      this.#part('key').textContent = '⌘I';
      this.#launcher.setAttribute('aria-keyshortcuts', 'Meta+I');
    }
    this.#launcher.addEventListener('click', () => void this.#open(true));
    this.#close.addEventListener('click', () => {
      this.#hide();
      this.#launcher.focus();
    });
    this.#restart.addEventListener('click', () => {
      this.#forget();
      this.#log.replaceChildren(this.#empty);
      this.#question.focus();
    });
    this.#panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        this.#hide();
        this.#launcher.focus();
      }
    });
    // The document's events reach this panel only while it is on the page.
    document.addEventListener('keydown', (event) => {
      if (!this.isConnected) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'i') {
        event.preventDefault();
        if (this.#panel.hidden) {
          void this.#open(true);
        } else {
          this.#hide();
          this.#launcher.focus();
        }
      }
    });
    this.#question.addEventListener('input', () => this.#fit());
    // Enter sends; Shift+Enter starts a new line.
    this.#question.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        void this.#submit(this.#question.value.trim());
      }
    });
    this.#form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.#submit(this.#question.value.trim());
    });
    document.addEventListener(CHAT_START, (event) => {
      if (this.isConnected) void this.start((event as CustomEvent<ChatStart>).detail);
    });

    const saved = readSaved();
    if (saved.conversationId && CONVERSATION_ID.test(saved.conversationId)) {
      this.#conversationId = saved.conversationId;
    }
    this.#placeholder();
    // Open on the last page: open here too, without taking the reader's focus from the page.
    if (saved.open) void this.#open(false);
  }

  /** Opens the panel and asks, or searches, `text`: across every site when allSites is true. */
  async start({ text, mode, allSites }: ChatStart): Promise<void> {
    this.#modes.set(mode);
    if (allSites) this.#scope.checked = false;
    const sonar = await this.#open(true);
    if (sonar && !this.#busy) {
      await this.#submit(text);
    } else {
      this.#question.value = text;
      this.#fit();
    }
  }

  /** Opens the panel; resolves to OrcaSonar once chat can be used, after the saved conversation is back. */
  async #open(focus: boolean): Promise<Sonar | null> {
    this.#panel.hidden = false;
    document.documentElement.classList.add('umccr-chat-open');
    this.#launcher.setAttribute('aria-expanded', 'true');
    save({ open: true });
    if (focus) this.#question.focus();
    const sonar = await this.#ready();
    if (sonar) await (this.#restoring ??= this.#restore(sonar));
    return sonar;
  }

  #hide() {
    this.#panel.hidden = true;
    document.documentElement.classList.remove('umccr-chat-open');
    this.#launcher.setAttribute('aria-expanded', 'false');
    save({ open: false });
  }

  /** The sign-in helper, loaded once; null when chat cannot be used here. */
  #ready(): Promise<Sonar | null> {
    this.#starting ??= loadAuth().then(
      (auth) => {
        if (!auth.sonarApiUrl) {
          this.#stop('Chat is not available on this site yet.');
          return null;
        }
        this.#sonar = new Sonar(auth);
        if (this.#unavailable) {
          this.#unavailable = false;
          this.#log.replaceChildren(this.#empty);
          this.#setBusy(this.#busy);
        }
        return this.#sonar;
      },
      () => {
        // The next open tries again.
        this.#starting = undefined;
        this.#stop('Chat could not start. Reload the page to try again.');
        return null;
      },
    );
    return this.#starting;
  }

  #stop(message: string) {
    this.#unavailable = true;
    this.#log.replaceChildren(element('p', 'umccr-chat__empty', message));
    this.#setBusy(this.#busy);
  }

  /** The conversation from the last page, from OrcaSonar's history. */
  async #restore(sonar: Sonar): Promise<void> {
    const conversationId = this.#conversationId;
    if (!conversationId) return;
    this.#setBusy(true);
    const status = element('p', 'umccr-chat__pending', 'Loading the conversation…');
    this.#empty.replaceWith(status);
    try {
      const reply = await sonar.conversation(conversationId);
      status.replaceWith(this.#empty);
      if (reply.kind === 'ok' && reply.value.exchanges.length > 0) {
        for (const exchange of reply.value.exchanges) this.#showExchange(sonar, exchange);
        this.#log.scrollTop = this.#log.scrollHeight;
      } else if (reply.kind === 'signed-out') {
        this.#log.append(signInAgain());
      } else {
        // Gone from history after 30 days, or not this reader's: start afresh.
        this.#forget();
      }
    } catch {
      // OrcaSonar out of reach: the id stays, so a follow-up still continues the conversation.
      status.replaceWith(this.#empty);
    }
    this.#setBusy(false);
  }

  #showExchange(sonar: Sonar, exchange: HistoryExchange) {
    const turn = this.#turn(exchange.question);
    const answer = element('div', 'umccr-chat__answer');
    renderAnswer(answer, exchange.answer, byRef(exchange.citations));
    turn.append(answer);
    renderSources(turn, exchange.citations, true);
    this.#feedback(turn, sonar, exchange.exchangeId, answer);
  }

  /** A new turn in the log, with the reader's question. */
  #turn(question: string): HTMLElement {
    this.#empty.remove();
    const turn = element('div', 'umccr-chat__turn');
    turn.append(element('p', 'umccr-chat__query', question));
    this.#log.append(turn);
    return turn;
  }

  async #submit(text: string): Promise<void> {
    const sonar = this.#sonar;
    if (!text || this.#busy || !sonar) return;
    const turn = this.#turn(text);
    // The new question comes into view; from then on the log follows the answer only while the reader is at its end.
    this.#log.scrollTop = this.#log.scrollHeight;
    this.#question.value = '';
    this.#fit();
    this.#setBusy(true);
    try {
      await (this.#mode === 'search' ? this.#search(sonar, text, turn) : this.#ask(sonar, text, turn));
    } catch {
      following(this.#log, () => turn.append(element('p', 'umccr-chat__error', UNAVAILABLE)));
    }
    this.#setBusy(false);
    this.#placeholder();
  }

  async #ask(sonar: Sonar, query: string, turn: HTMLElement): Promise<void> {
    const view = answerView(turn, this.#log);
    // What follows the answer once it is all on screen: its sources and feedback, or an error.
    let ending: (() => void) | null = null;
    let sources: Citation[] = [];
    const sites = this.#sites();
    const request: ChatRequest = {
      query,
      mode: 'ask',
      ...(sites ? { sites } : {}),
      ...(this.#conversationId ? { conversationId: this.#conversationId } : {}),
    };
    // Every chunk that arrives restarts the watch, so only an answer that has stalled is cut off.
    const controller = new AbortController();
    const stall = watchdog(controller, ANSWER_STALL_MS);
    /** An ending that keeps what arrived, with its sources, and says why the answer stopped. */
    const stopped = (message: string) => () => {
      renderSources(turn, sources, true);
      turn.append(element('p', 'umccr-chat__error', message));
    };

    try {
      const reply = await sonar.chat(request, controller.signal);
      if (reply.kind === 'signed-out') {
        ending = () => turn.append(signInAgain());
      } else if (reply.kind === 'refused') {
        const message = failure(reply);
        ending = () => turn.append(message);
      } else {
        let exchangeId: string | null = null;
        // An error or done event ends the answer, and reading stops there.
        await chatEvents(
          reply.value,
          (event) => {
            if (event.event === 'meta') {
              exchangeId = event.data.exchangeId;
              this.#remember(event.data.conversationId);
            } else if (event.event === 'delta') {
              view.add(typeof event.data.text === 'string' ? event.data.text : '');
            } else if (event.event === 'citations') {
              sources = Array.isArray(event.data) ? event.data : [];
              view.cite(sources);
            } else if (event.event === 'error') {
              ending = stopped(event.data.message || 'The answer stopped early.');
            } else {
              ending = () => {
                renderSources(turn, sources, true);
                this.#feedback(turn, sonar, exchangeId, view.element);
              };
            }
            return ending !== null;
          },
          stall.kick,
        );
        // The stream closed with neither done nor error, as when the connection drops: keep what arrived, and say so.
        ending ??= stopped('The answer stopped early.');
      }
    } catch (error) {
      stall.stop();
      if (!controller.signal.aborted) {
        await view.finish(null);
        throw error;
      }
      ending = stopped('The answer stalled, so the panel stopped waiting. Try asking again.');
    }
    stall.stop();
    // However the request ends, the answer finishes showing first.
    await view.finish(ending);
  }

  async #search(sonar: Sonar, query: string, turn: HTMLElement): Promise<void> {
    const status = element('p', 'umccr-chat__pending', 'Searching the documentation…');
    turn.append(status);
    const show = (change: () => void) =>
      following(this.#log, () => {
        status.remove();
        change();
      });
    const controller = new AbortController();
    const timeout = watchdog(controller, SEARCH_TIMEOUT_MS);
    const sites = this.#sites();
    try {
      const reply = await sonar.search({ query, topK: 8, ...(sites ? { sites } : {}) }, controller.signal);
      if (reply.kind === 'signed-out') {
        show(() => turn.append(signInAgain()));
      } else if (reply.kind === 'refused') {
        show(() => turn.append(failure(reply)));
      } else if (reply.value.results.length === 0) {
        show(() => turn.append(element('p', '', 'Nothing in the documentation matched.')));
      } else {
        show(() => renderSources(turn, reply.value.results, false));
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        show(() => undefined);
        throw error;
      }
      show(() => turn.append(element('p', 'umccr-chat__error', 'Search took too long. Try again.')));
    } finally {
      timeout.stop();
    }
  }

  /** Under a finished answer: ratings, when OrcaSonar can record them, and a button that copies the answer. */
  #feedback(turn: HTMLElement, sonar: Sonar, exchangeId: string | null, answer: HTMLElement) {
    const row = element('div', 'umccr-chat__feedback');
    const label = element('span', 'umccr-chat__feedback-label', exchangeId ? 'Was this helpful?' : '');
    row.append(label);
    if (exchangeId) {
      const ratings = (['up', 'down'] as const).map((rating) => {
        const button = iconButton(rating === 'up' ? 'thumbsUp' : 'thumbsDown', rating === 'up' ? 'Helpful' : 'Not helpful');
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => {
          for (const other of ratings) other.disabled = true;
          button.setAttribute('aria-pressed', 'true');
          label.textContent = 'Thanks for the feedback.';
          sonar.feedback({ exchangeId, rating }).catch(() => undefined);
        });
        return button;
      });
      row.append(...ratings, element('span', 'umccr-chat__feedback-divider'));
    }
    if (navigator.clipboard) {
      const copy = iconButton('copy', 'Copy the answer');
      copy.addEventListener('click', () => {
        navigator.clipboard.writeText(answer.innerText).then(
          () => {
            copy.replaceChildren(icon('check'));
            copy.setAttribute('aria-label', 'Copied');
            window.setTimeout(() => {
              copy.replaceChildren(icon('copy'));
              copy.setAttribute('aria-label', 'Copy the answer');
            }, 2000);
          },
          () => undefined,
        );
      });
      row.append(copy);
    }
    turn.append(row);
  }

  /** The conversation an answer belongs to, kept for follow-ups and the next page. */
  #remember(conversationId: unknown) {
    if (typeof conversationId !== 'string' || !CONVERSATION_ID.test(conversationId)) return;
    this.#conversationId = conversationId;
    save({ conversationId });
  }

  #forget() {
    this.#conversationId = null;
    save({ conversationId: undefined });
    this.#placeholder();
  }

  #sites(): string[] | undefined {
    const slug = this.dataset.slug;
    return this.#scope.checked && slug ? [slug] : undefined;
  }

  #setBusy(busy: boolean) {
    this.#busy = busy;
    this.#send.disabled = busy || this.#unavailable;
    this.#restart.disabled = busy;
  }

  #placeholder() {
    if (this.#mode === 'search') this.#question.placeholder = 'Search the documentation…';
    else this.#question.placeholder = this.#conversationId ? 'Ask a follow-up…' : 'Ask a question…';
  }

  /** The question box grows with its text, up to the height the stylesheet allows. */
  #fit() {
    this.#question.style.height = 'auto';
    this.#question.style.height = `${this.#question.scrollHeight}px`;
  }
}

if (!customElements.get('umccr-chat')) customElements.define('umccr-chat', UmccrChat);
