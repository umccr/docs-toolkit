/**
 * Markdown that Material for MkDocs drew and the toolkit no longer does, from v1.0.0 (docs/astro-starlight.md,
 * "Markdown"). Astro would show each of these as the text the author typed, so a page that uses one stops `check` and
 * `build`, at the line in the site's own file, with what to write instead. Code, fenced, indented or inline, is never
 * read: a page may show this syntax as an example.
 *
 * Each pattern follows the Python-Markdown extension that drew it, narrowed so that ordinary prose is not refused:
 * `a == b`, `C++`, `{{ template }}` and a colon at the start of a line in a sentence all pass.
 */
import { inlineCodeSpans, isCode, maskCode, segments } from '../lib/markdown-text.ts';

export interface Refusal {
  /** The 1-based line of the text the construct starts on. */
  line: number;
  /** What was found, as the author wrote it, shortened. */
  found: string;
  message: string;
}

/** pymdownx.tabbed: `=== "Tab"`, `===+ "Tab"` or `===! "Tab"`, at the start of a line. */
const TABS = /^[ \t]*===[+!]?[ \t]+"[^"\n]*"/gm;
/** pymdownx.keys: `++ctrl+alt+del++`, keys joined by `+`, each a name or a quoted label. */
const KEY = String.raw`(?:[\w-]+|"[^"\n]*"|'[^'\n]*')`;
const KEYS = new RegExp(String.raw`(?<![+\w])\+\+${KEY}(?:\+${KEY})*\+\+(?![+\w])`, 'g');
/** pymdownx.mark: `==text==`, with no space just inside the marks. */
const HIGHLIGHT = /(?<![=\w])==(?![=\s])[^\n]*?(?<![=\s])==(?![=\w])/g;
/** abbr: `*[HTML]: Hyper Text Markup Language`, at the start of a line. */
const ABBREVIATION = /^ {0,3}\*\[[^\]\n]+\]:/gm;
/** def_list: `: definition`, under a line of text: the term. */
const DEFINITION = /^[ \t]*: {1,3}\S/;
/** pymdownx.inlinehilite: `` `#!python print(1)` ``. */
const INLINE_HIGHLIGHT = /^\s*#![\w#.+-]+\s+\S/;
/**
 * attr_list: `{ .class }`, `{ #id }`, `{ key="value" }`, or `{: … }`, where Python-Markdown read one: at the end of a
 * line, as a heading's or a paragraph's, or straight after an inline element, a link, an image, code or emphasis.
 */
const ATTRIBUTES = /(?<![{$])\{(:?)[ \t]*([^{}\n]*?)[ \t]*\}(?!\})/g;
const ATTRIBUTE = /^(?:[#.][\w-]+|[\w-]+=(?:"[^"\n]*"|'[^'\n]*'|[^\s"']+))$/;
const BARE_ATTRIBUTE = /^[\w-]+$/;
const ATTRIBUTE_TOKENS = /"[^"\n]*"|'[^'\n]*'|[^\s"']+/g;

/** Each construct's message, from what was found: what it is, and what to write instead. */
const MESSAGES = {
  tabs: (found: string) => `content tabs (${found}) are not supported: use a heading for each tab`,
  attributes: (found: string) =>
    `an attribute list (${found}) is not supported: leave it out; a heading takes its id from its text`,
  keys: (found: string) => `keys written ${found} are not supported: write <kbd>Ctrl</kbd>+<kbd>K</kbd>`,
  highlight: (found: string) =>
    `highlighting (${found}) is not supported: write <mark>${found.endsWith('…') ? 'text' : found.slice(2, -2)}</mark>`,
  definition: (found: string) =>
    `a definition list (${found}) is not supported: use a list with each term in bold, or a table`,
  abbreviation: (found: string) =>
    `an abbreviation (${found}) is not supported: spell the term out where it first appears`,
  inlineHighlight: (found: string) =>
    `inline code highlighting (${found}) is not supported: write plain inline code, without ${found.match(/#!\S+/)![0]}`,
} as const;

type Kind = keyof typeof MESSAGES;

/** Every refused construct in a page's Markdown, in the order they appear. */
export function refusedSyntax(text: string): Refusal[] {
  // Code blanked out, every newline kept: `prose` without inline code too, for constructs inside a line, and `blocks`
  // without code blocks only, for those at the start of one, which inline code can begin.
  const prose = maskCode(text);
  const blocks = maskCodeBlocks(text);
  const found: { index: number; found: string; kind: Kind }[] = [];
  const add = (index: number, what: string, kind: Kind) => found.push({ index, found: shorten(what), kind });

  for (const match of blocks.matchAll(TABS)) add(match.index, match[0].trim(), 'tabs');
  for (const match of prose.matchAll(KEYS)) add(match.index, match[0], 'keys');
  for (const match of prose.matchAll(HIGHLIGHT)) add(match.index, match[0], 'highlight');
  for (const match of blocks.matchAll(ABBREVIATION)) add(match.index, match[0].trim(), 'abbreviation');
  for (const match of prose.matchAll(ATTRIBUTES)) {
    if (isAttributeList(text, prose, match.index, match[0], match[1]!, match[2]!)) add(match.index, match[0], 'attributes');
  }
  let start = 0;
  const lines = blocks.split('\n');
  for (const [number, line] of lines.entries()) {
    if (DEFINITION.test(line) && isTerm(lines, number)) add(start, line.trim(), 'definition');
    start += line.length + 1;
  }
  for (const span of inlineCodeSpans(text)) {
    if (INLINE_HIGHLIGHT.test(span.content)) add(span.index, `\`${span.content}\``, 'inlineHighlight');
  }

  return found
    .sort((a, b) => a.index - b.index)
    .map(({ index, found: what, kind }) => ({ line: lineAt(text, index), found: what, message: MESSAGES[kind](what) }));
}

/** Whether `{…}` at `index` is an attribute list Python-Markdown would have read, rather than braces in prose. */
function isAttributeList(text: string, prose: string, index: number, braces: string, colon: string, inside: string): boolean {
  const tokens = inside.match(ATTRIBUTE_TOKENS) ?? [];
  if (tokens.length === 0 || tokens.join('').length !== inside.replace(/\s+/g, '').length) return false;
  if (!tokens.every((token) => ATTRIBUTE.test(token) || BARE_ATTRIBUTE.test(token))) return false;
  if (!colon && !tokens.some((token) => ATTRIBUTE.test(token))) return false;
  const lineEnd = prose.indexOf('\n', index);
  const after = prose.slice(index + braces.length, lineEnd < 0 ? undefined : lineEnd);
  const before = text[index - 1];
  return /^[ \t]*$/.test(after) || (before !== undefined && /[)\]`*_>~]/.test(before));
}

/** Whether a `: definition` line follows a term: a line of text, straight above it or above one blank line. */
function isTerm(lines: readonly string[], number: number): boolean {
  let above = number - 1;
  if (above >= 0 && lines[above]!.trim() === '') above -= 1;
  const term = above >= 0 ? lines[above]! : '';
  return term.trim() !== '' && !/^[ \t]*(?:[#>|<]|[*+-][ \t]|\d+\.[ \t]|```|~~~)/.test(term);
}

/** `text` with the characters of code blocks blanked out but their newlines; inline code stays. */
function maskCodeBlocks(text: string): string {
  let out = '';
  for (const part of segments(text)) out += isCode(part) ? part.text.replace(/[^\n]/g, ' ') : part.text;
  return out;
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = text.indexOf('\n'); i >= 0 && i < index; i = text.indexOf('\n', i + 1)) line += 1;
  return line;
}

function shorten(text: string): string {
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}
