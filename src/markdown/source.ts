/**
 * Where a page Astro renders came from, so the Markdown steps report problems at the file and line in the site's own
 * repository rather than in the staged copy.
 *
 * Astro passes a step the page's body alone, without its front matter, and staging replaced the page's front matter
 * with its own (scripts/stage/stage.ts), which records the page's file and how many lines longer its front matter was.
 * For a vault's note, whose lines the Obsidian adapter moved, it records where each run of lines came from instead.
 */
import { readFileSync } from 'node:fs';

import type { VFile } from 'vfile';

export interface PageData {
  /** The page's file, relative to its repository. */
  source: string;
  /** How many more lines the page's own front matter had than the staged one. */
  lineShift: number;
  /** [line in the staged file, line in the page's file] where each run of lines starts, when lines moved. */
  lines?: [number, number][];
}

export interface PageSource {
  /** The page's file as messages show it. */
  shown: string;
  /** The page's own front matter, and staging's record of the page, when staging wrote it. */
  frontmatter: Record<string, unknown>;
  umccr?: PageData;
  /** The line in the page's file of a line of the body Astro rendered. */
  line: (bodyLine: number) => number;
}

export function pageSource(file: VFile, display: (path: string) => string = (path) => path): PageSource {
  const { astro } = file.data as { astro?: { frontmatter?: Record<string, unknown> } };
  const frontmatter = astro?.frontmatter ?? {};
  const umccr = pageData(frontmatter.umccr);
  const offset = bodyOffset(file);
  return {
    shown: umccr?.source ?? display(file.path),
    frontmatter,
    ...(umccr ? { umccr } : {}),
    line: (bodyLine) => {
      const staged = bodyLine + offset;
      const run = umccr?.lines?.findLast(([start]) => start <= staged);
      return run ? run[1] + (staged - run[0]) : staged + (umccr?.lineShift ?? 0);
    },
  };
}

function pageData(value: unknown): PageData | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const { source, lineShift, lines } = value as Record<string, unknown>;
  if (typeof source !== 'string' || typeof lineShift !== 'number') return undefined;
  const runs = Array.isArray(lines) && lines.every(isRun) ? lines : undefined;
  return { source, lineShift, ...(runs ? { lines: runs } : {}) };
}

function isRun(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every((line) => typeof line === 'number');
}

/**
 * How many lines of the file come before the Markdown Astro renders: Astro passes the body alone, without its front
 * matter or the blank lines after it, so a line in the tree is a line of the body.
 */
function bodyOffset(file: VFile): number {
  if (!file.path || typeof file.value !== 'string' || file.value === '') return 0;
  let source: string;
  try {
    source = readFileSync(file.path, 'utf8');
  } catch {
    return 0;
  }
  // The body is the end of the file, so its last occurrence is where it starts.
  const start = source.lastIndexOf(file.value);
  return start < 0 ? 0 : source.slice(0, start).split('\n').length - 1;
}
