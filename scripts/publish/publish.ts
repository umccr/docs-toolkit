/**
 * `umccr-docs publish`: a built site to `s3://<bucket>/sites/<slug>/`, and its exported documents to OrcaSonar's ingest
 * bucket under `docs/<slug>/`. The port of publish.py.
 *
 * The site pipeline's publish steps assume `docs-publisher` narrowed to one site (aws.ts), so this code cannot reach
 * another site even if it tried; the guards here make mistakes loud before IAM has to stop them.
 *
 * Each publish carries the site's release number and compares it with the live marker first: an older release, such as
 * a retried run after a newer one went live, is skipped rather than published over it. The check is not a lock, so two
 * publishes of one site must never overlap; the site pipeline runs one release at a time for that reason.
 *
 * Order matters: every file is uploaded before anything is deleted, so a reader never finds a page missing mid-publish,
 * and the provenance marker `_publish.json` is written last.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';

import { DocsError } from '../lib/errors.ts';
import { contentTypeFor } from '../lib/media-types.ts';
import { requireSlug } from './aws.ts';

export const MARKER_NAME = '_publish.json';

export const IMMUTABLE = 'public, max-age=31536000, immutable';
export const REVALIDATE = 'no-cache';

/** Refuse to delete more than this share of a site's pages, or of its documents, unless told to. */
export const MASS_DELETE_RATIO = 0.5;

/**
 * A page of the site: what the mass-delete guard counts. The other files are named after their content and change with
 * any build, Astro's `_astro/` files and Pagefind's index, and a site moving from `v0.3` replaces all of Material's.
 */
export function isPage(key: string): boolean {
  return key.endsWith('.html');
}

/** Uploads at once: enough to publish a site in seconds, few enough not to be throttled. */
const UPLOADS_AT_ONCE = 8;

/** The part of an S3 client a publish uses: tests pass one of their own. */
export type S3 = Pick<S3Client, 'send'>;

export type Log = (line: string) => void;

/**
 * Astro names every file it writes into `_astro/` after its content, so they can be cached for a year. Everything else
 * is revalidated on every request, which is why a publish needs no cache invalidation.
 */
export function cacheControlFor(relative: string): string {
  return relative.startsWith('_astro/') ? IMMUTABLE : REVALIDATE;
}

/** Every file below `dir`, by its `/`-separated path, without symlinks. */
function localFiles(dir: string, prefix = ''): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const path = join(dir, relative);
    if (entry.isDirectory()) for (const [key, value] of localFiles(dir, relative)) files.set(key, value);
    else if (entry.isFile()) files.set(relative, path);
  }
  return new Map([...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

async function remoteKeys(s3: S3, bucket: string, prefix: string): Promise<Set<string>> {
  const keys = new Set<string>();
  let token: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    for (const item of page.Contents ?? []) if (item.Key) keys.add(item.Key);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

/**
 * What the marker records: the site pipeline's run (its variables and the CodeBuild build), or, for a publish run by
 * hand from a GitHub Actions job or a laptop, whatever that environment says.
 */
export function provenanceFromEnvironment(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  if (env.CODEBUILD_BUILD_ID) {
    return {
      repository: env.REPO ?? '',
      commit: env.COMMIT ?? '',
      run_id: env.CODEBUILD_BUILD_ID,
      stage: env.STAGE ?? '',
    };
  }
  return {
    repository: env.GITHUB_REPOSITORY ?? '',
    commit: env.GITHUB_SHA ?? '',
    ref: env.GITHUB_REF ?? '',
    run_id: env.GITHUB_RUN_ID ?? '',
    actor: env.GITHUB_ACTOR ?? '',
  };
}

/** The release number in the live marker, or undefined for a site never published by the site pipeline. */
export async function liveRelease(s3: S3, bucket: string, slug: string): Promise<number | undefined> {
  let text: string;
  try {
    const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: `sites/${slug}/${MARKER_NAME}` }));
    text = (await response.Body?.transformToString()) ?? '';
  } catch (error) {
    const name = (error as { name?: string }).name;
    if (name === 'NoSuchKey' || name === 'NotFound') return undefined;
    throw error;
  }
  try {
    const release = (JSON.parse(text) as { release?: unknown }).release;
    return Number.isInteger(release) ? (release as number) : undefined;
  } catch {
    return undefined;
  }
}

function requireBucket(bucket: string): void {
  if (!bucket || bucket.includes('/')) throw new DocsError(`'${bucket}' is not a bucket name`);
}

/** Runs `work` on each item, a few at a time, and fails as soon as one fails. */
async function eachAtOnce<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(UPLOADS_AT_ONCE, items.length) }, worker));
}

async function deleteKeys(s3: S3, bucket: string, keys: string[], what: string): Promise<void> {
  for (let start = 0; start < keys.length; start += 1000) {
    const batch = keys.slice(start, start + 1000);
    const response = await s3.send(
      new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }),
    );
    if (response.Errors && response.Errors.length > 0) {
      throw new DocsError(
        `Some stale ${what} could not be deleted`,
        response.Errors.map((error) => `${error.Key}: ${error.Code} ${error.Message}`),
      );
    }
  }
}

export interface PublishOptions {
  s3: S3;
  allowMassDelete?: boolean;
  dryRun?: boolean;
  provenance?: Record<string, string>;
  release?: number;
  log?: Log;
  now?: Date;
}

export interface Counts {
  uploaded: number;
  deleted: number;
  skipped?: number;
}

export async function publish(siteDir: string, bucket: string, slug: string, options: PublishOptions): Promise<Counts> {
  const { s3, allowMassDelete = false, dryRun = false, provenance = {}, release, log = console.log } = options;
  requireSlug(slug);
  requireBucket(bucket);
  if (!existsSync(join(siteDir, 'index.html')) || !statSync(join(siteDir, 'index.html')).isFile()) {
    throw new DocsError(`${siteDir} has no index.html; refusing to publish an empty or partial site`);
  }
  const prefix = `sites/${slug}/`;
  const local = localFiles(siteDir);
  if (local.has(MARKER_NAME)) throw new DocsError(`The site must not contain ${MARKER_NAME}; the publisher writes it`);

  if (release !== undefined) {
    const live = await liveRelease(s3, bucket, slug);
    if (live !== undefined && live > release) {
      log(`Skipping release ${release} of ${slug}: release ${live} is already live`);
      return { uploaded: 0, deleted: 0, skipped: 1 };
    }
  }

  const remote = await remoteKeys(s3, bucket, prefix);
  const wanted = new Set([...local.keys()].map((relative) => prefix + relative).concat(prefix + MARKER_NAME));
  const stale = [...remote].filter((key) => key.startsWith(prefix) && !wanted.has(key)).sort();
  const pages = [...remote].filter(isPage).length;
  const stalePages = stale.filter(isPage).length;
  if (pages > 0 && stalePages > pages * MASS_DELETE_RATIO && !allowMassDelete) {
    throw new DocsError(
      `Publishing would delete ${stalePages} of the ${pages} pages under ${prefix}. ` +
        'If that is intended (for example a restructure), rerun with --allow-mass-delete.',
    );
  }

  log(`${dryRun ? 'Would publish' : 'Publishing'} ${local.size} files to s3://${bucket}/${prefix}`);
  if (dryRun) {
    for (const key of stale) log(`would delete ${key}`);
    return { uploaded: 0, deleted: 0 };
  }

  await eachAtOnce([...local], async ([relative, path]) => {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: prefix + relative,
        Body: readFileSync(path),
        ContentType: contentTypeFor(relative),
        CacheControl: cacheControlFor(relative),
      }),
    );
  });
  await deleteKeys(s3, bucket, stale, 'objects');
  for (const key of stale) log(`deleted ${key}`);

  const marker = {
    slug,
    published: (options.now ?? new Date()).toISOString().replace(/\.\d{3}Z$/, '+00:00'),
    files: local.size,
    deleted: stale.length,
    ...(release === undefined ? {} : { release }),
    ...provenance,
  };
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: prefix + MARKER_NAME,
      Body: JSON.stringify(marker, null, 2),
      ContentType: 'application/json',
      CacheControl: REVALIDATE,
    }),
  );
  return { uploaded: local.size, deleted: stale.length };
}

/**
 * Mirrors an `export-kb` folder into `s3://<bucket>/docs/<slug>/`: uploads every document and metadata file, then
 * deletes what the export no longer has, so a page removed from the site leaves OrcaSonar's index too.
 */
export async function publishDocuments(
  kbDir: string,
  bucket: string,
  slug: string,
  options: Pick<PublishOptions, 's3' | 'allowMassDelete' | 'dryRun' | 'log'>,
): Promise<Counts> {
  const { s3, allowMassDelete = false, dryRun = false, log = console.log } = options;
  requireSlug(slug);
  requireBucket(bucket);
  if (!existsSync(kbDir) || !lstatSync(kbDir).isDirectory()) {
    throw new DocsError(`${kbDir} is not a directory; run umccr-docs export-kb first`);
  }
  const prefix = `docs/${slug}/`;
  const local = localFiles(kbDir);
  if (![...local.keys()].some((name) => name.endsWith('.md'))) {
    throw new DocsError(`${kbDir} has no documents; refusing to empty ${prefix}`);
  }
  const remote = await remoteKeys(s3, bucket, prefix);
  const stale = [...remote].filter((key) => !local.has(key.slice(prefix.length))).sort();
  if (remote.size > 0 && stale.length > remote.size * MASS_DELETE_RATIO && !allowMassDelete) {
    throw new DocsError(
      `Publishing would delete ${stale.length} of the ${remote.size} documents under ${prefix}. ` +
        'If that is intended, rerun with --allow-mass-delete.',
    );
  }
  log(`${dryRun ? 'Would export' : 'Exporting'} ${local.size} files to s3://${bucket}/${prefix}`);
  if (dryRun) return { uploaded: 0, deleted: 0 };

  await eachAtOnce([...local], async ([relative, path]) => {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: prefix + relative,
        Body: readFileSync(path),
        ContentType: relative.endsWith('.json') ? 'application/json' : 'text/markdown; charset=utf-8',
      }),
    );
  });
  await deleteKeys(s3, bucket, stale, 'documents');
  return { uploaded: local.size, deleted: stale.length };
}
