/**
 * Markdown, for OrcaSonar's answers. An answer is parsed into a tree of plain objects, then built with createElement
 * and text nodes (render.ts). Nothing in it is ever parsed as HTML, so a tag in an answer shows as text, and links keep
 * to http(s), mailto and paths on this site. It covers what answers use: paragraphs, headings, lists, quotes, fenced
 * code, tables, rules, emphasis, code spans, links and citation markers such as [2].
 */

/** A node of the tree: text, or an element of MARKDOWN_TAGS, or `cite` for a citation marker. */
export type MarkdownNode = string | MarkdownElement;

export interface MarkdownElement {
  tag: string;
  children: MarkdownNode[];
  /** A link's target, already checked by safeHref. */
  href?: string;
  /** Where a numbered list starts, when not at 1. */
  start?: number;
  /** A citation marker's number. */
  ref?: number;
}

/** The elements a tree may hold, besides `cite`. */
export const MARKDOWN_TAGS: readonly string[] = [
  ...['p', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'table', 'thead', 'tbody'],
  ...['tr', 'th', 'td', 'hr', 'br', 'strong', 'em', 'del', 'a'],
];

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const LIST_ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])(?:[ \t]+(.*)|[ \t]*)$/;
const TABLE_RULE = /^ {0,3}\|?(?:[ \t]*:?-+:?[ \t]*\|)*[ \t]*:?-+:?[ \t]*\|?[ \t]*$/;
const LINK = /^\[((?:[^[\]\\\n]|\\.)*)\]\([ \t]*<?([^\s<>()]*)>?(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?[ \t]*\)/;
const ALPHANUMERIC = /[A-Za-z0-9]/;
// Longest marks first. `_` emphasis must not start or end inside a word, so snake_case stays as it is.
const EMPHASIS: { pattern: RegExp; tags: string[] }[] = [
  { pattern: /^\*\*\*(?=\S)([\s\S]*?\S)\*\*\*/, tags: ['em', 'strong'] },
  { pattern: /^\*\*(?=\S)([\s\S]*?\S)\*\*/, tags: ['strong'] },
  { pattern: /^__(?=\S)([\s\S]*?\S)__(?![A-Za-z0-9])/, tags: ['strong'] },
  { pattern: /^\*(?=[^\s*])([\s\S]*?[^\s*])\*/, tags: ['em'] },
  { pattern: /^_(?=[^\s_])([\s\S]*?[^\s_])_(?![A-Za-z0-9])/, tags: ['em'] },
  { pattern: /^~~(?=\S)([\s\S]*?\S)~~/, tags: ['del'] },
];

/** The tree for `markdown`: block nodes, with text as strings. */
export function markdownTree(markdown: string): MarkdownNode[] {
  return blocks(String(markdown).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'));
}

/** A link an answer may make: http(s), mailto, or a path on this site. Anything else, javascript: above all, is not. */
export function safeHref(url: string): string | null {
  return /^(?:https?:\/\/|mailto:)/i.test(url) || /^\/(?![/\\])/.test(url) ? url : null;
}

/**
 * Closes what the shown part of an answer has opened on its last line, so that `**`, a backtick or a link's target
 * do not flash up as text before the rest arrives: open code or bold is closed, a mark with nothing after it yet is
 * held back, and a link whose target is still arriving shows its text. An open code fence needs nothing: the parser
 * shows it as code to the end.
 */
export function closeOpenMarks(partial: string): string {
  if ((partial.match(/^ {0,3}(?:`{3,}|~{3,})/gm) ?? []).length % 2) return partial;
  const start = partial.lastIndexOf('\n') + 1;
  let line = partial.slice(start).replace(/!?\[([^\]\n]*)\]\([^)\s]*$/, '$1');
  if ((line.match(/`/g) ?? []).length % 2) {
    line = /`\s*$/.test(line) ? line.replace(/`\s*$/, '') : `${line}\``;
  } else {
    const outside = line.replace(/`[^`]*`/g, '');
    for (const mark of ['**', '~~']) {
      if (outside.split(mark).length % 2 === 0) {
        line = line.replace(/\s+$/, '');
        line = line.slice(-2) === mark ? line.slice(0, -2) : line + mark;
      }
    }
  }
  return partial.slice(0, start) + line;
}

function indentOf(line: string): number {
  return line.length - line.replace(/^ +/, '').length;
}

function startsBlock(line: string): boolean {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line);
}

/** Only a list item with text, and a numbered one only if it starts at 1, can interrupt a paragraph. */
function interruptsParagraph(item: RegExpExecArray): boolean {
  return Boolean(item[3]) && (!/\d/.test(item[2]!) || /^1[.)]$/.test(item[2]!));
}

function blocks(lines: string[]): MarkdownNode[] {
  const out: MarkdownNode[] = [];
  let paragraph: string[] = [];
  let i = 0;
  let match: RegExpExecArray | null;

  const endParagraph = () => {
    if (paragraph.length) {
      out.push({ tag: 'p', children: inlines(paragraph.join('\n')) });
      paragraph = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      endParagraph();
      i += 1;
    } else if ((match = FENCE.exec(line)) && !(match[1]!.startsWith('`') && match[2]!.includes('`'))) {
      endParagraph();
      i = fencedCode(lines, i, match[1]!, out);
    } else if ((match = HEADING.exec(line))) {
      endParagraph();
      // An answer's headings sit below the panel's own: # is h3, ## is h4, and so on.
      out.push({ tag: `h${Math.min(match[1]!.length + 2, 6)}`, children: inlines(match[2] ?? '') });
      i += 1;
    } else if (RULE.test(line)) {
      endParagraph();
      out.push({ tag: 'hr', children: [] });
      i += 1;
    } else if (QUOTE.test(line)) {
      endParagraph();
      const quoted: string[] = [];
      while (i < lines.length && (match = QUOTE.exec(lines[i]!))) {
        quoted.push(match[1]!);
        i += 1;
      }
      out.push({ tag: 'blockquote', children: blocks(quoted) });
    } else if ((match = LIST_ITEM.exec(line)) && (!paragraph.length || interruptsParagraph(match))) {
      endParagraph();
      i = list(lines, i, out);
    } else if (i + 1 < lines.length && tableStarts(line, lines[i + 1]!)) {
      endParagraph();
      i = table(lines, i, out);
    } else {
      paragraph.push(line.replace(/^ +/, ''));
      i += 1;
    }
  }
  endParagraph();
  return out;
}

/** A fenced code block from lines[start] into out; one still open runs to the end. Returns the next line's index. */
function fencedCode(lines: string[], start: number, fence: string, out: MarkdownNode[]): number {
  // A fence of the same character, at least as long, with nothing after it.
  const closes = (line: string) => {
    const run = /^ {0,3}(`+|~+)[ \t]*$/.exec(line)?.[1];
    return run !== undefined && run[0] === fence[0] && run.length >= fence.length;
  };
  const code: string[] = [];
  let i = start + 1;
  while (i < lines.length && !closes(lines[i]!)) {
    code.push(lines[i]!);
    i += 1;
  }
  out.push({ tag: 'pre', children: [{ tag: 'code', children: [code.join('\n')] }] });
  return i + 1;
}

/**
 * A list from lines[start] into out. Returns the next line's index. A line indented past the item's marker belongs
 * to the item, which is how lists nest; blank lines between items keep the list going.
 */
function list(lines: string[], start: number, out: MarkdownNode[]): number {
  const first = LIST_ITEM.exec(lines[start]!)!;
  const ordered = /\d/.test(first[2]!);
  const node: MarkdownElement = { tag: ordered ? 'ol' : 'ul', children: [] };
  if (ordered && Number.parseInt(first[2]!, 10) !== 1) node.start = Number.parseInt(first[2]!, 10);
  let i = start;
  let match: RegExpExecArray | null;
  while (i < lines.length && (match = LIST_ITEM.exec(lines[i]!)) && /\d/.test(match[2]!) === ordered) {
    const marker = match[1]!.length;
    const content = marker + match[2]!.length + 1;
    const item = [match[3] ?? ''];
    i += 1;
    while (i < lines.length) {
      const line = lines[i]!;
      if (!line.trim()) {
        let next = i;
        while (next < lines.length && !lines[next]!.trim()) next += 1;
        if (next === lines.length || indentOf(lines[next]!) <= marker) break;
        for (; i < next; i += 1) item.push('');
      } else if (indentOf(line) > marker) {
        item.push(line.slice(Math.min(indentOf(line), content)));
        i += 1;
      } else if (!LIST_ITEM.test(line) && !startsBlock(line) && item[item.length - 1]!.trim()) {
        // The item's paragraph going on without an indent.
        item.push(line);
        i += 1;
      } else {
        break;
      }
    }
    let children = blocks(item);
    const lead = children[0];
    if (typeof lead === 'object' && lead.tag === 'p') children = [...lead.children, ...children.slice(1)];
    node.children.push({ tag: 'li', children });
    let after = i;
    while (after < lines.length && !lines[after]!.trim()) after += 1;
    match = after > i && after < lines.length ? LIST_ITEM.exec(lines[after]!) : null;
    if (match && /\d/.test(match[2]!) === ordered) i = after;
  }
  out.push(node);
  return i;
}

/** A table row's cells: outer pipes dropped, `\|` kept as a pipe. */
function cellsOf(row: string): string[] {
  let text = row.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && text.charAt(text.length - 2) !== '\\') text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < text.length; i += 1) {
    if (text.charAt(i) === '\\' && text.charAt(i + 1) === '|') {
      cell += '|';
      i += 1;
    } else if (text.charAt(i) === '|') {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += text.charAt(i);
    }
  }
  cells.push(cell.trim());
  return cells;
}

function tableStarts(header: string, rule: string): boolean {
  return (
    header.includes('|') &&
    rule.includes('|') &&
    TABLE_RULE.test(rule) &&
    cellsOf(header).length === cellsOf(rule).length
  );
}

/** A table from lines[start] into out: its header, the rule under it, then rows until a line without a pipe. */
function table(lines: string[], start: number, out: MarkdownNode[]): number {
  const head = cellsOf(lines[start]!);
  const row = (cells: string[], tag: string): MarkdownElement => ({
    tag: 'tr',
    children: head.map((_, column) => ({ tag, children: inlines(cells[column] ?? '') })),
  });
  const body: MarkdownElement[] = [];
  let i = start + 2;
  while (i < lines.length && lines[i]!.trim() && lines[i]!.includes('|')) {
    body.push(row(cellsOf(lines[i]!), 'td'));
    i += 1;
  }
  const children: MarkdownElement[] = [{ tag: 'thead', children: [row(head, 'th')] }];
  if (body.length) children.push({ tag: 'tbody', children: body });
  out.push({ tag: 'table', children });
  return i;
}

/** Inline Markdown as nodes: strings, and elements for code, emphasis, links and breaks, `cite` for [n]. */
function inlines(text: string): MarkdownNode[] {
  const out: MarkdownNode[] = [];
  let plain = '';
  let i = 0;
  let match: RegExpExecArray | null;
  let emphasis: ReturnType<typeof emphasisAt>;

  const add = (node: MarkdownNode) => {
    if (typeof node === 'string') {
      plain += node;
      return;
    }
    if (plain) {
      out.push(plain);
      plain = '';
    }
    out.push(node);
  };

  while (i < text.length) {
    const ch = text.charAt(i);
    const before = text.charAt(i - 1);
    // Only these characters can start anything; for the rest, there is no need to look ahead.
    const rest = '`*_~[!<h\\\n'.includes(ch) ? text.slice(i) : '';
    if (!rest) {
      plain += ch;
      i += 1;
    } else if (ch === '\\' && /^\\[!-/:-@[-`{-~]/.test(rest)) {
      plain += rest.charAt(1);
      i += 2;
    } else if (ch === '\n') {
      plain = plain.replace(/ +$/, '');
      add({ tag: 'br', children: [] });
      i += 1;
    } else if (ch === '`') {
      match = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(rest);
      if (match) {
        const code = match[2]!.replace(/\n/g, ' ');
        add({ tag: 'code', children: [/^ [\s\S]* $/.test(code) && code.trim() ? code.slice(1, -1) : code] });
        i += match[0].length;
      } else {
        // A run of backticks with nothing to close it is text.
        const run = /^`+/.exec(rest)![0];
        plain += run;
        i += run.length;
      }
    } else if ((emphasis = emphasisAt(rest, before))) {
      add(emphasis.node);
      i += emphasis.length;
    } else if (
      (ch === '[' || (ch === '!' && rest.charAt(1) === '[')) &&
      (match = LINK.exec(rest.slice(ch === '!' ? 1 : 0)))
    ) {
      const image = ch === '!';
      const href = safeHref(match[2]!);
      // An image becomes a link to it: the page's policy would not load it from elsewhere anyway.
      const label = image ? [match[1] || match[2]!] : inlines(match[1]!);
      if (href) add({ tag: 'a', href, children: label });
      else label.forEach(add);
      i += match[0].length + (image ? 1 : 0);
    } else if (ch === '[' && (match = /^\[(\d{1,2})\]/.exec(rest))) {
      add({ tag: 'cite', ref: Number.parseInt(match[1]!, 10), children: [] });
      i += match[0].length;
    } else if (ch === '<' && (match = /^<((?:https?:\/\/|mailto:)[^\s<>]*)>/i.exec(rest))) {
      add({ tag: 'a', href: match[1]!, children: [match[1]!] });
      i += match[0].length;
    } else if (
      ch === 'h' &&
      !ALPHANUMERIC.test(before) &&
      (match = /^https?:\/\/[^\s<>"]*[^\s<>"'.,:;!?)\]*_~]/.exec(rest))
    ) {
      add({ tag: 'a', href: match[0], children: [match[0]] });
      i += match[0].length;
    } else {
      plain += ch;
      i += 1;
    }
  }
  if (plain) out.push(plain);
  return out;
}

/** Emphasis, strong or strikethrough at the start of `rest`, with its length, or null. */
function emphasisAt(rest: string, before: string): { node: MarkdownElement; length: number } | null {
  if (rest.startsWith('_') && ALPHANUMERIC.test(before)) return null;
  for (const { pattern, tags } of EMPHASIS) {
    const match = pattern.exec(rest);
    if (match) {
      let node: MarkdownElement = { tag: tags[tags.length - 1]!, children: inlines(match[1]!) };
      if (tags.length > 1) node = { tag: tags[0]!, children: [node] };
      return { node, length: match[0].length };
    }
  }
  return null;
}
