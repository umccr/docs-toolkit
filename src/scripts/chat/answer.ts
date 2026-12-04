/**
 * Showing an answer as it is written. OrcaSonar's guardrail checks an answer about 1,000 characters at a time before
 * releasing it, so text arrives in bursts, a short answer often all at once. Each burst is shown at a steady pace
 * instead: over about a second, and never slower than REVEAL_MIN_PER_MS characters a millisecond.
 */
import { element } from './dom.ts';
import { closeOpenMarks, markdownTree } from './markdown.ts';
import { buildMarkdown, byRef, type SourceView } from './render.ts';

const REVEAL_MS = 1000;
const REVEAL_MIN_PER_MS = 0.12;
// Until the first words come, the status changes from searching to writing after this long.
const WRITING_AFTER_MS = 2000;

export interface AnswerView {
  /** The answer's own element. */
  element: HTMLElement;
  /** More of the answer. */
  add(text: string): void;
  /** The sources, once they arrive: the markers in the answer link to them. */
  cite(sources: readonly SourceView[]): void;
  /** The stream has ended: resolves once everything received is on screen and `then` has run. */
  finish(then: (() => void) | null): Promise<void>;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Runs change, then keeps the log scrolled to its end if it was there: a reader who scrolled up stays put. */
export function following(log: HTMLElement, change: () => void): void {
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  change();
  if (atEnd) log.scrollTop = log.scrollHeight;
}

/** Aborts `controller` once `ms` pass without a call to kick(); stop() ends the watch. */
export function watchdog(controller: AbortController, ms: number): { kick(): void; stop(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const kick = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), ms);
  };
  kick();
  return { kick, stop: () => clearTimeout(timer) };
}

/** An answer in `container`, shown as it arrives, with `log` the panel's scrolling list. */
export function answerView(container: HTMLElement, log: HTMLElement): AnswerView {
  const view = element('div', 'umccr-chat__answer');
  const status = element('p', 'umccr-chat__pending', 'Searching the documentation…');
  view.setAttribute('aria-busy', 'true');
  view.append(status);
  container.append(view);
  const writing = window.setTimeout(() => {
    status.textContent = 'Writing the answer…';
  }, WRITING_AFTER_MS);

  let text = '';
  let shown = 0;
  let drawn = 0;
  let rate = REVEAL_MIN_PER_MS;
  let citations: Map<number, SourceView> | null = null;
  let finished = false;
  let frame = 0;
  let last = 0;
  const waiting: (() => void)[] = [];

  const draw = (force: boolean) => {
    const count = Math.floor(shown);
    if (count === drawn && !force) return;
    drawn = count;
    const partial = text.slice(0, count);
    following(log, () => {
      view.replaceChildren();
      const complete = count >= text.length && finished;
      buildMarkdown(view, markdownTree(complete ? partial : closeOpenMarks(partial)), citations);
    });
  };

  const settle = () => {
    if (!finished || shown < text.length) return;
    window.clearTimeout(writing);
    view.setAttribute('aria-busy', 'false');
    draw(true);
    for (const callback of waiting.splice(0)) callback();
  };

  const step = (now: number) => {
    frame = 0;
    shown = Math.min(text.length, shown + rate * (last ? Math.min(now - last, 100) : 16));
    last = now;
    draw(false);
    if (shown < text.length) {
      frame = window.requestAnimationFrame(step);
    } else {
      last = 0;
      settle();
    }
  };

  return {
    element: view,
    add(more) {
      if (!more) return;
      text += more;
      window.clearTimeout(writing);
      if (prefersReducedMotion() || document.hidden) {
        shown = text.length;
        draw(false);
        return;
      }
      rate = Math.max(REVEAL_MIN_PER_MS, (text.length - shown) / REVEAL_MS);
      if (!frame) frame = window.requestAnimationFrame(step);
    },
    cite(sources) {
      citations = byRef(sources);
      if (drawn > 0) draw(true);
    },
    finish(then) {
      finished = true;
      return new Promise((resolve) => {
        waiting.push(() => {
          following(log, () => then?.());
          resolve();
        });
        if (!frame) settle();
      });
    },
  };
}
