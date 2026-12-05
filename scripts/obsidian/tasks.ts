/**
 * Obsidian Tasks queries (```` ```tasks ```` blocks) as task lists, worked out when the site is built: the port of
 * tasks.py.
 *
 * The Tasks plugin reads every checkbox in the vault as a task, and a Tasks block is a live query over them. A static
 * site cannot run it, so the build runs each block once and writes what it finds as a list, each task linking back to
 * the note it is in. What the toolkit supports is what the vaults use and its close relatives; anything else is a
 * problem rather than a wrong list:
 *
 * - filters, one per line, all of which a task must pass: `done`, `not done`; `description`, `path`, `folder`,
 *   `filename` and `heading` with `includes`, `does not include`, `regex matches` and `regex does not match`; `has` and
 *   `no` `created`, `start`, `scheduled`, `due`, `done` and `cancelled` `date`; and `created`, `starts`, `scheduled`,
 *   `due`, `done` and `cancelled` with `before`, `after`, `on`, `on or before` or `on or after` a date (`2026-10-28`,
 *   `today`, `yesterday`, `tomorrow`, `14 days ago`, `in 2 weeks`)
 * - filters in parentheses joined by `AND`, `OR` or `XOR`, or negated by `NOT`; mixing operators takes more parentheses
 * - `sort by` and `group by` with `reverse`, `limit`, `limit groups`, `short mode`, `full mode`, `hide` and `show`,
 *   `ignore global query`, and `#` comments
 *
 * Results follow the plugin: sorted by the `sort by` lines and then its default order (status, urgency, due date,
 * priority, path), and grouped by each `group by` line in turn, with groups in alphabetical order.
 */
import { posix } from 'node:path';

import {
  fencedBody,
  headingAnchor,
  isCode,
  mapProse,
  rewriteLinks,
  segments,
  splitFrontMatterText,
} from '../lib/markdown-text.ts';
import { escapeHtml, escapeLabel, type Report, WIKILINK, wikilinkToMarkdown, WikilinkError } from './links.ts';
import { applyEdits, type Edit, lineAt, type Mapped, segmentsAt } from './mapped.ts';
import { LinkError, linkPath, type Note, Vault } from './vault.ts';

export class UnsupportedQuery extends Error {}

const DATE = String.raw`(?<value>\d{4}-\d{2}-\d{2})`;
/**
 * The fields the plugin reads from the end of a task, in the order it shows them: the name `hide` and `show` use, the
 * emoji shown, and the pattern read. A priority is its emoji.
 */
const FIELDS: readonly (readonly [string, string, string])[] = [
  ['id', '🆔', String.raw`🆔️? *(?<value>[a-zA-Z0-9_-]+)`],
  ['depends on', '⛔', String.raw`⛔️? *(?<value>[a-zA-Z0-9_-]+(?: *, *[a-zA-Z0-9_-]+)*)`],
  ['priority', '', String.raw`(?<value>[🔺⏫🔼🔽⏬])️?`],
  ['recurrence rule', '🔁', String.raw`🔁️? ?(?<value>[a-zA-Z0-9, !]+)`],
  ['on completion', '🏁', String.raw`🏁️? *(?<value>[a-zA-Z]+)`],
  ['created date', '➕', String.raw`➕️? *${DATE}`],
  ['start date', '🛫', String.raw`🛫️? *${DATE}`],
  ['scheduled date', '⏳', String.raw`[⏳⌛]️? *${DATE}`],
  ['due date', '📅', String.raw`[📅📆🗓]️? *${DATE}`],
  ['cancelled date', '❌', String.raw`❌️? *${DATE}`],
  ['done date', '✅', String.raw`✅️? *${DATE}`],
];
const FIELD_PATTERNS = FIELDS.map(([name, , pattern]) => [name, new RegExp(`${pattern}$`, 'u')] as const);
/**
 * Each priority's name, its place in `sort by priority` and its part of the urgency score. No priority sits between
 * medium and low.
 */
const PRIORITIES: Record<string, readonly [string, number, number]> = {
  '🔺': ['highest', 0, 9.0],
  '⏫': ['high', 1, 6.0],
  '🔼': ['medium', 2, 3.9],
  '🔽': ['low', 4, 0.0],
  '⏬': ['lowest', 5, -1.8],
};
const NO_PRIORITY = ['none', 3, 1.95] as const;
/**
 * Statuses in the order `sort by status.type` puts them: in progress, to do (any status it does not know), done and
 * cancelled.
 */
const STATUS_TYPES: Record<string, number> = { '/': 0, ' ': 1, x: 2, X: 2, '-': 3 };

/** A list item with a checkbox, in a quote or a callout too: `- [ ] text`, `1. [x] text`, `> - [/] text`. */
const TASK = /^[ \t>]*(?:[-*+]|\d+[.)])[ \t]+\[(?<status>.)\](?:[ \t]+(?<text>.*))?$/u;
const HEADING = /^ {0,3}#{1,6}[ \t]+(?<text>.*?)(?:[ \t]+#+)?[ \t]*$/u;
/**
 * A paragraph's first line, which the line under it can underline into a heading (`Title` over `-----`): not a list
 * item, a quote, a heading, a table row or a rule.
 */
const PARAGRAPH = /^ {0,3}(?![-*+][ \t]|\d+[.)][ \t]|[>#|]|(?:[-*_=][ \t]*)+$)\S/u;
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;
const COMMENT = /%%[\s\S]*?%%/g;
const BLOCK_ID = / \^[a-zA-Z0-9-]+$/;
/** A tag at the end of a task: the plugin reads the fields before it, and keeps it in the description. */
const TRAILING_TAG = /(?:^|\s)#[^ !@#$%^&*(),.?":{}|<>]+$/u;
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/** A date as `YYYY-MM-DD`, if it is a real one. */
function validDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function addDays(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** A day as `YYYY-MM-DD` in the local time zone, as the vault's author sees it. */
export function localDate(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export class Task {
  readonly note: Note;
  /** The character in the checkbox. */
  readonly status: string;
  readonly description: string;
  /** The heading the task is under. */
  readonly heading: string | undefined;
  readonly fields: Readonly<Record<string, string>>;

  constructor(note: Note, status: string, description: string, heading: string | undefined, fields: Record<string, string>) {
    this.note = note;
    this.status = status;
    this.description = description;
    this.heading = heading;
    this.fields = fields;
  }

  /** The plugin's `done`: done or cancelled. Any other status, one it does not know too, is still to do. */
  get done(): boolean {
    return 'xX-'.includes(this.status);
  }

  /** The plugin's `folder`: `Projects/`, or `/` at the vault's root. */
  get folder(): string {
    return this.note.folder ? `${this.note.folder}/` : '/';
  }

  /** A date field, such as `due date`, when the task has it and it is a real date. */
  date(name: string): string | undefined {
    const value = this.fields[name];
    return value !== undefined && validDate(value) ? value : undefined;
  }
}

/** What `includes` and `regex matches` read. A path is from the vault's root and, like a filename, ends in `.md`. */
const TEXT: Record<string, (task: Task) => string> = {
  description: (task) => task.description,
  path: (task) => task.note.path,
  folder: (task) => task.folder,
  filename: (task) => posix.basename(task.note.source),
  heading: (task) => task.heading ?? '',
};

/** A task from the text after its checkbox. The plugin reads fields, and tags between them, from the end. */
function makeTask(note: Note, status: string, text: string, heading: string | undefined): Task {
  let rest = text.trim().replace(BLOCK_ID, '').trim();
  const fields: Record<string, string> = {};
  const tags: string[] = [];
  let matched = true;
  while (matched) {
    matched = false;
    for (const [name, pattern] of FIELD_PATTERNS) {
      const match = pattern.exec(rest);
      if (match) {
        fields[name] = match.groups!.value!;
        rest = rest.slice(0, match.index).trimEnd();
        matched = true;
      }
    }
    const tag = TRAILING_TAG.exec(rest);
    if (tag) {
      tags.unshift(tag[0].trim());
      rest = rest.slice(0, tag.index).trimEnd();
      matched = true;
    }
  }
  return new Task(note, status, [rest, ...tags].join(' ').trim(), heading, fields);
}

function splitLines(text: string): string[] {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** The tasks in a note, in order, each with the heading it is under. Checkboxes in code or comments are not tasks. */
export function noteTasks(note: Note): Task[] {
  const [, body] = splitFrontMatterText(note.text);
  // Blanked rather than removed, so the lines around a comment stay apart.
  const blanked = mapProse(body, (part) => part.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, ' ')));
  const tasks: Task[] = [];
  let heading: string | undefined;
  // The line before, when an underline would make it a heading.
  let candidate: string | undefined;
  let blockStart = true;
  for (const segment of segments(blanked)) {
    if (isCode(segment)) {
      candidate = undefined;
      blockStart = true;
      continue;
    }
    for (const line of splitLines(segment.text)) {
      const headingMatch = HEADING.exec(line);
      if (headingMatch) {
        heading = headingMatch.groups!.text;
        candidate = undefined;
        blockStart = true;
        continue;
      }
      if (candidate !== undefined && UNDERLINE.test(line)) {
        heading = candidate;
        candidate = undefined;
        blockStart = true;
        continue;
      }
      const task = TASK.exec(line);
      if (task) tasks.push(makeTask(note, task.groups!.status!, task.groups!.text ?? '', heading));
      candidate = blockStart && PARAGRAPH.test(line) ? line.trim() : undefined;
      blockStart = !line.trim();
    }
  }
  return tasks;
}

/** Every task in the vault, note by note: what each query starts from. */
export function findTasks(vault: Vault): Task[] {
  return vault.notes.flatMap(noteTasks);
}

type Filter = (task: Task) => boolean;

export interface Query {
  filters: Filter[];
  /** [property, reverse] */
  sorts: [string, boolean][];
  groups: [string, boolean][];
  limit: number | undefined;
  groupLimit: number | undefined;
  short: boolean;
  hidden: Set<string>;
}

const SORTS = [
  'status',
  'status.type',
  'priority',
  'urgency',
  'created',
  'start',
  'scheduled',
  'due',
  'done',
  'cancelled',
  'description',
  'path',
  'filename',
  'heading',
];
/** The plugin's own order, after a query's `sort by` lines. */
const DEFAULT_SORTS: [string, boolean][] = [
  ['status.type', false],
  ['urgency', false],
  ['due', false],
  ['priority', false],
  ['path', false],
];
const GROUPS = ['folder', 'filename', 'path', 'heading'];
/** What `hide` and `show` name, beyond the fields: the link to each task's note, and the count under the list. */
const COMPONENTS = new Set([...FIELDS.map(([name]) => name), 'backlink', 'task count']);
/** Obsidian's buttons, which a static page does not have. */
const BUTTONS = new Set(['edit button', 'postpone button']);

const SORT = /^sort by (?<property>[a-z.]+)(?<reverse> reverse)?$/i;
const GROUP = /^group by (?<property>[a-z]+)(?<reverse> reverse)?$/i;
const LIMIT = /^limit (?<groups>groups )?(?:to )?(?<count>\d+)(?: tasks?)?$/i;
const MODE = /^(?<mode>short|full)(?: mode)?$/i;
const LAYOUT = /^(?<action>hide|show) (?<component>[a-z ]+)$/i;

const STATUS_FILTER = /^(?<not>not )?done$/i;
const TEXT_FILTER =
  /^(?<property>description|path|folder|filename|heading) (?<test>includes|does not include) (?<value>.*)$/i;
const REGEX_FILTER =
  /^(?<property>description|path|folder|filename|heading) regex (?<test>matches|does not match) \/(?<pattern>.*)\/(?<flags>[a-z]*)$/i;
const HAS_DATE_FILTER = /^(?<has>has|no) (?<field>created|start|scheduled|due|done|cancelled) date$/i;
const DATE_FILTER =
  /^(?<field>created|starts|scheduled|due|done|cancelled)(?: (?<comparison>on or before|on or after|before|after|on))? (?<date>.+)$/i;
const COMPARISONS: Record<string, (a: string, b: string) => boolean> = {
  on: (a, b) => a === b,
  before: (a, b) => a < b,
  after: (a, b) => a > b,
  'on or before': (a, b) => a <= b,
  'on or after': (a, b) => a >= b,
};
const RELATIVE_DATE = /^(?<in>in )?(?<count>\d+) (?<unit>day|week)s?(?<ago> ago)?$/;
const REGEX_FLAGS = new Set(['i', 'm', 's', 'u']);
const JOIN = /[ \t]+(AND|OR|XOR)[ \t]+/y;
const NOT = /NOT[ \t]*(?=\()/y;

function matchAt(pattern: RegExp, text: string, position: number): RegExpExecArray | null {
  pattern.lastIndex = position;
  return pattern.exec(text);
}

/** A Tasks block's instructions. Throws UnsupportedQuery for anything the toolkit does not support. */
export function parseQuery(source: string, today: string): Query {
  const query: Query = {
    filters: [],
    sorts: [],
    groups: [],
    limit: undefined,
    groupLimit: undefined,
    short: false,
    hidden: new Set(),
  };
  for (const line of splitLines(source).map((text) => text.trim())) {
    if (!line || line.startsWith('#')) continue;
    if (line.includes('{{')) throw new UnsupportedQuery(`'${line}': placeholders are not supported; write the value instead`);
    let match: RegExpExecArray | null;
    if ((match = SORT.exec(line))) {
      const property = match.groups!.property!.toLowerCase();
      if (!SORTS.includes(property)) throw new UnsupportedQuery(`'${line}' is not supported; sort by ${SORTS.join(', ')}`);
      query.sorts.push([property, Boolean(match.groups!.reverse)]);
    } else if ((match = GROUP.exec(line))) {
      const property = match.groups!.property!.toLowerCase();
      if (!GROUPS.includes(property)) throw new UnsupportedQuery(`'${line}' is not supported; group by ${GROUPS.join(', ')}`);
      query.groups.push([property, Boolean(match.groups!.reverse)]);
    } else if ((match = LIMIT.exec(line))) {
      if (match.groups!.groups) query.groupLimit = Number(match.groups!.count);
      else query.limit = Number(match.groups!.count);
    } else if ((match = MODE.exec(line))) {
      query.short = match.groups!.mode!.toLowerCase() === 'short';
    } else if ((match = LAYOUT.exec(line))) {
      const hide = match.groups!.action!.toLowerCase() === 'hide';
      const component = match.groups!.component!.trim().toLowerCase();
      if (COMPONENTS.has(component)) {
        if (hide) query.hidden.add(component);
        else query.hidden.delete(component);
      } else if (!BUTTONS.has(component) && !(component === 'tree' && hide)) {
        // Nested tasks are listed one by one, as `hide tree`, the plugin's default, lists them.
        throw new UnsupportedQuery(`'${line}' is not supported`);
      }
    } else if (line.toLowerCase() !== 'ignore global query') {
      // A global query is a setting of the plugin's, which the build never reads.
      query.filters.push(filter(line, today));
    }
  }
  return query;
}

/** A filter: one on its own, or filters in parentheses joined by AND, OR or XOR, or negated by NOT. */
function filter(line: string, today: string): Filter {
  if (!line.startsWith('(') && !matchAt(NOT, line, 0)) return simpleFilter(line, today);
  const filters: Filter[] = [];
  const joins = new Set<string>();
  let position = 0;
  for (;;) {
    const [next, end] = operand(line, position, today);
    filters.push(next);
    position = end;
    const join = matchAt(JOIN, line, position);
    if (!join) break;
    joins.add(join[1]!);
    position = join.index + join[0].length;
  }
  const rest = line.slice(position).trim();
  if (rest) throw new UnsupportedQuery(`'${line}': expected AND, OR or XOR before '${rest}'`);
  if (joins.size > 1) {
    throw new UnsupportedQuery(`'${line}' mixes ${[...joins].sort().join(' and ')}; group them in more parentheses`);
  }
  const join = [...joins][0] ?? 'AND';
  if (join === 'AND') return (task) => filters.every((each) => each(task));
  if (join === 'OR') return (task) => filters.some((each) => each(task));
  return (task) => filters.filter((each) => each(task)).length % 2 === 1;
}

/** The `(filter)` or `NOT (filter)` at `position` in `line`, and the position after it. */
function operand(line: string, start: number, today: string): [Filter, number] {
  let position = start;
  while (position < line.length && ' \t'.includes(line[position]!)) position += 1;
  const not = matchAt(NOT, line, position);
  if (not) {
    const [negated, end] = operand(line, not.index + not[0].length, today);
    return [(task) => !negated(task), end];
  }
  if (!line.startsWith('(', position)) throw new UnsupportedQuery(`'${line}': put each filter in parentheses`);
  let depth = 0;
  for (let end = position; end < line.length; end += 1) {
    depth += line[end] === '(' ? 1 : line[end] === ')' ? -1 : 0;
    if (depth === 0) return [filter(line.slice(position + 1, end).trim(), today), end + 1];
  }
  throw new UnsupportedQuery(`'${line}': a parenthesis is not closed`);
}

function simpleFilter(line: string, today: string): Filter {
  let match: RegExpExecArray | null;
  if ((match = STATUS_FILTER.exec(line))) {
    const done = !match.groups!.not;
    return (task) => task.done === done;
  }
  if ((match = TEXT_FILTER.exec(line))) {
    const text = TEXT[match.groups!.property!.toLowerCase()]!;
    const value = match.groups!.value!.trim().toLowerCase();
    const includes = match.groups!.test!.toLowerCase() === 'includes';
    // Unlike a regular expression, `includes` ignores case.
    return (task) => text(task).toLowerCase().includes(value) === includes;
  }
  if ((match = REGEX_FILTER.exec(line))) {
    const text = TEXT[match.groups!.property!.toLowerCase()]!;
    const pattern = regex(match.groups!.pattern!, match.groups!.flags!);
    const matches = match.groups!.test!.toLowerCase() === 'matches';
    return (task) => pattern.test(text(task)) === matches;
  }
  if ((match = HAS_DATE_FILTER.exec(line))) {
    const name = `${match.groups!.field!.toLowerCase()} date`;
    const has = match.groups!.has!.toLowerCase() === 'has';
    return (task) => (task.date(name) !== undefined) === has;
  }
  if ((match = DATE_FILTER.exec(line))) {
    const name = `${match.groups!.field!.toLowerCase().replace(/s$/, '')} date`;
    const compare = COMPARISONS[(match.groups!.comparison ?? 'on').toLowerCase()]!;
    const date = filterDate(match.groups!.date!, today);
    // A task with no start date can start any time, so the plugin lets it through every `starts` filter.
    return (task) => {
      const value = task.date(name);
      return value ? compare(value, date) : name === 'start date';
    };
  }
  throw new UnsupportedQuery(`'${line}' is not supported`);
}

/** A regular expression from a query, `/pattern/flags`, as the plugin reads it: JavaScript's own. */
function regex(pattern: string, flags: string): RegExp {
  for (const flag of flags) {
    if (!REGEX_FLAGS.has(flag)) throw new UnsupportedQuery(`/${pattern}/${flags}: the ${flag} flag is not supported`);
  }
  try {
    return new RegExp(pattern, [...new Set(flags)].join(''));
  } catch (error) {
    throw new UnsupportedQuery(`/${pattern}/${flags}: ${(error as Error).message}`);
  }
}

/** A date in a filter: `2026-10-28`, `today`, `yesterday`, `tomorrow`, `14 days ago` or `in 2 weeks`. */
function filterDate(text: string, today: string): string {
  const value = text.trim().toLowerCase();
  const named: Record<string, number> = { yesterday: -1, today: 0, tomorrow: 1 };
  if (Object.hasOwn(named, value)) return addDays(today, named[value]!);
  if (validDate(value)) return value;
  const match = RELATIVE_DATE.exec(value);
  if (match && Boolean(match.groups!.in) !== Boolean(match.groups!.ago)) {
    const days = Number(match.groups!.count) * (match.groups!.unit === 'week' ? 7 : 1);
    return addDays(today, match.groups!.in ? days : -days);
  }
  throw new UnsupportedQuery(
    `date '${value}' is not supported; use YYYY-MM-DD, today, yesterday, tomorrow, '14 days ago' or 'in 2 weeks'`,
  );
}

const priority = (task: Task) => PRIORITIES[task.fields.priority ?? ''] ?? NO_PRIORITY;

/** The plugin's urgency score, from a task's due, scheduled and start dates and its priority. */
function urgency(task: Task, today: string): number {
  let score = priority(task)[2];
  const due = task.date('due date');
  if (due) {
    const overdue = daysBetween(due, today);
    // Full weight from a week overdue; from a week overdue to two weeks ahead, falling linearly to a fifth.
    if (overdue >= 7) score += 12.0;
    else if (overdue >= -14) score += 12.0 * (((overdue + 14) * 0.8) / 21 + 0.2);
    else score += 12.0 * 0.2;
  }
  const scheduled = task.date('scheduled date');
  if (scheduled && scheduled <= today) score += 5.0;
  const start = task.date('start date');
  if (start && start > today) score -= 3.0;
  return score;
}

type SortValue = boolean | number | string | readonly SortValue[];

function compare(a: SortValue, b: SortValue): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
      const order = compare(a[i] as SortValue, b[i] as SortValue);
      if (order !== 0) return order;
    }
    return a.length - b.length;
  }
  if (typeof a === 'boolean' || typeof b === 'boolean') return Number(a) - Number(b);
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const [x, y] = [String(a), String(b)];
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Text as the plugin orders it: ignoring case, with numbers in number order (`2` before `10`). */
function natural(text: string): SortValue[] {
  return text.split(/(\d+)/).map((part, index) => (index % 2 ? Number(part) : part.toLowerCase()));
}

/** What `sort by <name>` sorts on, ascending. */
function sortKey(name: string, today: string): (task: Task) => SortValue {
  if (name === 'status') return (task) => task.done;
  if (name === 'status.type') return (task) => STATUS_TYPES[task.status] ?? 1;
  if (name === 'priority') return (task) => priority(task)[1];
  if (name === 'urgency') return (task) => -urgency(task, today);
  const text = TEXT[name];
  if (text) return (task) => natural(text(task));
  const field = `${name} date`;
  // Tasks without the date go after the rest, as in the plugin.
  return (task) => {
    const date = task.date(field);
    return date ? [0, date] : [1, ''];
  };
}

function sortTasks(tasks: readonly Task[], sorts: readonly [string, boolean][], today: string): Task[] {
  let ordered = [...tasks];
  // The last sort first: the sort is stable, so earlier sorts take precedence.
  for (const [name, reverse] of [...sorts, ...DEFAULT_SORTS].reverse()) {
    const key = sortKey(name, today);
    const keys = new Map(ordered.map((task) => [task, key(task)]));
    ordered = ordered.sort((a, b) => (reverse ? -1 : 1) * compare(keys.get(a)!, keys.get(b)!));
  }
  return ordered;
}

type GroupKey = string | Note;

/** The group `group by <name>` puts a task in. */
function groupKey(name: string, task: Task): GroupKey {
  if (name === 'folder') return task.folder;
  // By note, not by name, so that notes with one name in two folders each get a group linking to them.
  if (name === 'filename') return task.note;
  if (name === 'path') return task.note.path.replace(/\.md$/, '');
  return task.heading || '(No heading)';
}

const groupOrder = (key: GroupKey): SortValue =>
  typeof key === 'string' ? natural(key) : [natural(key.name), natural(key.path)];

/**
 * A group's label, a heading as the plugin shows it (h4, then h5 and h6 for groups within groups). It is a heading
 * for assistive technology only, so that a page's "On this page" does not list every group. HTML, with a note's link
 * at its URL, since Markdown inside HTML is not read.
 */
function groupLabel(key: GroupKey, depth: number, vault: Vault): string {
  const attributes = `class="umccr-tasks-group" role="heading" aria-level="${Math.min(4 + depth, 6)}"`;
  if (typeof key === 'string') return `<div ${attributes}>${escapeHtml(key)}</div>`;
  return `<div ${attributes}><a href="${escapeHtml(vault.url(key))}">${escapeHtml(key.name)}</a></div>`;
}

function decode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** A relative link written in `note`, rewritten to reach the same place from `page`. */
function rebase(url: string, note: Note, page: Note): string | undefined {
  if (!url || url.startsWith('/') || SCHEME.test(url)) return undefined;
  const hash = url.indexOf('#');
  const [path, anchor] = hash < 0 ? [url, undefined] : [url.slice(0, hash), url.slice(hash + 1)];
  const target = path ? posix.normalize(posix.join(note.folder || '.', decode(path))) : note.source;
  return linkPath(posix.relative(page.folder || '.', target) || '.') + (anchor === undefined ? '' : `#${anchor}`);
}

/** A task's description as Markdown for `page`, with its links reaching what they reach in the task's note. */
function description(task: Task, page: Note, vault: Vault): string {
  let text = task.description;
  if (page !== task.note) text = rewriteLinks(text, (url) => rebase(url, task.note, page));
  return mapProse(text, (part) =>
    part.replace(WIKILINK, (whole, embed: string, inner: string) => {
      if (!embed) {
        try {
          return wikilinkToMarkdown(inner, task.note, vault, page);
        } catch (error) {
          if (!(error instanceof LinkError) && !(error instanceof WikilinkError)) throw error;
        }
      }
      // The task's own note reports the link. Here it is text, escaped so that the page's own wikilink step skips it.
      return escapeLabel(whole);
    }),
  );
}

/** A field as the plugin shows it: `➕ 2026-09-25`, or in short mode `➕` alone, with the value on hover. */
function field(name: string, emoji: string, value: string, short: boolean): string {
  let [shownEmoji, shownValue] = [emoji, value];
  if (name === 'priority') [shownEmoji, shownValue] = [value, PRIORITIES[value]![0]];
  const title = escapeHtml(`${name[0]!.toUpperCase()}${name.slice(1)}: ${shownValue}`);
  const shown = short || name === 'priority' ? shownEmoji : `${shownEmoji} ${shownValue}`;
  return `<span class="umccr-task-field" title="${title}">${escapeHtml(shown)}</span>`;
}

/** The link to the task's note, at its heading: the note's name and the heading, or in short mode 🔗. */
function backlink(task: Task, page: Note, short: boolean): string {
  let url = Vault.relativeUrl(page, task.note);
  if (task.heading) url += `#${headingAnchor(task.heading)}`;
  let where = task.note.name;
  if (task.heading && task.heading !== where) where += ` > ${task.heading}`;
  if (short) return `<span class="umccr-task-link">[🔗](${url} "${where.replace(/"/g, "'")}")</span>`;
  return `(<span class="umccr-task-link">[${escapeLabel(where)}](${url})</span>)`;
}

/** A task as a list item: its checkbox, description and fields, and the link to it. */
function taskItem(task: Task, page: Note, vault: Vault, query: Query): string {
  const parts = [description(task, page, vault)];
  for (const [name, emoji] of FIELDS) {
    const value = task.fields[name];
    if (value !== undefined && !query.hidden.has(name)) parts.push(field(name, emoji, value, query.short));
  }
  if (!query.hidden.has('backlink')) parts.push(backlink(task, page, query.short));
  // Non-breaking spaces keep the fields and the link with the description's last word, never alone on a line.
  return `- [${task.done ? 'x' : ' '}] ${parts.filter(Boolean).join(' ')}`;
}

/** The tasks a query finds, as Markdown for `page`: group labels, lists, and a note on where they came from. */
export function renderQuery(query: Query, page: Note, vault: Vault, tasks: readonly Task[], today: string): string {
  let found = sortTasks(
    tasks.filter((task) => query.filters.every((each) => each(task))),
    query.sorts,
    today,
  );
  if (query.limit !== undefined) found = found.slice(0, query.limit);
  const blocks: string[] = [];
  let listed = 0;

  const add = (group: readonly Task[], depth: number): void => {
    if (depth === query.groups.length) {
      const shown = query.groupLimit === undefined ? group : group.slice(0, query.groupLimit);
      listed += shown.length;
      blocks.push(shown.map((task) => taskItem(task, page, vault, query)).join('\n'));
      return;
    }
    const [name, reverse] = query.groups[depth]!;
    const groups = new Map<GroupKey, Task[]>();
    for (const task of group) {
      const key = groupKey(name, task);
      groups.set(key, [...(groups.get(key) ?? []), task]);
    }
    const keys = [...groups.keys()].sort((a, b) => (reverse ? -1 : 1) * compare(groupOrder(a), groupOrder(b)));
    for (const key of keys) {
      blocks.push(groupLabel(key, depth, vault));
      add(groups.get(key)!, depth + 1);
    }
  };

  let footer = "Generated from the notes' tasks when the site was built.";
  if (found.length > 0) {
    add(found, 0);
    if (!query.hidden.has('task count')) footer = `${listed} task${listed === 1 ? '' : 's'}. ${footer}`;
  } else {
    blocks.push('*No matching tasks.*');
  }
  blocks.push(`<p class="umccr-base-note">${footer}</p>`);
  return blocks.join('\n\n');
}

/** Each ```` ```tasks ```` block at the top level of the note, as what it finds in `tasks`, the vault's. */
export function renderTasks(
  text: Mapped,
  note: Note,
  vault: Vault,
  tasks: readonly Task[],
  report: Report,
  today: string,
): Mapped {
  const edits: Edit[] = [];
  for (const { index, segment } of segmentsAt(text.text)) {
    // A block in a list or a callout stays a code sample, as a Bases block does.
    if (!(segment.fenced && segment.info.trim() === 'tasks' && segment.level === 0)) continue;
    let query: Query;
    try {
      query = parseQuery(fencedBody(segment), today);
    } catch (error) {
      if (!(error instanceof UnsupportedQuery)) throw error;
      report.problem(lineAt(text, index), `Tasks block: ${error.message}`);
      continue;
    }
    // Blank lines around it: a list cannot interrupt a paragraph.
    edits.push({ start: index, end: index + segment.text.length, text: `\n${renderQuery(query, note, vault, tasks, today)}\n\n` });
  }
  return applyEdits(text, edits);
}
