/** Wikilinks as Markdown links, and front matter values as Markdown or HTML: the port of links.py. */
import { headingAnchor } from '../lib/markdown-text.ts';
import { applyEdits, lineAt, type Mapped, proseEdits } from './mapped.ts';
import { LinkError, type Note, Vault } from './vault.ts';

export const WIKILINK = /(?<embed>!?)\[\[(?<inner>[^[\]\n]+?)\]\]/g;

/** Where the adapter reports what it finds: at a line of the note's body, or for the note as a whole. */
export interface Report {
  problem(line: number | undefined, message: string): void;
  warning(line: number | undefined, message: string): void;
}

/** A wikilink the site cannot draw, though it names a note. */
export class WikilinkError extends Error {}

/** [target, heading, label] from the inside of `[[target#heading|label]]`. */
function parse(inner: string): [string, string | undefined, string | undefined] {
  const bar = inner.indexOf('|');
  const [link, label] = bar < 0 ? [inner, ''] : [inner.slice(0, bar), inner.slice(bar + 1)];
  const hash = link.indexOf('#');
  const [target, heading] = hash < 0 ? [link, ''] : [link.slice(0, hash), link.slice(hash + 1)];
  return [target.trim(), heading.trim() || undefined, label.trim() || undefined];
}

/** Text as a link's label, or as text no later step reads as a link: `[[x]]` -> `\[\[x\]\]`. */
export function escapeLabel(label: string): string {
  return label.replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

interface Target {
  /** The note linked to, or undefined for a heading in the note the link is in. */
  note: Note | undefined;
  heading: string | undefined;
  shown: string;
}

/** What `[[target#heading|label]]`, written in `from`, links to. Throws a LinkError or a WikilinkError. */
function target(inner: string, from: Note, vault: Vault): Target {
  const [name, heading, label] = parse(inner);
  if (heading?.startsWith('^')) throw new WikilinkError(`[[${inner}]]: block references are not supported`);
  const note = name ? vault.resolve(name, from) : undefined;
  const shown = label ?? (name && heading ? `${name} > ${heading}` : name || heading || '');
  return { note, heading, shown };
}

/**
 * `[[target#heading|label]]`, written in `from`, as a Markdown link from `page`, which is `from` unless the link is
 * shown on another page, as a Tasks list shows a task. Throws a LinkError or a WikilinkError.
 */
export function wikilinkToMarkdown(inner: string, from: Note, vault: Vault, page: Note = from): string {
  const found = target(inner, from, vault);
  let url = '';
  if (found.note) url = Vault.relativeUrl(page, found.note);
  else if (page !== from) url = Vault.relativeUrl(page, from); // [[#Heading]] in a note shown on another page
  if (found.heading) url = `${url}#${headingAnchor(found.heading)}`;
  return `[${escapeLabel(found.shown)}](${url})`;
}

/** The same link as HTML, at the note's URL on the site, for the markup the adapter writes. */
export function wikilinkToHtml(inner: string, from: Note, vault: Vault): string {
  const found = target(inner, from, vault);
  let url = vault.url(found.note ?? from);
  if (found.heading) url = `${found.note ? url : ''}#${headingAnchor(found.heading)}`;
  return `<a href="${escapeHtml(url)}">${escapeHtml(found.shown)}</a>`;
}

/**
 * A link to a note that is not in the vault. Obsidian shows it as a link not yet made, so the site shows its `[[text]]`
 * and the build only warns: a note nobody has written yet should not stop the rest of the site publishing.
 */
export function isMissing(error: unknown): boolean {
  return error instanceof LinkError && error.candidates.length === 0;
}

const isLinkError = (error: unknown): error is Error => error instanceof LinkError || error instanceof WikilinkError;

/**
 * Every wikilink outside code as a Markdown link. One that fails is a problem; one to a missing note a warning, and it
 * stays as its `[[text]]`. Embeds are problems.
 */
export function rewriteWikilinks(text: Mapped, note: Note, vault: Vault, report: Report): Mapped {
  const edits = proseEdits(text.text, WIKILINK, (match, index) => {
    const line = lineAt(text, index);
    if (match.groups!.embed) {
      report.problem(line, `embeds (${match[0]}) are not supported`);
      return undefined;
    }
    try {
      return wikilinkToMarkdown(match.groups!.inner!, note, vault);
    } catch (error) {
      if (!isLinkError(error)) throw error;
      if (isMissing(error)) report.warning(line, error.message);
      else report.problem(line, error.message);
      return undefined;
    }
  });
  return applyEdits(text, edits);
}

/** The note a front matter link names: `"[[portal-ui]]"` -> `portal-ui`. */
export function linkTargetName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = new RegExp(`^${WIKILINK.source}$`).exec(value.trim());
  const raw = match ? parse(match.groups!.inner!)[0] : value;
  return raw.trim().replace(/\.md$/, '').split('/').pop()!.toLowerCase() || undefined;
}

/** A date from YAML as Python's isoformat() wrote it: `2026-11-06`, or with its time when it has one. */
export function isoDate(date: Date): string {
  const iso = date.toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.replace(/\.000Z$/, '').replace(/Z$/, '');
}

/** A value as Python's str() gave it, for comparing and showing values that are not text. */
export function valueText(value: unknown): string {
  if (value instanceof Date) return isoDate(value);
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (value === null || value === undefined) return 'None';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** A front matter value as a table cell's Markdown: links resolved, lists joined, pipes escaped. */
export function formatValue(value: unknown, from: Note, vault: Vault, report: Report): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    return value
      .map((item) => formatValue(item, from, vault, report))
      .filter(Boolean)
      .join(', ');
  }
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (value instanceof Date) return isoDate(value);
  return valueText(value)
    // Backslashes first, so the cell shows them. A link escapes its own, so a wikilink gets them back as written.
    .replace(/\\/g, '\\\\')
    .replace(WIKILINK, (whole, _embed: string, inner: string) => {
      const written = (text: string) => text.replace(/\\\\/g, '\\');
      try {
        return wikilinkToMarkdown(written(inner), from, vault);
      } catch (error) {
        if (!isLinkError(error)) throw error;
        if (isMissing(error)) {
          report.warning(undefined, `frontmatter ${error.message}`);
          // Escaped, so the wikilink step that runs after the Bases tables leaves it alone.
          return escapeLabel(written(whole));
        }
        report.problem(undefined, `frontmatter ${error.message}`);
        return inner;
      }
    })
    .replace(/\|/g, '\\|')
    .replace(/\n/g, ' ');
}

/** A front matter value as HTML, for the properties card: text escaped, links to notes at their URLs. */
export function formatValueHtml(value: unknown, from: Note, vault: Vault, report: Report): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    return value
      .map((item) => formatValueHtml(item, from, vault, report))
      .filter(Boolean)
      .join(', ');
  }
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (value instanceof Date) return isoDate(value);
  const text = valueText(value).replace(/\n/g, ' ');
  let html = '';
  let position = 0;
  for (const match of text.matchAll(WIKILINK)) {
    html += escapeHtml(text.slice(position, match.index));
    try {
      html += wikilinkToHtml(match.groups!.inner!, from, vault);
    } catch (error) {
      if (!isLinkError(error)) throw error;
      if (isMissing(error)) report.warning(undefined, `frontmatter ${error.message}`);
      else report.problem(undefined, `frontmatter ${error.message}`);
      html += escapeHtml(isMissing(error) ? match[0] : match.groups!.inner!);
    }
    position = match.index + match[0].length;
  }
  return html + escapeHtml(text.slice(position));
}
