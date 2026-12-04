/**
 * Obsidian's callouts, `> [!note] Title`, as MkDocs' `!!! note "Title"`, which staging then writes as the theme's
 * callouts (scripts/stage/admonitions.ts): the port of callouts.py. A folded callout, `[!note]-`, becomes `???`, and
 * one folded open, `[!note]+`, `???+`. Each line of the callout stays at its line; a blank line follows the marker and
 * the callout, as v0.3 wrote them.
 */
import { linesWithEnds } from '../lib/markdown-text.ts';
import { applyEdits, type Edit, isCode, type Mapped, segmentsAt } from './mapped.ts';

const START = /^(?<indent>[ \t]*)>[ \t]*\[!(?<type>[\w-]+)\](?<fold>[+-]?)[ \t]*(?<title>.*)$/;

/** Obsidian's callout types and their other names, as the kinds the theme draws. */
const TYPES: Record<string, string> = {
  note: 'note',
  abstract: 'abstract',
  summary: 'abstract',
  tldr: 'abstract',
  info: 'info',
  todo: 'info',
  tip: 'tip',
  hint: 'tip',
  important: 'tip',
  success: 'success',
  check: 'success',
  done: 'success',
  question: 'question',
  help: 'question',
  faq: 'question',
  warning: 'warning',
  caution: 'warning',
  attention: 'warning',
  failure: 'failure',
  fail: 'failure',
  missing: 'failure',
  danger: 'danger',
  error: 'danger',
  bug: 'bug',
  example: 'example',
  quote: 'quote',
  cite: 'quote',
};

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function convertCallouts(text: Mapped): Mapped {
  const edits: Edit[] = [];
  for (const { index, segment } of segmentsAt(text.text)) {
    if (isCode(segment)) continue;
    const lines = linesWithEnds(segment.text);
    const starts: number[] = [];
    let offset = index;
    for (const line of lines) {
      starts.push(offset);
      offset += line.length;
    }
    let i = 0;
    while (i < lines.length) {
      const start = START.exec(lines[i]!.replace(/\n$/, ''));
      if (!start) {
        i += 1;
        continue;
      }
      const { indent = '', type = '', fold = '', title = '' } = start.groups!;
      const kind = TYPES[type.toLowerCase()] ?? 'note';
      const marker = fold === '-' ? '???' : fold === '+' ? '???+' : '!!!';
      // Quotes stay as they are: staging reads the title up to the line's last quote, with no escapes.
      const heading = title.trim();
      edits.push({
        start: starts[i]!,
        end: starts[i]! + lines[i]!.length,
        text: `${indent}${marker} ${kind}${heading ? ` "${heading}"` : ''}\n\n`,
      });
      i += 1;

      const quoted = new RegExp(`^${escapeRegExp(indent)}>[ ]?(?<content>.*)$`);
      const body: { index: number; line: string; content: string }[] = [];
      while (i < lines.length) {
        const line = quoted.exec(lines[i]!.replace(/\n$/, ''));
        if (!line) break;
        body.push({ index: i, line: lines[i]!, content: line.groups!.content! });
        i += 1;
      }
      if (!body.some(({ content }) => content.trim())) {
        // No text: one blank line in its place, then the blank line after the callout.
        const from = body.length > 0 ? starts[body[0]!.index]! : starts[i - 1]! + lines[i - 1]!.length;
        const to = body.length > 0 ? starts[body.at(-1)!.index]! + body.at(-1)!.line.length : from;
        edits.push({ start: from, end: to, text: '\n\n' });
        continue;
      }
      for (const { index: at, line, content } of body) {
        edits.push({ start: starts[at]!, end: starts[at]! + line.length, text: content.trim() ? `${indent}    ${content}\n` : '\n' });
      }
      const last = body.at(-1)!;
      const end = starts[last.index]! + last.line.length;
      edits.push({ start: end, end, text: '\n' });
    }
  }
  return applyEdits(text, edits);
}
