/**
 * A page's front matter, split from its body as MkDocs split it (mkdocs.utils.meta.get_data): a YAML mapping between
 * `---` lines at the very start, closed by `---` or `...`. YAML 1.1, as PyYAML reads it (scripts/lib/yaml.ts), so
 * `updated: 2026-11-05` is a date, `draft: yes` is true and `commit: 647e123` is text. Front matter that is not a valid
 * mapping stays part of the page, as MkDocs left it.
 */
import { parseDocument } from 'yaml';

import { PYYAML_OPTIONS } from '../lib/yaml.ts';

const FRONT_MATTER = /^-{3}[ \t]*\n(.*?\n)(?:\.{3}|-{3})[ \t]*\n/s;

export interface SplitPage {
  /** The page's front matter, or an empty mapping. */
  meta: Record<string, unknown>;
  /** The Markdown after the front matter: the whole page when it has none. */
  body: string;
  /** How many lines the front matter took, so a line of the body can be found in the file. */
  lines: number;
  /** Why front matter at the start of the page was left in it, if it was. */
  invalid?: string;
}

export function splitFrontMatter(text: string): SplitPage {
  const match = FRONT_MATTER.exec(text);
  if (!match) return { meta: {}, body: text, lines: 0 };
  const document = parseDocument(match[1]!, { ...PYYAML_OPTIONS, prettyErrors: false });
  if (document.errors.length > 0) {
    return { meta: {}, body: text, lines: 0, invalid: `its front matter is not valid YAML: ${document.errors[0]!.message}` };
  }
  const meta: unknown = document.toJS();
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) {
    return { meta: {}, body: text, lines: 0, invalid: 'its front matter is not a mapping of keys to values' };
  }
  return {
    meta: meta as Record<string, unknown>,
    body: text.slice(match[0].length),
    lines: match[0].split('\n').length - 1,
  };
}
