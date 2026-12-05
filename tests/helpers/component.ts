// A component's markup for tests in a DOM: its template, with the site's values put in and its icons as empty SVGs,
// so a test of a script runs against the markup the site serves.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function componentHtml(name: string, values: Record<string, string> = {}): string {
  // A path from the repository's root, where Vitest runs: a DOM environment's own URL resolves no file URLs.
  const source = readFileSync(join(process.cwd(), 'src', 'components', `${name}.astro`), 'utf8');
  const template = source
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/<script>[\s\S]*?<\/script>/g, '')
    .replace(/<Icon\b[^>]*\/>/g, '<svg></svg>');
  return template.replace(/\{([\w.]+)\}/g, (expression, key: string) => {
    if (!(key in values)) throw new Error(`${name}.astro: no value for ${expression}`);
    return values[key]!;
  });
}
