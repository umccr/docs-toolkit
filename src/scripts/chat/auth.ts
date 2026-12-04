/**
 * docs-platform's sign-in helper, loaded the first time the chat panel opens: /_auth/env.js (the stage's settings),
 * then /_auth/token.js, which holds the platform's Amplify code and sets `window.umccrDocsAuth`. Only readers who use
 * chat download Amplify. Both are files on this origin, which the pages' Content Security Policy allows.
 */
import type { DocsAuth } from '../../lib/orcasonar/client.ts';

declare global {
  interface Window {
    umccrDocsAuth?: DocsAuth;
  }
}

export const AUTH_SCRIPTS = ['/_auth/env.js', '/_auth/token.js'] as const;

let loading: Promise<DocsAuth> | undefined;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.append(script);
  });
}

/** The helper, loaded once; a failure lets the next call try again. */
export function loadAuth(): Promise<DocsAuth> {
  loading ??= (async () => {
    for (const src of AUTH_SCRIPTS) await loadScript(src);
    if (!window.umccrDocsAuth) throw new Error('The sign-in helper did not load');
    return window.umccrDocsAuth;
  })();
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
}

/** The address of the sign-in page, which brings the reader back to this page. */
export function signInHref(here: Location = window.location): string {
  return `/_auth/?rd=${encodeURIComponent(here.pathname)}`;
}
