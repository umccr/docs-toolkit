/** The notes in a vault, and how Obsidian resolves a wikilink's name to one of them: the port of vault.py. */
import { posix } from 'node:path';

export class Note {
  /** The note's file, relative to the docs folder, as it is in the vault. */
  readonly source: string;
  readonly frontmatter: Readonly<Record<string, unknown>>;
  /** The whole file, front matter too, for its tasks. */
  readonly text: string;

  constructor(source: string, frontmatter: Readonly<Record<string, unknown>> = {}, text = '') {
    this.source = source;
    this.frontmatter = frontmatter;
    this.text = text;
  }

  /** Obsidian's `file.name`: the file's name without `.md`, which is also what a wikilink names. */
  get name(): string {
    return posix.basename(this.source).replace(/\.[^.]*$/, '');
  }

  /** Obsidian's `file.folder`: the folder in the vault, `''` at its root. */
  get folder(): string {
    const folder = posix.dirname(this.source);
    return folder === '.' ? '' : folder;
  }

  get path(): string {
    return this.source;
  }
}

export class LinkError extends Error {
  readonly target: string;
  readonly candidates: readonly Note[];

  constructor(target: string, candidates: readonly Note[]) {
    super(
      candidates.length > 0
        ? `[[${target}]] is ambiguous: it matches ${candidates.map((note) => note.path).join(', ')}`
        : `[[${target}]] does not match any note`,
    );
    this.target = target;
    this.candidates = candidates;
  }
}

export interface VaultOptions {
  /** Folders whose note wins when a name matches notes in several (`obsidian.prefer_folders`). */
  preferFolders?: readonly string[];
  /** A note's URL on the site, `/<slug>/<its route>`, for links the adapter writes as HTML. */
  url?: (note: Note) => string;
}

export class Vault {
  readonly notes: readonly Note[];
  readonly preferFolders: readonly string[];
  readonly #url: (note: Note) => string;
  readonly #byName = new Map<string, Note[]>();

  constructor(notes: readonly Note[], { preferFolders = [], url = (note) => note.source }: VaultOptions = {}) {
    this.notes = notes;
    this.preferFolders = preferFolders;
    this.#url = url;
    for (const note of notes) {
      const key = note.name.toLowerCase();
      this.#byName.set(key, [...(this.#byName.get(key) ?? []), note]);
    }
  }

  /**
   * The note a wikilink's target names, as Obsidian resolves it: by file name, or by the end of its path when the
   * target has a folder. When a name matches notes in several folders, `preferFolders` decide, then a match in the
   * linking note's own folder. Throws a LinkError otherwise.
   */
  resolve(target: string, from?: Note): Note {
    const cleaned = target.trim().replace(/\.md$/, '').replace(/^\/+|\/+$/g, '');
    let candidates: Note[];
    if (cleaned.includes('/')) {
      const suffix = cleaned.toLowerCase();
      candidates = this.notes.filter((note) => {
        const stem = note.source.replace(/\.[^./]*$/, '').toLowerCase();
        return stem === suffix || stem.endsWith(`/${suffix}`);
      });
    } else {
      candidates = [...(this.#byName.get(cleaned.toLowerCase()) ?? [])];
    }
    if (candidates.length === 1) return candidates[0]!;
    if (candidates.length === 0) throw new LinkError(target, []);
    for (const folder of this.preferFolders) {
      const preferred = candidates.filter((note) => note.folder === folder);
      if (preferred.length === 1) return preferred[0]!;
    }
    if (from !== undefined) {
      const local = candidates.filter((note) => note.folder === from.folder);
      if (local.length === 1) return local[0]!;
    }
    throw new LinkError(target, candidates);
  }

  /** A note's URL on the site, for HTML, where links are left as they are written. */
  url(note: Note): string {
    return this.#url(note);
  }

  /**
   * The link from one note to another as Markdown: the path between their files, which the site resolves to the
   * other's URL (src/markdown/remark-links.ts), percent-encoded so a name with spaces or brackets stays one link.
   */
  static relativeUrl(from: Note, to: Note): string {
    return linkPath(posix.relative(posix.dirname(from.source), to.source) || posix.basename(to.source));
  }
}

/** A path as a link's destination: each part percent-encoded, parentheses too, as Python's quote() wrote it. */
export function linkPath(path: string): string {
  return path
    .split('/')
    .map((part) => encodeURIComponent(part).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/');
}
