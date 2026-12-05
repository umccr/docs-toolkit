/**
 * Obsidian Bases views (```` ```base ```` blocks) as Markdown tables, worked out when the site is built: the port of
 * bases.py.
 *
 * A Bases block is a live query over the vault's front matter. A static site cannot run it, so the build runs it once
 * and writes what it finds as a table. What the toolkit supports is what the vaults use; anything else is a problem
 * rather than a wrong table:
 *
 * - filters: nested `and`, `or`, `not`; `prop == value`, `prop != value`; `prop.contains(value)`;
 *   `prop.contains(link("note"))`; `file.inFolder("Folder")`; values may be strings, numbers or booleans
 * - `this`: the note the block is in. `this.<property>` is a value (`type == this.type`), a link's target
 *   (`domains.contains(link(this.file.name))`) or the property a filter tests
 * - properties: front matter names (optionally `note.<name>`), `file.name`, `file.folder`, `file.path`
 * - views: `type: table` with `name`, `filters`, `order`, `sort` and `limit`; a view's `filters` narrow the block's, as
 *   in Obsidian; `properties.<name>.displayName` for headers
 */
import { parse } from 'yaml';

import { fencedBody } from '../lib/markdown-text.ts';
import { PYYAML_OPTIONS } from '../lib/yaml.ts';
import { formatValue, isoDate, linkTargetName, type Report, valueText } from './links.ts';
import { applyEdits, type Edit, lineAt, type Mapped, segmentsAt } from './mapped.ts';
import { type Note, Vault } from './vault.ts';

export class UnsupportedBase extends Error {}

const STRING = String.raw`(?:"[^"]*"|'[^']*')`;
const THIS = String.raw`this\.[A-Za-z_][\w.-]*`;
const LITERAL = String.raw`(?:${STRING}|-?\d+(?:\.\d+)?|true|false|${THIS}|link\(\s*(?:${STRING}|${THIS})\s*\))`;
const PROPERTY = String.raw`[A-Za-z_][\w.-]*`;
const COMPARISON = new RegExp(String.raw`^(?<prop>${PROPERTY})\s*(?<op>==|!=)\s*(?<value>${LITERAL})$`);
const CONTAINS = new RegExp(String.raw`^(?<prop>${PROPERTY})\.contains\(\s*(?<value>${LITERAL})\s*\)$`);
const IN_FOLDER = /^file\.inFolder\(\s*(?<value>"[^"]*"|'[^']*')\s*\)$/;

interface Literal {
  value: unknown;
  isLink: boolean;
}

const pyRepr = (value: unknown) => (typeof value === 'string' ? `'${value}'` : JSON.stringify(value));

function thisNote(expression: string, self: Note | undefined): Note {
  if (self === undefined) throw new UnsupportedBase(`'${expression}': 'this' needs the note the block is in`);
  return self;
}

/** `this.<property>` as a value: one value, or a problem rather than a filter that quietly matches nothing. */
function thisValue(name: string, self: Note | undefined): unknown {
  const note = thisNote(name, self);
  const value = propertyValue(note, name.slice('this.'.length));
  if (value === null || value === undefined || typeof value === 'object') {
    if (!(value instanceof Date)) throw new UnsupportedBase(`'${name}' has no single value in ${note.path}`);
  }
  return value;
}

function literal(text: string, self?: Note): Literal {
  const raw = text.trim();
  const link = /^link\(\s*(.+?)\s*\)$/s.exec(raw);
  if (link) {
    // The name of a note, or a front matter link to one: link("area"), link(this.file.name), link(this.parent).
    const name = linkTargetName(literal(link[1]!, self).value);
    if (name === undefined) throw new UnsupportedBase(`'${raw}' does not name a note`);
    return { value: name, isLink: true };
  }
  if (raw.startsWith('this.')) return { value: thisValue(raw, self), isLink: false };
  if (raw[0] === '"' || raw[0] === "'") return { value: raw.slice(1, -1), isLink: false };
  if (raw === 'true' || raw === 'false') return { value: raw === 'true', isLink: false };
  return { value: Number(raw), isLink: false };
}

export function propertyValue(note: Note, name: string): unknown {
  if (name === 'file.name') return note.name;
  if (name === 'file.folder') return note.folder;
  if (name === 'file.path') return note.path;
  if (name.startsWith('file.')) throw new UnsupportedBase(`property '${name}' is not supported`);
  return note.frontmatter[name.replace(/^note\./, '')];
}

/** The property a filter tests: the candidate note's, or the block's own note's for `this.<property>`. */
function operand(note: Note, name: string, self: Note | undefined): unknown {
  if (name.startsWith('this.')) return propertyValue(thisNote(name, self), name.slice('this.'.length));
  return propertyValue(note, name);
}

function equals(actual: unknown, expected: Literal): boolean {
  if (actual === null || actual === undefined) return false;
  if (expected.isLink) return linkTargetName(actual) === expected.value;
  if (typeof expected.value === 'boolean' || typeof actual === 'boolean') return actual === expected.value;
  if (typeof expected.value === 'number' && typeof actual === 'number') return actual === expected.value;
  return valueText(actual) === valueText(expected.value);
}

function contains(actual: unknown, expected: Literal): boolean {
  if (actual === null || actual === undefined) return false;
  if (Array.isArray(actual)) return actual.some((item) => equals(item, expected));
  if (expected.isLink) return linkTargetName(actual) === expected.value;
  return valueText(actual).includes(valueText(expected.value));
}

/** Whether `note` passes a Bases filter, in a block written in the note `self`. */
export function evaluate(node: unknown, note: Note, self?: Note): boolean {
  if (node !== null && typeof node === 'object' && !Array.isArray(node)) {
    const entries = Object.entries(node);
    if (entries.length !== 1) throw new UnsupportedBase(`filter ${JSON.stringify(node)} must have exactly one of and/or/not`);
    const [operator, children] = entries[0]!;
    if (!Array.isArray(children)) throw new UnsupportedBase(`'${operator}' must hold a list of filters`);
    if (operator === 'and') return children.every((child) => evaluate(child, note, self));
    if (operator === 'or') return children.some((child) => evaluate(child, note, self));
    if (operator === 'not') return !children.some((child) => evaluate(child, note, self));
    throw new UnsupportedBase(`filter operator '${operator}' is not supported`);
  }
  if (typeof node !== 'string') throw new UnsupportedBase(`filter ${pyRepr(node)} is not supported`);
  const expression = node.trim();

  let match = COMPARISON.exec(expression);
  if (match) {
    const result = equals(operand(note, match.groups!.prop!, self), literal(match.groups!.value!, self));
    return match.groups!.op === '==' ? result : !result;
  }
  match = CONTAINS.exec(expression);
  if (match) return contains(operand(note, match.groups!.prop!, self), literal(match.groups!.value!, self));
  match = IN_FOLDER.exec(expression);
  if (match) {
    const folder = match.groups!.value!.slice(1, -1).replace(/^\/+|\/+$/g, '');
    return note.folder === folder || note.folder.startsWith(`${folder}/`);
  }
  throw new UnsupportedBase(`filter expression '${expression}' is not supported`);
}

type Key = [number, number | string];

/** A value's place in a sort. Missing values go last in either direction (see `sorted`). */
function sortKey(value: unknown, order: readonly string[] | undefined): Key {
  if (order && order.length > 0) {
    const position = order.indexOf(value as string);
    return position >= 0 ? [0, position] : [1, order.length];
  }
  if (typeof value === 'boolean') return [0, value ? 1 : 0];
  if (typeof value === 'number') return [0, value];
  if (value instanceof Date) return [0, isoDate(value)];
  if (Array.isArray(value)) return [0, value.map((item) => valueText(item).toLowerCase()).join(', ')];
  return [0, valueText(value).toLowerCase()];
}

function compareKeys(a: Key, b: Key): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  const [x, y] = [a[1], b[1]];
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  const [p, q] = [String(x), String(y)];
  return p < q ? -1 : p > q ? 1 : 0;
}

function sorted(notes: readonly Note[], sorts: unknown[], sortOrders: Readonly<Record<string, string[]>>): Note[] {
  let ordered = [...notes];
  // The last sort first: the sort is stable, so earlier sorts take precedence.
  for (const spec of [...sorts].reverse()) {
    const name = spec !== null && typeof spec === 'object' ? (spec as Record<string, unknown>).property : undefined;
    if (typeof name !== 'string') throw new UnsupportedBase(`sort entry ${JSON.stringify(spec)} needs a property`);
    const direction = valueText((spec as Record<string, unknown>).direction ?? 'ASC').toUpperCase();
    if (direction !== 'ASC' && direction !== 'DESC') throw new UnsupportedBase(`sort direction '${direction}' is not supported`);
    const order = sortOrders[name.replace(/^note\./, '')];
    const has = (note: Note) => {
      const value = propertyValue(note, name);
      return value !== null && value !== undefined;
    };
    const present = ordered.filter(has);
    const missing = ordered.filter((note) => !has(note));
    const sign = direction === 'DESC' ? -1 : 1;
    present.sort((a, b) => sign * compareKeys(sortKey(propertyValue(a, name), order), sortKey(propertyValue(b, name), order)));
    ordered = [...present, ...missing];
  }
  return ordered;
}

function header(name: string, properties: Record<string, unknown>): string {
  const configured = properties[name] ?? properties[`note.${name}`] ?? {};
  const display =
    configured !== null && typeof configured === 'object' ? (configured as Record<string, unknown>).displayName : undefined;
  if (display) return valueText(display);
  return name === 'file.name' ? 'Name' : name.replace(/^note\./, '').replace(/^file\./, '');
}

function cell(note: Note, name: string, from: Note, vault: Vault, report: Report): string {
  if (name === 'file.name') return `[${note.name}](${Vault.relativeUrl(from, note)})`;
  return formatValue(propertyValue(note, name), from, vault, report);
}

const isMapping = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function renderQuery(
  query: Record<string, unknown>,
  from: Note,
  vault: Vault,
  sortOrders: Readonly<Record<string, string[]>>,
  report: Report,
): string {
  const unsupported = Object.keys(query).filter((key) => !['filters', 'views', 'properties'].includes(key));
  if (unsupported.length > 0) throw new UnsupportedBase(`${unsupported.sort().join(', ')} not supported`);

  const filters = query.filters;
  const matching = vault.notes.filter((note) => filters === null || filters === undefined || evaluate(filters, note, from));
  const properties = isMapping(query.properties) ? query.properties : {};

  const views = Array.isArray(query.views) && query.views.length > 0 ? query.views : [{ type: 'table', order: ['file.name'] }];
  const rendered: string[] = [];
  for (const entry of views) {
    const view = isMapping(entry) ? entry : {};
    if (view.type !== 'table') throw new UnsupportedBase(`view type '${valueText(view.type)}' is not supported; use table`);
    const unknown = Object.keys(view).filter((key) => !['type', 'name', 'filters', 'order', 'sort', 'limit'].includes(key));
    if (unknown.length > 0) throw new UnsupportedBase(`view option(s) ${unknown.sort().join(', ')} not supported`);
    const viewFilters = view.filters;
    let notes = matching.filter(
      (note) => viewFilters === null || viewFilters === undefined || evaluate(viewFilters, note, from),
    );
    notes = sorted(notes, Array.isArray(view.sort) ? view.sort : [], sortOrders);
    if (typeof view.limit === 'number' && Number.isInteger(view.limit)) notes = notes.slice(0, view.limit);

    const columns = Array.isArray(view.order) && view.order.length > 0 ? view.order.map(String) : ['file.name'];
    const lines: string[] = [];
    if (views.length > 1 && view.name) lines.push(`**${valueText(view.name)}**\n`);
    if (notes.length > 0) {
      lines.push(`| ${columns.map((column) => header(column, properties)).join(' | ')} |`);
      lines.push(`| ${columns.map(() => '---').join(' | ')} |`);
      for (const note of notes) lines.push(`| ${columns.map((column) => cell(note, column, from, vault, report)).join(' | ')} |`);
    } else {
      lines.push('*No matching notes.*');
    }
    rendered.push(lines.join('\n'));
  }
  const footer = '<p class="umccr-base-note">Generated from note properties when the site was built.</p>';
  return `${rendered.join('\n\n')}\n\n${footer}\n`;
}

/** Each ```` ```base ```` block at the top level of the note, as the table it gives. */
export function renderBases(
  text: Mapped,
  note: Note,
  vault: Vault,
  sortOrders: Readonly<Record<string, string[]>>,
  report: Report,
): Mapped {
  const edits: Edit[] = [];
  for (const { index, segment } of segmentsAt(text.text)) {
    // A block in a list or a callout stays a code sample: a table there would end its container.
    if (!(segment.fenced && segment.info.trim() === 'base' && segment.level === 0)) continue;
    try {
      const query: unknown = parse(fencedBody(segment), PYYAML_OPTIONS) ?? {};
      if (!isMapping(query)) throw new UnsupportedBase('the block must be a YAML mapping');
      edits.push({ start: index, end: index + segment.text.length, text: renderQuery(query, note, vault, sortOrders, report) });
    } catch (error) {
      if (!(error instanceof UnsupportedBase) && !(error instanceof Error && error.name.startsWith('YAML'))) throw error;
      report.problem(lineAt(text, index), `Bases block: ${error.message}`);
    }
  }
  return applyEdits(text, edits);
}
