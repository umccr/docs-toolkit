/**
 * MkDocs' callouts, written as Starlight's directives, which src/markdown/remark-callouts.ts draws:
 *
 *   !!! note "Title"      ->   :::note[Title]
 *       Text.                  Text.
 *                              :::
 *   ??? info "Folded"     ->   :::info[Folded]{collapsible}
 *   ???+ info             ->   :::info{collapsible open}
 *   !!! note ""           ->   :::note{notitle}
 *
 * A callout's text is indented four spaces under it; here it moves left by four, and the closing fence takes the
 * blank line after the callout, so every line stays where it was and problems are reported at the line in the
 * site's own file. Only a callout followed straight by an unindented line, or the end of the page, takes a line more.
 * Callouts inside callouts work, as do callouts in a list item. Nothing inside a fenced code block changes.
 */

const MARKER = /^([ \t]*)(!!!|\?\?\?\+?) ?([\w-]+(?:[ \t]+[\w-]+)*)(?:[ \t]+"(.*?)")?[ \t]*$/;
const FENCE = /^[ \t]*(`{3,}|~{3,})/;

export interface Converted {
  text: string;
  /** Lines added, for callouts that had no blank line after them. */
  added: number;
}

export function convertAdmonitions(text: string): Converted {
  const { lines, added } = convert(text.split('\n'));
  return { text: lines.join('\n'), added };
}

interface Result {
  lines: string[];
  /** How deeply callouts nest in these lines: an enclosing fence needs more colons than any inside it. */
  depth: number;
  added: number;
}

function convert(lines: string[]): Result {
  const out: string[] = [];
  let depth = 0;
  let added = 0;
  let fence: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fenceMatch = FENCE.exec(line);
    if (fence !== undefined) {
      if (fenceMatch && fenceMatch[1]![0] === fence[0] && fenceMatch[1]!.length >= fence.length) fence = undefined;
      out.push(line);
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      out.push(line);
      continue;
    }
    const marker = MARKER.exec(line);
    if (!marker) {
      out.push(line);
      continue;
    }
    const [, indent = '', kind, classes = '', title] = marker;
    const inner = indent + '    ';
    // The callout's text: lines indented under it, and the blank lines between them.
    let end = i + 1;
    while (end < lines.length && (isBlank(lines[end]!) || indentOf(lines[end]!) >= inner.length)) end++;
    while (end > i + 1 && isBlank(lines[end - 1]!)) end--;
    const body = convert(lines.slice(i + 1, end).map((text) => (isBlank(text) ? '' : indent + dedent(text, inner.length))));
    const colons = ':'.repeat(3 + body.depth);
    const name = classes.split(/[ \t]+/)[0]!.toLowerCase();
    const attributes = [
      ...(kind!.startsWith('???') ? ['collapsible'] : []),
      ...(kind === '???+' ? ['open'] : []),
      ...(title === '' ? ['notitle'] : []),
    ];
    const label = title ? `[${title.replaceAll('\\', '\\\\').replaceAll('[', '\\[').replaceAll(']', '\\]')}]` : '';
    out.push(`${indent}${colons}${name}${label}${attributes.length ? `{${attributes.join(' ')}}` : ''}`);
    out.push(...body.lines);
    if (end < lines.length && isBlank(lines[end]!)) {
      out.push(`${indent}${colons}`);
      i = end;
    } else {
      out.push(`${indent}${colons}`);
      added++;
      i = end - 1;
    }
    depth = Math.max(depth, body.depth + 1);
    added += body.added;
  }
  return { lines: out, depth, added };
}

function isBlank(line: string): boolean {
  return line.trim() === '';
}

/** Columns of leading whitespace, a tab counting to the next multiple of four, as Python-Markdown counts it. */
function indentOf(line: string): number {
  let column = 0;
  for (const character of line) {
    if (character === ' ') column++;
    else if (character === '\t') column += 4 - (column % 4);
    else break;
  }
  return column;
}

/** The line with `columns` of its leading whitespace removed. */
function dedent(line: string, columns: number): string {
  let column = 0;
  let index = 0;
  while (index < line.length && column < columns) {
    const character = line[index]!;
    if (character === ' ') column++;
    else if (character === '\t') column += 4 - (column % 4);
    else break;
    index++;
  }
  return ' '.repeat(Math.max(0, column - columns)) + line.slice(index);
}
