/**
 * The Obsidian adapter: a vault's notes as plain Markdown, which the site is built from and `export-kb` exports. The
 * port of v0.3's preprocess.py, in its order:
 *
 *   1. comments, `%%…%%`, removed
 *   2. Bases blocks as tables (bases.ts), and 3. Tasks blocks as task lists (tasks.ts), from the whole vault
 *   4. callouts, `> [!note]`, as `!!! note`, which staging writes as the theme's callouts (callouts.ts)
 *   5. wikilinks as Markdown links, relative to the note's file, as every link in a site is (links.ts)
 *   6. the properties card after the note's first heading (properties.ts)
 *
 * Each step keeps the line of the note every line came from (mapped.ts), so problems are reported at the vault's own
 * lines, the adapter's and those Astro finds later.
 */
import { applyEdits, type Mapped, mapped, proseEdits } from './mapped.ts';
import { renderBases } from './bases.ts';
import { convertCallouts } from './callouts.ts';
import { type Report, rewriteWikilinks } from './links.ts';
import { insertProperties } from './properties.ts';
import { renderTasks, type Task } from './tasks.ts';
import type { Note, Vault } from './vault.ts';

export { findTasks, localDate } from './tasks.ts';
export { Note, Vault } from './vault.ts';
export type { Report } from './links.ts';

const COMMENT = /%%[\s\S]*?%%/;

export interface VaultSettings {
  /** The front matter properties each note shows in its card. */
  properties: readonly string[];
  /** Text values' order in Bases sorts, lowest first. */
  sortOrders: Readonly<Record<string, string[]>>;
}

export interface Context {
  vault: Vault;
  /** Every task in the vault, which each Tasks block queries. */
  tasks: readonly Task[];
  settings: VaultSettings;
  /** Today, `YYYY-MM-DD`, for Tasks' relative dates. */
  today: string;
}

/** A note's body without its comments: what the rest of the adapter, and the check for refused syntax, read. */
export function removeComments(text: Mapped): Mapped {
  return applyEdits(text, proseEdits(text.text, COMMENT, () => ''));
}

/** A note's body, after its front matter, as the Markdown the site is built from. */
export function adaptNote(body: string, note: Note, context: Context, report: Report): Mapped {
  const { vault, tasks, settings, today } = context;
  let text = removeComments(mapped(body));
  text = renderBases(text, note, vault, settings.sortOrders, report);
  text = renderTasks(text, note, vault, tasks, report, today);
  text = convertCallouts(text);
  text = rewriteWikilinks(text, note, vault, report);
  return insertProperties(text, note, settings.properties, vault, report);
}
