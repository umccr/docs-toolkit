/**
 * Code-aware Markdown text helpers: transformations never touch code blocks, fenced or indented, or inline code spans.
 * The Obsidian adapter (scripts/obsidian/) and `export-kb` change a page's text with them, and leave every other
 * character as the author wrote it.
 *
 * The port of markdown.py, with its rules and tests. What counts as code follows Python-Markdown, as the Obsidian
 * adapter always has: content is nested four columns deep, and an indented block is code only where it is not the
 * content of a list item, a callout or another container.
 */

import { slug } from 'github-slugger';

export const TAB_LENGTH = 4;

const FENCE = /^(?<fence>`{3,}|~{3,})(?<info>[^\r\n]*)/;
const INLINE_CODE = /(?<!`)(`+)(?!`)([\s\S]+?)(?<!`)\1(?!`)/g;
const FRONT_MATTER = /^---[ \t]*\n(?:[\s\S]*?\n)?---[ \t]*(?:\n|$)/;

// Lines after which indented blocks are content rather than code. A list item opens one only where a block starts
// (Python-Markdown does not let a list interrupt a paragraph); admonitions, collapsible blocks, content tabs, footnotes
// and definitions open one anywhere in a block.
const LIST_ITEM = /^(?:[*+-]|\d+\.)[ \t]/;
const RULE = /^(?:[-*_][ \t]*){3,}$/;
const CONTAINER = /^(?:!!!|\?\?\?\+?|===\+?)[ \t]|^\[\^[^\]\n]+\]:|^:[ \t]/;

const INLINE_LINK = /(?<bang>!?)\[(?<label>[^\]\n]*)\]\((?<url><[^>\n]*>|[^)\s]+)(?<title>\s+"[^"\n]*")?\)/g;
// `[label]: url "title"`. A label starting with ^ is a footnote, not a reference.
const REFERENCE = /^(?<lead>[ \t]*\[(?!\^)[^\]\n]+\]:[ \t]*)(?<url><[^>\n]*>|\S+)/gm;

/**
 * A run of Markdown: plain text, or a code block, fenced (with its info string) or indented. `level` is the column the
 * block's container puts content at: 0 at the top level, 4 inside an admonition or a list item.
 */
export interface Segment {
  text: string;
  fenced: boolean;
  info: string;
  indented: boolean;
  level: number;
}

export const isCode = (segment: Segment): boolean => segment.fenced || segment.indented;

function segment(text: string, fields: Partial<Omit<Segment, 'text'>> = {}): Segment {
  return { text, fenced: false, info: '', indented: false, level: 0, ...fields };
}

/** [front matter with its `---` lines, body]. The front matter is empty when there is none. */
export function splitFrontMatterText(text: string): [string, string] {
  const match = FRONT_MATTER.exec(text);
  return match ? [text.slice(0, match[0].length), text.slice(match[0].length)] : ['', text];
}

/** Columns of leading whitespace, a tab reaching the next multiple of four, as Python-Markdown counts them. */
export function indentOf(line: string): number {
  let column = 0;
  for (const character of line) {
    if (character === ' ') column++;
    else if (character === '\t') column += TAB_LENGTH - (column % TAB_LENGTH);
    else break;
  }
  return column;
}

/** Lines with their line endings kept, as Python's splitlines(keepends=True) gives them. */
export function linesWithEnds(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

const isBlank = (line: string) => line.trim() === '';

/** The index after an indented code block's last line: it runs on through blank lines while lines stay indented. */
function endOfIndentedCode(lines: string[], start: number, level: number): number {
  let end = start;
  let last = start;
  while (end < lines.length) {
    if (!isBlank(lines[end]!)) {
      if (indentOf(lines[end]!) < level + TAB_LENGTH) break;
      last = end;
    }
    end++;
  }
  return last + 1;
}

/** The index after a fenced block's closing line, or where its container ends, or the end of the text. */
function endOfFence(lines: string[], start: number, level: number, fence: string): number {
  const closing = new RegExp(`^${fence[0] === '`' ? '`' : '~'}{${fence.length},}[ \\t]*$`);
  let end = start + 1;
  while (end < lines.length) {
    const line = lines[end]!;
    if (level && !isBlank(line) && indentOf(line) < level) return end;
    end++;
    if (indentOf(line) - level < TAB_LENGTH && closing.test(line.replace(/^[ \t]+|[ \t\r\n]+$/g, ''))) return end;
  }
  return end;
}

/** Splits Markdown into text and code segments, keeping every character. */
export function* segments(text: string): Generator<Segment> {
  const lines = linesWithEnds(text);
  const levels = [0]; // the content columns of the open containers, innermost last
  const buffer: string[] = [];
  let index = 0;
  let blockStart = true; // after a blank line, a code block or the start of the text
  let inList = false; // the block holds list items, so a sibling or nested item opens a container too
  let afterOpener = false; // the line before opened a container, whose content may start with a list

  const flush = function* (): Generator<Segment> {
    if (buffer.length > 0) {
      yield segment(buffer.join(''));
      buffer.length = 0;
    }
  };

  while (index < lines.length) {
    const line = lines[index]!;
    if (isBlank(line)) {
      buffer.push(line);
      index++;
      blockStart = true;
      continue;
    }
    const indent = indentOf(line);
    if (blockStart) {
      // A block indented less than a container's content ends that container.
      while (levels.length > 1 && indent < levels[levels.length - 1]!) levels.pop();
      inList = afterOpener = false;
    }
    const level = Math.max(...levels.filter((column) => column <= indent));
    const content = line.replace(/^[ \t]+/, '');

    if (blockStart && indent >= level + TAB_LENGTH) {
      yield* flush();
      const end = endOfIndentedCode(lines, index, level);
      yield segment(lines.slice(index, end).join(''), { indented: true, level });
      index = end;
      blockStart = true;
      continue;
    }

    const fence = indent - level < TAB_LENGTH ? FENCE.exec(content) : null;
    if (fence) {
      yield* flush();
      const end = endOfFence(lines, index, level, fence.groups!.fence!);
      yield segment(lines.slice(index, end).join(''), { fenced: true, info: fence.groups!.info!.trim(), level });
      index = end;
      blockStart = true;
      continue;
    }

    let opener = false;
    if (indent - level < TAB_LENGTH) {
      const mayList: boolean = blockStart || afterOpener || inList;
      const item: boolean = mayList && LIST_ITEM.test(content) && !RULE.test(content.trimEnd());
      opener = item || CONTAINER.test(content);
      if (opener) {
        // This line opens a container at `level`: lines and blocks indented past it are its content.
        levels.splice(levels.indexOf(level) + 1);
        levels.push(level + TAB_LENGTH);
      }
      inList = inList || item;
    }
    afterOpener = opener;
    buffer.push(line);
    index++;
    blockStart = false;
  }
  yield* flush();
}

/** The content of a fenced block, without its opening and closing fence lines. */
export function fencedBody(block: Segment): string {
  const lines = linesWithEnds(block.text);
  const closed = lines.length > 1 && /^(`{3,}|~{3,})[ \t]*$/.test(lines[lines.length - 1]!.replace(/^[ \t]+|[ \t\r\n]+$/g, ''));
  return (closed ? lines.slice(1, -1) : lines.slice(1)).join('');
}

/** `transform` applied to the parts of `text` outside inline code spans. */
export function mapOutsideInlineCode(text: string, transform: (part: string) => string): string {
  const parts: string[] = [];
  let position = 0;
  for (const match of text.matchAll(INLINE_CODE)) {
    parts.push(transform(text.slice(position, match.index)), match[0]);
    position = match.index + match[0].length;
  }
  parts.push(transform(text.slice(position)));
  return parts.join('');
}

/** Each inline code span outside code blocks: its offset in `text`, and what is between its backticks. */
export function* inlineCodeSpans(text: string): Generator<{ index: number; content: string }> {
  let offset = 0;
  for (const part of segments(text)) {
    if (!isCode(part)) {
      for (const match of part.text.matchAll(INLINE_CODE)) yield { index: offset + match.index, content: match[2]! };
    }
    offset += part.text.length;
  }
}

/** `transform` applied to everything that is neither a code block nor inline code. */
export function mapProse(text: string, transform: (part: string) => string): string {
  let out = '';
  for (const part of segments(text)) out += isCode(part) ? part.text : mapOutsideInlineCode(part.text, transform);
  return out;
}

export type LinkKind = 'link' | 'image' | 'reference';

/**
 * Rewrites the destination of every inline link and image, and of every reference definition (`[guide]: guide.md`),
 * outside code. `destination(url, kind)` gets the URL without angle brackets, and returns the new destination, or
 * undefined to leave it as it is.
 */
export function rewriteLinks(text: string, destination: (url: string, kind: LinkKind) => string | undefined): string {
  // A destination with a space in it is one destination only between angle brackets.
  const written = (url: string) => (/\s/.test(url) ? `<${url}>` : url);
  const stripBrackets = (url: string) => url.replace(/^<+|>+$/g, '');

  const prose = (part: string): string => {
    const codeSpans = [...part.matchAll(INLINE_CODE)].map((match) => [match.index, match.index + match[0].length]);
    const inCode = (position: number) => codeSpans.some(([start, end]) => start! <= position && position < end!);
    part = part.replace(REFERENCE, (whole: string, ...args: unknown[]) => {
      const groups = args[args.length - 1] as { lead: string; url: string };
      const offset = args[args.length - 3] as number;
      if (inCode(offset)) return whole;
      const replacement = destination(stripBrackets(groups.url), 'reference');
      return replacement === undefined ? whole : groups.lead + written(replacement);
    });
    // Links are found with inline code blanked out, and read from `part`: a label can be code, as in
    // [`make check`](Makefile), but a link written inside code is not one.
    const masked = part.replace(INLINE_CODE, (code) => code.replace(/[^\n]/g, ' '));
    const pieces: string[] = [];
    let position = 0;
    for (const match of masked.matchAll(new RegExp(INLINE_LINK.source, 'gd'))) {
      const indices = match.indices!.groups!;
      const original = (group?: string) => {
        const span = group === undefined ? match.indices![0] : indices[group];
        return span ? part.slice(span[0], span[1]) : '';
      };
      pieces.push(part.slice(position, match.index));
      position = match.index + match[0].length;
      if (original('url') !== match.groups!.url) {
        pieces.push(original()); // the destination is code
        continue;
      }
      const bang = match.groups!.bang!;
      const replacement = destination(stripBrackets(original('url')), bang ? 'image' : 'link');
      pieces.push(
        replacement === undefined ? original() : `${bang}[${original('label')}](${written(replacement)}${original('title')})`,
      );
    }
    pieces.push(part.slice(position));
    return pieces.join('');
  };

  let out = '';
  for (const part of segments(text)) out += isCode(part) ? part.text : prose(part.text);
  return out;
}

/** `text` with every character of code blanked out but its newlines, so offsets and line numbers still match. */
export function maskCode(text: string): string {
  return proseAndCode(text)
    .map(([part, code]) => (code ? part.replace(/[^\n]/g, ' ') : part))
    .join('');
}

/** `text` in [part, isCode] pieces covering every character, in order. */
export function proseAndCode(text: string): [string, boolean][] {
  const parts: [string, boolean][] = [];
  for (const piece of segments(text)) {
    if (isCode(piece)) {
      parts.push([piece.text, true]);
      continue;
    }
    let position = 0;
    for (const match of piece.text.matchAll(INLINE_CODE)) {
      parts.push([piece.text.slice(position, match.index), false], [match[0], true]);
      position = match.index + match[0].length;
    }
    parts.push([piece.text.slice(position), false]);
  }
  return parts;
}

/** The 1-based line of the first occurrence of `needle`, for messages. */
export function lineOf(text: string, needle: string): number | undefined {
  const position = text.indexOf(needle);
  return position < 0 ? undefined : text.slice(0, position).split('\n').length;
}

/**
 * A heading's anchor, the way GitHub and VS Code make them: `Pages & views` -> `pages--views`. Astro gives every
 * heading its id with the same function (github-slugger), so anchors written for GitHub, and wikilinks to a heading,
 * reach it on the site.
 */
export function headingAnchor(heading: string): string {
  // Tags out until nothing changes. One pass already leaves no `<…>`; the loop makes that plain, to CodeQL too.
  let text = heading.normalize('NFC');
  for (let previous = ''; previous !== text; ) {
    previous = text;
    text = text.replace(/<\/?[^>]*>/g, '');
  }
  return slug(text.trim());
}
