// The port of verify's cases in tests/test_build_and_verify.py, with v1's rule for the theme's scripts.
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { secrets, verifySite } from '../scripts/verify/verify-site.ts';

const THEME = '<script type="module" src="/s/_astro/page.abc123.js"></script>';

/** A built site with the files every site has, and `files` on top. */
function site(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'umccr-docs-verify-'));
  const all: Record<string, string> = {
    'index.html': `<html><head>${THEME}<script src="/s/_astro/theme.def456.js"></script></head><body>Home</body></html>`,
    '404.html': `<html><head>${THEME}</head><body>Not found</body></html>`,
    '_astro/page.abc123.js': 'export {};',
    '_astro/theme.def456.js': '/* theme */',
    'pagefind/pagefind.js': 'export {};',
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const page = (head: string) => `<html><head>${head}</head><body>x</body></html>`;

describe('verifySite', () => {
  it('passes a site as the toolkit builds it', () => {
    expect(verifySite(site(), { slug: 's' })).toEqual([]);
    expect(verifySite(site())).toEqual([]);
  });

  it('requires the front page, the 404 page, search and the theme', () => {
    const root = mkdtempSync(join(tmpdir(), 'umccr-docs-verify-'));
    writeFileSync(join(root, 'index.html'), '<p>no theme</p>');
    expect(verifySite(root)).toEqual([
      '404.html is missing from the site root',
      'pagefind/pagefind.js is missing: the site has no search index',
      "index.html loads none of the theme's scripts: the site was not built by this toolkit",
    ]);
  });

  it('refuses files that must not be published', () => {
    const root = site({ 'a.js.map': '{}', '.env': 'X=1', 'deep/credentials': 'x', 'keys/server.pem': 'x' });
    symlinkSync('/etc/hosts', join(root, 'hosts'));
    expect(verifySite(root)).toEqual([
      '.env: hidden files are not published',
      'a.js.map: this kind of file must not be published',
      'deep/credentials: this kind of file must not be published',
      'hosts: symlinks are not published',
      'keys/server.pem: this kind of file must not be published',
    ]);
  });

  it('checks a file served as bytes as bytes, not as a document', () => {
    expect(verifySite(site({ 'diagram.svgz': '<svg><script>alert(1)</script></svg>' }))).toEqual([]);
    expect(verifySite(site({ 'diagram.svg': '<svg><script>alert(1)</script></svg>' }))).toEqual([
      'diagram.svg: a <script> element is not allowed',
    ]);
  });

  it.each([
    ['an inline script', '<script>alert(1)</script>'],
    ['a module with inline code', '<script type="module">alert(1)</script>'],
    ['a script from another host', '<script src="https://example.org/x.js"></script>'],
    ['a script from the site’s own files', '<script src="/s/images/x.js"></script>'],
    ['a script that is not there', '<script src="/s/_astro/missing.js"></script>'],
    ['a script with more than its src', '<script src="/s/_astro/page.abc123.js" integrity="x"></script>'],
    ['a script read as something else', '<script type="text/x-template" src="/s/_astro/page.abc123.js"></script>'],
    ['a script inside SVG', '<svg><script href="/s/_astro/page.abc123.js"/></svg>'],
    ['a script after a comment a browser ends early', '<!-- --!><script>alert(1)</script> -->'],
    ['a script whose path leaves the site', '<script src="/s/_astro/../../x.js"></script>'],
  ])('refuses %s', (_name, markup) => {
    const problems = verifySite(site({ 'guide/index.html': page(markup) }));
    expect(problems).toContain('guide/index.html: a <script> element is not allowed');
  });

  it('accepts the theme scripts by relative path too, with data attributes', () => {
    const markup = '<script src="../_astro/page.abc123.js" data-x="1"></script>';
    expect(verifySite(site({ 'guide/index.html': page(markup) }))).toEqual([]);
  });

  it('refuses scripts from another site', () => {
    const other = '<script type="module" src="/other/_astro/page.abc123.js"></script>';
    expect(verifySite(site({ 'guide/index.html': page(other) }), { slug: 's' })).toEqual([
      "pages load scripts from /other/, which is not this site's /s/",
    ]);
    expect(verifySite(site({ 'guide/index.html': page(other) }))).toEqual([
      'pages load scripts from more than one site: /other/, /s/',
    ]);
  });

  it('allows the AWS documentation examples', () => {
    const text = '<pre>aws_access_key_id = AKIAIOSFODNN7EXAMPLE\naws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY</pre>';
    expect(verifySite(site({ 'guide/index.html': page(THEME) + text }))).toEqual([]);
  });

  it('still reports what is not an example', () => {
    expect(secrets('AKIAIOSFODNN7EXAMPLE AKIAIOSFODNN7EXAMPLX')).toEqual(['an AWS access key ID']);
    // Synthetic: AWS's documented example key with a letter added, and a key's first line alone, in two parts so the
    // repository's own key check does not stop on this file.
    expect(secrets('aws_secret_access_key = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEYS"')).toEqual([ // pragma: allowlist secret
      'an AWS secret access key',
    ]);
    expect(secrets(['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' '))).toEqual(['a private key']);
    expect(secrets(`token ghp_${'a'.repeat(36)}`)).toEqual(['a GitHub token']);
  });
});
