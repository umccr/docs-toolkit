/**
 * The properties a site lists (`properties` in docs-site.yml), as a card at the top of each note, as Obsidian's
 * properties view shows them: the port of properties.py. The card is HTML, a definition list with one `<div>` per
 * property, which src/styles/vault.css lays out; links in it are at their notes' URLs, since Markdown inside HTML is
 * not read. `data-property` and, for text, `data-value` let the theme style one property or value, such as
 * `status: active`.
 */
import { maskCode } from '../lib/markdown-text.ts';
import { escapeHtml, formatValueHtml, isoDate, type Report } from './links.ts';
import { applyEdits, type Mapped } from './mapped.ts';
import type { Note, Vault } from './vault.ts';

const FIRST_HEADING = /^# .+$/m;
const NOT_A_TOKEN = /[^a-z0-9]+/g;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function label(name: string): string {
  const words = name.replace(/[_-]/g, ' ');
  return words.slice(0, 1).toUpperCase() + words.slice(1);
}

/** `On hold` as `on-hold`: a value the theme can style by, such as a status's colour. */
function token(text: string): string {
  return text.toLowerCase().replace(NOT_A_TOKEN, '-').replace(/^-+|-+$/g, '');
}

export function propertiesBlock(note: Note, fields: readonly string[], vault: Vault, report: Report): string {
  const rows: string[] = [];
  for (const name of fields) {
    const raw = note.frontmatter[name];
    const value =
      raw instanceof Date
        ? `<time datetime="${isoDate(raw)}">${raw.getUTCDate()} ${MONTHS[raw.getUTCMonth()]} ${raw.getUTCFullYear()}</time>`
        : formatValueHtml(raw, note, vault, report);
    if (!value) continue;
    let attributes = `data-property="${token(name)}"`;
    if (typeof raw === 'string' && token(raw)) attributes += ` data-value="${token(raw)}"`;
    rows.push(`<div ${attributes}><dt>${escapeHtml(label(name))}</dt><dd>${value}</dd></div>`);
  }
  if (rows.length === 0) return '';
  return `<dl class="umccr-properties">\n${rows.join('\n')}\n</dl>\n\n`;
}

/** The card after the note's first `# ` heading, or at its top when it has none. */
export function insertProperties(text: Mapped, note: Note, fields: readonly string[], vault: Vault, report: Report): Mapped {
  const block = propertiesBlock(note, fields, vault, report);
  if (!block) return text;
  // A `# comment` in a shell sample is not a heading: look for one outside code, at the same offsets.
  const heading = FIRST_HEADING.exec(maskCode(text.text));
  if (!heading) return applyEdits(text, [{ start: 0, end: 0, text: block }]);
  const end = heading.index + heading[0].length;
  const after = /^\n*/.exec(text.text.slice(end))![0].length;
  return applyEdits(text, [{ start: end, end: end + after, text: `\n\n${block}` }]);
}
