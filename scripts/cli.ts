#!/usr/bin/env node
/**
 * umccr-docs: checks, builds, exports and publishes docs.umccr.org sites with Astro and Starlight.
 *
 *   umccr-docs check [--config docs-site.yml] [--slug <slug>]
 *   umccr-docs build [--config docs-site.yml] [--slug <slug>] [--site-dir site]
 *   umccr-docs serve [--config docs-site.yml]
 *   umccr-docs verify-site <site-dir> [--slug <slug>]
 *   umccr-docs export-kb [--config docs-site.yml] [--slug <slug>] [--out kb] [--commit <sha>]
 *   umccr-docs publish <site-dir> --slug <slug> (--role-arn <arn> | --bucket <name>) [--release <n>] [--documents <dir>]
 *   umccr-docs fetch <owner/repo> [--branch <branch>]
 *
 * check, build and serve stage the site into this project (scripts/stage/stage.ts), then have Astro build it,
 * collecting every problem the Markdown steps find, so one run reports them all. docs-platform's site pipeline runs
 * check, build, verify-site and export-kb, then publish once for each stage.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, watch } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { S3Client } from '@aws-sdk/client-s3';

import { CONFIG_FILE, docsDir, loadSiteConfig, type SiteConfig } from './config/site-config.ts';
import { fetchSite } from './dev/fetch.ts';
import { exportKb } from './export/export-kb.ts';
import { checkingAnchors } from './lib/anchors.ts';
import { DocsError } from './lib/errors.ts';
import { collectingProblems, printProblems } from './lib/problems.ts';
import {
  DOCS_CONTENT_BUCKET_PARAMETER,
  ORCASONAR_INGEST_BUCKET_PARAMETER,
  parameter,
  publisherClients,
  requireSlug,
} from './publish/aws.ts';
import { liveRelease, provenanceFromEnvironment, publish, publishDocuments, type S3 } from './publish/publish.ts';
import { stage, TOOLKIT_ROOT } from './stage/stage.ts';
import { verifySite } from './verify/verify-site.ts';

const USAGE = `usage: umccr-docs <command> [options]

commands:
  check                check docs-site.yml and every page, and report every problem
  build                check, then build the site into --site-dir
  serve                preview the site on http://localhost:4321/<slug>/, staging it again when a file changes
  verify-site <dir>    check a built site before it is published
  export-kb            export the pages as documents for OrcaSonar's knowledge base, into --out
  publish <dir>        upload a built site to its folder in the docs bucket, and its documents to OrcaSonar
  fetch <owner/repo>   clone a site's repository into .sites/ for a preview, or update the clone there

options:
  --config <file>              the site's settings (default: ${CONFIG_FILE})
  --slug <slug>                the site's slug; it must be the one in the settings
  --site-dir <dir>             where build puts the site (default: site)
  --out <dir>                  where export-kb puts the documents (default: kb)
  --commit <sha>               the commit the site was built from, recorded with each document
  --role-arn <arn>             publish as the stage's docs-publisher role, narrowed to the site (the site pipeline does)
  --bucket <name>              the docs bucket; read from SSM when --role-arn is given
  --release <n>                publish only when no newer release of the site is live
  --documents <dir>            an export-kb folder to publish to OrcaSonar first
  --documents-bucket <name>    OrcaSonar's ingest bucket; read from SSM by default
  --allow-mass-delete          let publish delete more than half of a site's pages or documents
  --dry-run                    say what publish would do, and change nothing
  --branch <branch>            the branch fetch clones (default: the repository's own)
  --version                    the toolkit's version`;

/** The options each command takes, beyond --help. */
const COMMAND_OPTIONS: Record<string, string[]> = {
  check: ['config', 'slug'],
  build: ['config', 'slug', 'site-dir'],
  serve: ['config'],
  'verify-site': ['slug'],
  'export-kb': ['config', 'slug', 'out', 'commit'],
  publish: ['slug', 'role-arn', 'bucket', 'release', 'documents', 'documents-bucket', 'allow-mass-delete', 'dry-run'],
  fetch: ['branch'],
};
/** The commands that take a folder or repository after their name. */
const WITH_ARGUMENT = new Set(['verify-site', 'publish', 'fetch']);

// pnpm runs a package's scripts in the package's folder: paths given on the command line are relative to where it ran.
const CWD = process.env.INIT_CWD || process.cwd();

/** The exit code, or undefined while the preview server runs. */
async function main(argv: string[]): Promise<number | undefined> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: 'string' },
      slug: { type: 'string' },
      'site-dir': { type: 'string' },
      out: { type: 'string' },
      commit: { type: 'string' },
      'role-arn': { type: 'string' },
      bucket: { type: 'string' },
      release: { type: 'string' },
      documents: { type: 'string' },
      'documents-bucket': { type: 'string' },
      'allow-mass-delete': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      branch: { type: 'string' },
      version: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.version) {
    const { version } = JSON.parse(readFileSync(join(TOOLKIT_ROOT, 'package.json'), 'utf8')) as { version: string };
    console.log(`umccr-docs ${version}`);
    return 0;
  }
  const [command, ...rest] = positionals;
  const allowed = command === undefined ? undefined : COMMAND_OPTIONS[command];
  const argumentCount = command !== undefined && WITH_ARGUMENT.has(command) ? 1 : 0;
  if (values.help || allowed === undefined || rest.length !== argumentCount) {
    console.error(USAGE);
    return values.help ? 0 : 2;
  }
  const given = Object.keys(values).filter((name) => values[name as keyof typeof values] !== undefined);
  const others = given.filter((name) => name !== 'help' && !allowed.includes(name));
  if (others.length > 0) {
    throw new DocsError(`${command} does not take ${others.map((name) => `--${name}`).join(', ')}`);
  }
  const argument = rest[0];
  const slug = values.slug;
  const loadConfig = () => loadSiteConfig(resolve(CWD, values.config ?? CONFIG_FILE));

  switch (command) {
    case 'check': {
      const config = loadConfig();
      await check(config, slug);
      console.log(`${config.title}: no problems`);
      return 0;
    }
    case 'build': {
      const config = loadConfig();
      const siteDir = resolve(CWD, values['site-dir'] ?? 'site');
      await build(config, slug, siteDir);
      console.log(`Built ${config.title} into ${siteDir}`);
      return 0;
    }
    case 'serve':
      await serve(loadConfig());
      return undefined;
    case 'verify-site': {
      const siteDir = resolve(CWD, argument!);
      const problems = verifySite(siteDir, slug === undefined ? {} : { slug });
      if (problems.length > 0) throw new DocsError(`${argument} is not safe to publish:`, problems);
      console.log(`${argument} passed the pre-publish checks`);
      return 0;
    }
    case 'export-kb': {
      const config = loadConfig();
      exportKb(config, slug ?? config.slug, resolve(CWD, values.out ?? 'kb'), { commit: values.commit ?? '' });
      return 0;
    }
    case 'publish':
      await publishCommand(resolve(CWD, argument!), values);
      return 0;
    default: {
      const fetched = fetchSite(argument!, TOOLKIT_ROOT, values.branch === undefined ? {} : { branch: values.branch });
      const config = join(fetched.folder, CONFIG_FILE);
      console.log(`${fetched.action === 'cloned' ? 'Cloned' : 'Updated'} ${argument} in ${fetched.folder}.`);
      console.log(
        existsSync(join(TOOLKIT_ROOT, config))
          ? `Preview it: pnpm umccr-docs serve --config ${config}`
          : `It has no ${CONFIG_FILE} yet: pnpm umccr-docs check --config ${config} prints its mkdocs.yml written as one.`,
      );
      return 0;
    }
  }
}

interface PublishValues {
  slug?: string | undefined;
  'role-arn'?: string | undefined;
  bucket?: string | undefined;
  release?: string | undefined;
  documents?: string | undefined;
  'documents-bucket'?: string | undefined;
  'allow-mass-delete'?: boolean | undefined;
  'dry-run'?: boolean | undefined;
}

/** `publish`: the documents to OrcaSonar first, when given, then the site, unless a newer release is already live. */
async function publishCommand(siteDir: string, values: PublishValues): Promise<void> {
  const slug = values.slug;
  if (slug === undefined) throw new DocsError('publish needs --slug');
  requireSlug(slug);
  if (!values.bucket && !values['role-arn']) {
    throw new DocsError("Pass --bucket, or --role-arn to publish as the stage's docs-publisher role");
  }
  let release: number | undefined;
  if (values.release !== undefined) {
    release = Number(values.release);
    if (!/^\d+$/.test(values.release) || !Number.isSafeInteger(release)) {
      throw new DocsError(`--release must be a whole number (found '${values.release}')`);
    }
  }

  let s3: S3;
  let ssm: Awaited<ReturnType<typeof publisherClients>>['ssm'] | undefined;
  if (values['role-arn']) {
    ({ s3, ssm } = await publisherClients(values['role-arn'], slug));
  } else {
    s3 = new S3Client({});
  }
  const bucket = values.bucket ?? (ssm ? await parameter(ssm, DOCS_CONTENT_BUCKET_PARAMETER) : undefined);
  if (!bucket) throw new DocsError(`${DOCS_CONTENT_BUCKET_PARAMETER} is missing here; deploy the hosting stack first`);

  // The newer release wins, for documents too: check before writing anything.
  if (release !== undefined) {
    const live = await liveRelease(s3, bucket, slug);
    if (live !== undefined && live > release) {
      console.log(`Skipping release ${release} of ${slug}: release ${live} is already live`);
      return;
    }
  }
  const allowMassDelete = values['allow-mass-delete'] ?? false;
  const dryRun = values['dry-run'] ?? false;

  if (values.documents) {
    const documentsBucket =
      values['documents-bucket'] ?? (ssm ? await parameter(ssm, ORCASONAR_INGEST_BUCKET_PARAMETER) : undefined);
    if (documentsBucket) {
      const counts = await publishDocuments(resolve(CWD, values.documents), documentsBucket, slug, {
        s3,
        allowMassDelete,
        dryRun,
      });
      console.log(`Exported ${counts.uploaded} files to OrcaSonar, deleted ${counts.deleted} stale ones`);
    } else {
      console.error(
        `warning: ${ORCASONAR_INGEST_BUCKET_PARAMETER} does not exist in this account, so OrcaSonar is not deployed ` +
          'here yet; the documents were not exported',
      );
    }
  }

  const counts = await publish(siteDir, bucket, slug, {
    s3,
    allowMassDelete,
    dryRun,
    provenance: provenanceFromEnvironment(),
    ...(release === undefined ? {} : { release }),
  });
  console.log(`Uploaded ${counts.uploaded} files, deleted ${counts.deleted} stale objects`);
}

/** Stages the site and builds it into `outDir`, failing with every problem found. */
async function stageAndBuild(config: SiteConfig, slug: string | undefined, outDir: string, quiet: boolean) {
  const staged = stage({ config, ...(slug === undefined ? {} : { slug }) });
  for (const warning of staged.warnings) console.error(`warning: ${warning}`);
  // Astro writes parts of the build beside where it runs, and they import this project's packages.
  process.chdir(TOOLKIT_ROOT);
  const { build: astroBuild } = await import('astro');
  // Astro keeps each page as it rendered it, and renders a page again only when its file changes: the Markdown steps
  // would not see an unchanged page, and its problems would go unreported. Each build starts with an empty cache.
  const cacheDir = mkdtempSync(join(tmpdir(), 'umccr-docs-cache-'));
  let failure: unknown;
  const {
    result: { problems: anchorProblems },
    problems,
  } = await collectingProblems(() =>
    // Links to headings are checked once every page is rendered (scripts/lib/anchors.ts).
    checkingAnchors(async () => {
      try {
        await astroBuild({ root: TOOLKIT_ROOT, outDir, cacheDir, logLevel: quiet ? 'error' : 'warn' });
      } catch (error) {
        failure = error;
      } finally {
        rmSync(cacheDir, { recursive: true, force: true });
      }
    }),
  );
  if (problems.length > 0 || anchorProblems.length > 0 || failure !== undefined) {
    rmSync(outDir, { recursive: true, force: true });
    const details = [...problems, ...anchorProblems].sort(byFileAndLine);
    if (failure !== undefined) details.push(failure instanceof Error ? failure.message : String(failure));
    throw new DocsError(`${details.length === 1 ? 'A problem' : `${details.length} problems`} in ${config.title}:`, details);
  }
  return staged;
}

/** Problems in the order of the files and lines they are at: `docs/a.md:8: …` before `docs/a.md:10: …`. */
function byFileAndLine(a: string, b: string): number {
  const place = (problem: string) => {
    const [, file = problem, line = '0'] = /^([^:]+?)(?::(\d+))?: /.exec(problem) ?? [];
    return { file, line: Number(line) };
  };
  const left = place(a);
  const right = place(b);
  return left.file === right.file ? left.line - right.line : left.file < right.file ? -1 : 1;
}

async function check(config: SiteConfig, slug: string | undefined): Promise<void> {
  const scratch = mkdtempSync(join(tmpdir(), 'umccr-docs-check-'));
  try {
    await stageAndBuild(config, slug, scratch, true);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function build(config: SiteConfig, slug: string | undefined, siteDir: string): Promise<void> {
  const outDir = join(TOOLKIT_ROOT, 'dist');
  rmSync(outDir, { recursive: true, force: true });
  await stageAndBuild(config, slug, outDir, false);
  if (resolve(siteDir) === resolve(outDir)) return;
  rmSync(siteDir, { recursive: true, force: true });
  mkdirSync(dirname(siteDir), { recursive: true });
  try {
    renameSync(outDir, siteDir);
  } catch {
    // On another file system: copy instead.
    cpSync(outDir, siteDir, { recursive: true });
    rmSync(outDir, { recursive: true, force: true });
  }
}

/** Astro's preview server, with the site staged again a moment after any of its files changes. */
async function serve(config: SiteConfig): Promise<void> {
  const restage = () => {
    try {
      for (const warning of stage({ config }).warnings) console.error(`warning: ${warning}`);
    } catch (error) {
      console.error(error instanceof DocsError ? error.report() : error);
    }
  };
  restage();
  const docs = docsDir(config);
  let timer: NodeJS.Timeout | undefined;
  if (existsSync(docs)) {
    watch(docs, { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(restage, 300);
    });
  }
  // Problems are printed as they are found, rather than stopping the server.
  printProblems((problem) => console.error(`problem: ${problem}`));
  process.chdir(TOOLKIT_ROOT);
  const { dev } = await import('astro');
  // An empty cache, so every page is rendered, and checked, when the server starts (see stageAndBuild).
  const cacheDir = mkdtempSync(join(tmpdir(), 'umccr-docs-cache-'));
  process.on('exit', () => rmSync(cacheDir, { recursive: true, force: true }));
  await dev({ root: TOOLKIT_ROOT, cacheDir });
}

main(process.argv.slice(2)).then(
  (code) => {
    // Astro can leave timers behind after a build; the preview server keeps running until it is stopped.
    if (code !== undefined) process.exit(code);
  },
  (error: unknown) => {
    console.error(error instanceof DocsError ? `error: ${error.report()}` : error);
    process.exit(1);
  },
);
