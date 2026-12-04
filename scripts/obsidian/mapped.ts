/**
 * A note's Markdown as the adapter changes it, with the line of the note each of its lines came from. The adapter
 * replaces Bases and Tasks blocks with tables and lists, drops comments and adds the properties card, so lines move;
 * the map keeps where each one was, and every problem, the adapter's own or one Astro finds later, is reported at its
 * line in the vault.
 */
import { isCode, proseAndCode, segments, type Segment } from '../lib/markdown-text.ts';

export interface Mapped {
  text: string;
  /** For each line of `text`, the 1-based line of the original text it came from. */
  lines: number[];
}

/** A change: the text from `start` to `end` replaced by `text`. `start` equal to `end` inserts. */
export interface Edit {
  start: number;
  end: number;
  text: string;
}

export function mapped(text: string): Mapped {
  return { text, lines: Array.from({ length: text.split('\n').length }, (_, index) => index + 1) };
}

/** The original line of the character at `offset`. */
export function lineAt(text: Mapped, offset: number): number {
  let line = 0;
  for (let i = text.text.indexOf('\n'); i >= 0 && i < offset; i = text.text.indexOf('\n', i + 1)) line += 1;
  return text.lines[line]!;
}

/**
 * The text with `edits` made, which must not overlap. A line an edit leaves or adds keeps the line it came from: an
 * edit's lines are matched to the lines it replaced from the end, so the text after it keeps its own lines, and lines
 * it adds beyond those it replaced take the line where it starts.
 */
export function applyEdits(source: Mapped, edits: readonly Edit[]): Mapped {
  if (edits.length === 0) return source;
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  const { text } = source;
  const lines = [source.lines[0]!];
  let out = '';
  let position = 0;
  // The line of `text` that `position` is on, counted from 0.
  let line = 0;
  const copy = (to: number) => {
    for (let i = text.indexOf('\n', position); i >= 0 && i < to; i = text.indexOf('\n', i + 1)) {
      line += 1;
      lines.push(source.lines[line]!);
    }
    out += text.slice(position, to);
    position = to;
  };
  for (const edit of sorted) {
    if (edit.start < position) throw new Error(`edits overlap at offset ${edit.start}`);
    copy(edit.start);
    const first = line;
    let replaced = 0;
    for (let i = text.indexOf('\n', edit.start); i >= 0 && i < edit.end; i = text.indexOf('\n', i + 1)) replaced += 1;
    const added = edit.text.split('\n').length - 1;
    for (let j = 0; j < added; j += 1) lines.push(source.lines[Math.max(first, first + replaced - (added - 1 - j))]!);
    out += edit.text;
    line = first + replaced;
    // Lines deleted from the start of a line: the line it now is comes from after them.
    if (edit.text === '' && (out === '' || out.endsWith('\n'))) lines[lines.length - 1] = source.lines[line]!;
    position = edit.end;
  }
  copy(text.length);
  return { text: out, lines };
}

/** Each part of `text` that is neither code nor inline code, with its offset. */
export function* proseParts(text: string): Generator<{ index: number; text: string }> {
  let index = 0;
  for (const [part, code] of proseAndCode(text)) {
    if (!code) yield { index, text: part };
    index += part.length;
  }
}

/** The segments of `text` (code blocks, and the text between them), each with its offset. */
export function* segmentsAt(text: string): Generator<{ index: number; segment: Segment }> {
  let index = 0;
  for (const segment of segments(text)) {
    yield { index, segment };
    index += segment.text.length;
  }
}

export { isCode };

/** Edits that replace every match of `pattern` in prose, outside code, by what `replace` returns for it. */
export function proseEdits(
  text: string,
  pattern: RegExp,
  replace: (match: RegExpExecArray, index: number) => string | undefined,
): Edit[] {
  const edits: Edit[] = [];
  const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  for (const part of proseParts(text)) {
    global.lastIndex = 0;
    for (let match = global.exec(part.text); match; match = global.exec(part.text)) {
      if (match[0] === '') {
        global.lastIndex += 1;
        continue;
      }
      const index = part.index + match.index;
      const replacement = replace(match, index);
      if (replacement !== undefined) edits.push({ start: index, end: index + match[0].length, text: replacement });
    }
  }
  return edits;
}
