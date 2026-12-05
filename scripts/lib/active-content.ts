/**
 * What in an HTML, SVG or XML document can run code in the reader's browser.
 *
 * The contract checks rendered pages and a site's own documents with this, Astro runs it on every page as it renders
 * it (src/markdown/rehype-active-content.ts), and `verify-site` checks the built site. It reads markup as a browser
 * could, not as the author meant it: entities are decoded, and what a browser might parse as markup (comments, CDATA
 * sections, and the content of `<style>`, `<title>` and the other raw text elements, which are markup inside SVG and
 * MathML) is read as markup too. So a finding can be a false alarm, but a script should not be missed.
 *
 * The port of active_content.py, with the same rules, messages and tests.
 */
import { Parser } from 'htmlparser2';

export const NOT_UTF8 = 'must be UTF-8 text without NUL characters: it is served, and checked, as UTF-8';

export const SCRIPT = 'a <script> element';
export const EMBED = 'an embedded frame or object';
export const HANDLER = 'an HTML event handler attribute';
export const SCRIPT_URL = 'a javascript: URL';
export const BASE = 'a <base> element';
export const STYLESHEET = 'an XML stylesheet';
export const ENTITY = 'an XML entity declaration';

const EMBEDDING = new Set(['iframe', 'frame', 'frameset', 'object', 'embed', 'applet']);
// Attributes a browser loads or follows as a URL, where a javascript: URL runs.
const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'data', 'poster', 'background', 'cite']);
// SVG animations can set any attribute of their parent, a link's href or an event handler included.
const ANIMATIONS = new Set(['animate', 'set']);
const ANIMATION_VALUES = new Set(['to', 'from', 'by', 'values']);
const SCRIPT_SCHEMES = ['javascript:', 'vbscript:'];
// Browsers drop tabs and newlines anywhere in a URL, and trim control characters and spaces around it.
const URL_NOISE = /[\x00-\x20]+/g;
const ENTITY_DECLARATION = /<!ENTITY\b/i;
// The elements htmlparser2 reads as text up to their end tag, except <script>, which is reported anyway. Their source
// is read again as markup: a browser parses <style> and <title> as markup inside SVG, as active_content.py did too.
const RAW_TEXT = new Set(['style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext']);

/** `xlink:href` -> `href`, `svg:script` -> `script`. */
function local(name: string): string {
  return name.slice(name.lastIndexOf(':') + 1);
}

/**
 * Decides whether a `<script>` element may stay, from its attributes (names in lower case, values decoded): only
 * `verify-site` passes one, for the theme's own scripts on a built page. Without it, every script is reported.
 */
export type ScriptAllowed = (attributes: Readonly<Record<string, string>>) => boolean;

function scan(text: string, scriptAllowed: ScriptAllowed | undefined): string[] {
  const found: string[] = [];
  let element = '';
  let rawTextStart: number | undefined;
  let inCdata = false;
  // Where this element's SCRIPT finding is, until its attributes say whether it may stay.
  let scriptFinding: number | undefined;

  const parser = new Parser(
    {
      onopentagname(name) {
        element = local(name);
        if (element === 'script') {
          scriptFinding = found.length;
          found.push(SCRIPT);
        } else if (EMBEDDING.has(element)) {
          found.push(EMBED);
        } else if (element === 'base') {
          found.push(BASE);
        }
      },
      onattribute(name, value) {
        const attribute = local(name);
        if (attribute.startsWith('on')) found.push(HANDLER);
        const url = value.replace(URL_NOISE, '').toLowerCase();
        const followed = URL_ATTRIBUTES.has(attribute) && SCRIPT_SCHEMES.some((scheme) => url.startsWith(scheme));
        const animated = ANIMATIONS.has(element) && ANIMATION_VALUES.has(attribute);
        if (followed || (animated && SCRIPT_SCHEMES.some((scheme) => url.includes(scheme)))) {
          found.push(SCRIPT_URL);
        } else if (ANIMATIONS.has(element) && attribute === 'attributename' && url.startsWith('on')) {
          found.push(HANDLER);
        }
      },
      onopentag(name, attributes) {
        if (scriptFinding !== undefined) {
          // Reported where the element starts, as every finding is, unless the caller allows it.
          if (scriptAllowed?.(attributes)) found.splice(scriptFinding, 1);
          scriptFinding = undefined;
        }
        // Its content starts after the start tag's `>`.
        if (RAW_TEXT.has(local(name))) rawTextStart = parser.endIndex + 1;
      },
      onclosetag(name, isImplied) {
        if (rawTextStart === undefined || !RAW_TEXT.has(local(name))) return;
        // Closed by its end tag, or by the end of the document.
        const end = isImplied ? text.length : parser.startIndex;
        found.push(...scan(text.slice(rawTextStart, end), scriptAllowed));
        rawTextStart = undefined;
      },
      oncomment(data) {
        // In HTML, `<?xml-stylesheet …?>` is a comment whose text starts with `?`, as it is to the parser.
        if (/^\?xml-stylesheet/i.test(data)) found.push(STYLESHEET);
        // A browser can end a comment earlier than the parser does, so what is inside counts as markup.
        found.push(...scan(data, scriptAllowed));
      },
      oncdatastart() {
        inCdata = true;
      },
      ontext(data) {
        // <![CDATA[ ... ]]> is character data only in XML; in HTML it is markup.
        if (inCdata) found.push(...scan(data, scriptAllowed));
      },
      oncdataend() {
        inCdata = false;
      },
      onprocessinginstruction(name) {
        // Only DOCTYPE comes here in HTML; kept in case the parser reports processing instructions again.
        if (name.toLowerCase().startsWith('?xml-stylesheet')) found.push(STYLESHEET);
      },
    },
    { decodeEntities: true, recognizeCDATA: true },
  );
  parser.end(text);

  if (ENTITY_DECLARATION.test(text)) {
    // An XML document's own entities can expand to any markup, script included.
    found.push(ENTITY);
  }
  return found;
}

/**
 * A document's text as a browser reads it, or undefined when that is not certain. Documents are served as UTF-8, which
 * only a byte order mark can override, so a document must be UTF-8 (with or without its byte order mark). Anything
 * else is refused rather than guessed at: read loosely, UTF-16's `<\0s\0c\0r\0i\0p\0t\0>` hides a script from the scan
 * that a browser decodes and runs.
 */
export function decodeDocument(data: Uint8Array): string | undefined {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return undefined;
  }
  return text.includes('\0') ? undefined : text;
}

/**
 * What in `text` (HTML, SVG or XML) could run code, as descriptions in order of appearance, each once. A `<script>`
 * element that `scriptAllowed` accepts is not reported: `verify-site` accepts the theme's own scripts on a built page.
 */
export function unsafeHtml(text: string, { scriptAllowed }: { scriptAllowed?: ScriptAllowed } = {}): string[] {
  return [...new Set(scan(text, scriptAllowed))];
}
