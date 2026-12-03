import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

/**
 * Material's storage helpers, which the theme loads from a file (assets/umccr/material-scope.js) rather than writing
 * them into every page, so docs-platform's CSP can refuse inline scripts. Material writes the scope into the script;
 * the file reads it from its script element's data-md-scope.
 */

const SCRIPT = new URL('../../src/umccr_docs/theme/assets/umccr/material-scope.js', import.meta.url);

const run = (page, scope) => {
  const items = new Map();
  const context = {
    URL,
    JSON,
    location: new URL(page),
    document: { currentScript: { dataset: { mdScope: scope } } },
    localStorage: { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) },
  };
  runInNewContext(readFileSync(SCRIPT, 'utf8'), context);
  return { context, items };
};

test("the scope is the site's root, from a page's relative base", () => {
  const { context, items } = run('https://docs.umccr.org/example/guide/writing/', '../..');
  assert.equal(context.__md_scope.href, 'https://docs.umccr.org/example/');
  context.__md_set('__palette', { index: 1 });
  assert.deepEqual([...items.keys()], ['/example/.__palette']);
  assert.deepEqual(context.__md_get('__palette'), { index: 1 });
});

test('the 404 page, served at any path, names the root itself', () => {
  const { context } = run('https://docs.umccr.org/example/no/such/page/', '/example/');
  assert.equal(context.__md_scope.href, 'https://docs.umccr.org/example/');
});

test("the hash is Material's", () => {
  const { context } = run('https://docs.umccr.org/example/', '.');
  assert.equal(context.__md_hash('abc'), 96354);
});
