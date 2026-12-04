/**
 * The account menu (src/components/Account.astro): who is signed in, read from the ID token Amplify stored at sign-in,
 * under the same CognitoIdentityServiceProvider.* keys the portal apps use. Display only: the edge enforces the
 * session, and nothing here is sent anywhere.
 */

const COGNITO_PREFIX = 'CognitoIdentityServiceProvider.';
const LAST_USER = '.LastAuthUser';

export interface SignedInUser {
  name: string;
  email: string;
}

/** The claims of a JWT, without checking it: the edge has already. */
function claimsOf(token: string): Record<string, unknown> {
  const payload = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(window.atob(payload), (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}

/** The reader Amplify last signed in, or null. */
export function signedInUser(storage: Storage = window.localStorage): SignedInUser | null {
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key?.startsWith(COGNITO_PREFIX) || !key.endsWith(LAST_USER)) continue;
      const client = key.slice(0, -'LastAuthUser'.length);
      const username = storage.getItem(key);
      const token = username ? storage.getItem(`${client}${username}.idToken`) : null;
      if (!token) continue;
      const claims = claimsOf(token);
      const text = (value: unknown) => (typeof value === 'string' ? value : '');
      const email = text(claims.email);
      const name =
        text(claims.name) ||
        [text(claims.given_name), text(claims.family_name)].filter(Boolean).join(' ') ||
        (email.split('@')[0] ?? '')
          .split(/[._-]+/)
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(' ');
      return { name: name || 'Signed-in user', email };
    }
  } catch {
    // Storage unavailable or a malformed token: the anonymous menu.
  }
  return null;
}

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part.charAt(0))
      .join('')
      .slice(0, 2)
      .toUpperCase() || '?'
  );
}

class UmccrAccount extends HTMLElement {
  #button!: HTMLButtonElement;
  #menu!: HTMLElement;
  #connected = false;

  connectedCallback() {
    if (this.#connected) return;
    this.#connected = true;
    this.#button = this.querySelector<HTMLButtonElement>('[data-account-button]')!;
    this.#menu = this.querySelector<HTMLElement>('[data-account-menu]')!;
    const user = signedInUser();
    if (user) {
      this.#button.textContent = initials(user.name);
      this.#button.setAttribute('aria-label', `Account: ${user.name}`);
      const identity = document.createElement('div');
      identity.className = 'umccr-account__identity';
      const name = document.createElement('strong');
      name.textContent = user.name;
      identity.append(name);
      if (user.email) {
        const email = document.createElement('span');
        email.textContent = user.email;
        identity.append(email);
      }
      this.#menu.prepend(identity);
    }
    this.#button.addEventListener('click', () => this.#show(Boolean(this.#menu.hidden)));
    document.addEventListener('click', (event) => {
      if (this.isConnected && !this.contains(event.target as Node)) this.#show(false);
    });
    this.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.#menu.hidden) {
        this.#show(false);
        this.#button.focus();
      }
    });
  }

  #show(shown: boolean) {
    this.#menu.hidden = !shown;
    this.#button.setAttribute('aria-expanded', String(shown));
  }
}

if (!customElements.get('umccr-account')) customElements.define('umccr-account', UmccrAccount);
