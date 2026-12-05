#!/usr/bin/env node
/**
 * The look of v1.0.0 beside v0.3's, page by page: builds one site with both toolkits, takes each page at phone, tablet
 * and desktop widths in both colour schemes, and writes the pairs side by side, with an index.html to page through.
 *
 *   node scripts/dev/compare-look.ts [--site examples/showcase] [--out build/compare] [--pages a/,b/] [--widths 390,1440]
 *
 * v0.3 builds the site from a mkdocs.yml written from its docs-site.yml, whose `nav` is MkDocs's own. v0.3 is the
 * Python toolkit in the `v0.3` worktree beside this one (`make install` there), or the `umccr-docs` that
 * UMCCR_DOCS_V03 names. Pages are served as https://docs.umccr.org/<slug>/ from the built files, so nothing is
 * published and nothing leaves this computer. It drives the Chrome installed here (Playwright's `chrome` channel).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { type Browser, chromium, type Page } from 'playwright-core';
import { parse, stringify } from 'yaml';

import { docsDir, loadSiteConfig } from '../config/site-config.ts';
import { DOCS_ORIGIN } from '../lib/slug.ts';
import { TOOLKIT_ROOT } from '../stage/stage.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
};

const { values } = parseArgs({
  options: {
    site: { type: 'string', default: 'examples/showcase' },
    out: { type: 'string', default: 'build/compare' },
    pages: { type: 'string' },
    widths: { type: 'string', default: '390,960,1440' },
    schemes: { type: 'string', default: 'light,dark' },
  },
});
const siteDir = resolve(TOOLKIT_ROOT, values.site);
const out = resolve(TOOLKIT_ROOT, values.out);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, { cwd: TOOLKIT_ROOT, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed`);
}

const v03 = process.env.UMCCR_DOCS_V03 || resolve(TOOLKIT_ROOT, '../v0.3/.venv/bin/umccr-docs');
if (!existsSync(v03)) {
  throw new Error(`No v0.3 toolkit at ${v03}: run \`make install\` in the v0.3 worktree, or set UMCCR_DOCS_V03`);
}

/** The site's settings as the mkdocs.yml v0.3 reads, in `out`: the same pages, nav and links. */
function mkdocsConfig(settings: string): string {
  const config = loadSiteConfig(settings);
  const raw = parse(readFileSync(settings, 'utf8')) as { nav?: unknown };
  const docs = docsDir(config);
  const file = join(out, 'mkdocs.yml');
  const repoRoot = spawnSync('git', ['-C', docs, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim();
  writeFileSync(
    file,
    stringify({
      site_name: config.title,
      ...(config.description ? { site_description: config.description } : {}),
      site_url: `${DOCS_ORIGIN}/${config.slug}/`,
      ...(config.repository
        ? { repo_url: config.repository, edit_uri: `blob/${config.branch}/${relative(repoRoot, docs)}/` }
        : {}),
      docs_dir: relative(out, docs),
      ...(raw.nav ? { nav: raw.nav } : {}),
    }),
  );
  return file;
}

const built = { old: join(out, 'v0.3'), new: join(out, 'v1') };
run(v03, ['build', '--config', mkdocsConfig(join(siteDir, 'docs-site.yml')), '--site-dir', built.old]);
run(process.execPath, [join(TOOLKIT_ROOT, 'scripts/cli.ts'), 'build', '--config', join(siteDir, 'docs-site.yml'), '--site-dir', built.new]);

const site = JSON.parse(readFileSync(join(TOOLKIT_ROOT, 'src/data/site.json'), 'utf8')) as { slug: string; routes: Record<string, string> };
const pages = values.pages?.split(',') ?? [...new Set(Object.values(site.routes).filter((route) => route === '' || route.endsWith('/')))].sort();

/** A tab that loads the site's pages from `root`, as https://docs.umccr.org/<slug>/. */
async function tab(browser: Browser, root: string, width: number, scheme: 'light' | 'dark'): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: scheme });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://docs.umccr.org' || !url.pathname.startsWith(`/${site.slug}/`)) return route.fulfill({ status: 404, body: '' });
    let file = join(root, normalize(decodeURIComponent(url.pathname.slice(site.slug.length + 2))));
    try {
      if (statSync(file).isDirectory()) file = join(file, 'index.html');
      return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
  return page;
}

async function shot(page: Page, path: string): Promise<Buffer> {
  await page.goto(`https://docs.umccr.org/${site.slug}/${path}`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(250);
  // The window as tall as the page, rather than Chrome's full-page capture, which repeats a sticky header.
  const viewport = page.viewportSize()!;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: viewport.width, height: Math.max(height, 900) });
  const png = await page.screenshot();
  await page.setViewportSize(viewport);
  return png;
}

/** The two screenshots side by side, labelled, as one PNG. */
async function sideBySide(browser: Browser, left: Buffer, right: Buffer): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  const image = (data: Buffer, label: string) =>
    `<figure><figcaption>${label}</figcaption><img src="data:image/png;base64,${data.toString('base64')}"></figure>`;
  await page.setContent(
    `<style>body{margin:0;display:flex;gap:16px;background:#e879f9;align-items:flex-start}figure{margin:0;flex-shrink:0;position:relative}
     img{display:block}figcaption{position:absolute;top:0;left:0;padding:2px 8px;background:#000c;color:#fff;font:14px sans-serif}</style>
     ${image(left, 'v0.3')}${image(right, 'v1.0.0')}`,
  );
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
  const size = await page.evaluate(() => ({ width: document.body.scrollWidth, height: document.body.scrollHeight }));
  await page.setViewportSize(size);
  const png = await page.screenshot({ fullPage: true });
  await page.close();
  return png;
}

const browser = await chromium.launch({ channel: 'chrome' });
const written: string[] = [];
for (const scheme of values.schemes.split(',') as ('light' | 'dark')[]) {
  for (const width of values.widths.split(',').map(Number)) {
    const [old, current] = await Promise.all([tab(browser, built.old, width, scheme), tab(browser, built.new, width, scheme)]);
    for (const path of pages) {
      const name = `${(path.replace(/\/$/, '') || 'home').replaceAll('/', '_')}-${width}-${scheme}.png`;
      writeFileSync(join(out, name), await sideBySide(browser, await shot(old, path), await shot(current, path)));
      written.push(name);
    }
    await Promise.all([old.close(), current.close()]);
  }
}
await browser.close();

writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><title>v0.3 and v1.0.0 side by side</title>
   <style>body{font:14px system-ui;margin:1rem}img{max-width:100%;border:1px solid #ccc}</style>
   <h1>${site.slug}: v0.3 and v1.0.0</h1>${written.map((name) => `<h2>${name}</h2><img src="${name}" loading="lazy">`).join('\n')}`,
);
console.log(`${written.length} comparisons in ${out}/index.html`);
