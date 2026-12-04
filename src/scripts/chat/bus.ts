/**
 * How search's rows and the catalogue's question box hand a question to the chat panel: an event on the document,
 * which the panel (panel.ts) listens for. Neither needs the other loaded first.
 */

export type ChatMode = 'ask' | 'search';

export interface ChatStart {
  text: string;
  mode: ChatMode;
  /** Every site, rather than the one being read. */
  allSites: boolean;
}

export const CHAT_START = 'umccr-chat:start';

/** Whether this page has the chat panel. */
export function hasChat(): boolean {
  return document.querySelector('umccr-chat') !== null;
}

/** Opens the panel and asks, or searches, `text`. */
export function startChat(start: ChatStart): void {
  document.dispatchEvent(new CustomEvent<ChatStart>(CHAT_START, { detail: start }));
}

/**
 * Ask or Search: a group of two buttons (Chat.astro has one; modeGroup builds another), Ask pressed at first.
 * onChange(mode) runs whenever the mode is set afterwards, by the reader or by set().
 */
export function modeSwitch(group: HTMLElement, onChange: (mode: ChatMode) => void): { set(mode: ChatMode): void } {
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[data-mode]')];
  const press = (mode: ChatMode) => {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  };
  const set = (mode: ChatMode) => {
    press(mode);
    onChange(mode);
  };
  for (const button of buttons) button.addEventListener('click', () => set(button.dataset.mode as ChatMode));
  return { set };
}

/** The markup of an Ask or Search group, for modeSwitch. */
export function modeGroup(): HTMLElement {
  const group = document.createElement('div');
  group.className = 'umccr-modes';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Ask or search');
  for (const [mode, label] of [
    ['ask', 'Ask'],
    ['search', 'Search'],
  ] as const) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.mode = mode;
    button.textContent = label;
    button.setAttribute('aria-pressed', String(mode === 'ask'));
    group.append(button);
  }
  return group;
}
