// The port of tests/test_publish.py: publishing a site and its documents, against an S3 that lives in memory.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { GetParameterCommand } from '@aws-sdk/client-ssm';
import { describe, expect, it } from 'vitest';

import { parameter, sessionPolicy } from '../scripts/publish/aws.ts';
import {
  cacheControlFor,
  IMMUTABLE,
  isPage,
  MARKER_NAME,
  publish,
  publishDocuments,
  REVALIDATE,
  type S3,
} from '../scripts/publish/publish.ts';

interface StoredObject {
  body: string;
  contentType?: string | undefined;
  cacheControl?: string | undefined;
}

/** S3 in memory: the commands publish sends, in order, and the objects they leave. */
class FakeS3 implements S3 {
  readonly objects = new Map<string, StoredObject>();
  readonly calls: string[] = [];

  constructor(keys: Record<string, string> = {}) {
    for (const [key, body] of Object.entries(keys)) this.objects.set(key, { body });
  }

  send = async (command: any): Promise<any> => {
    const input = command.input;
    if (command instanceof PutObjectCommand) {
      this.calls.push(`put ${input.Key}`);
      const body = Buffer.isBuffer(input.Body) ? input.Body.toString('utf8') : String(input.Body);
      this.objects.set(input.Key, { body, contentType: input.ContentType, cacheControl: input.CacheControl });
      return {};
    }
    if (command instanceof GetObjectCommand) {
      const object = this.objects.get(input.Key);
      if (!object) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
      return { Body: { transformToString: async () => object.body } };
    }
    if (command instanceof ListObjectsV2Command) {
      const keys = [...this.objects.keys()].filter((key) => key.startsWith(input.Prefix)).sort();
      return { Contents: keys.map((Key) => ({ Key })), IsTruncated: false };
    }
    if (command instanceof DeleteObjectsCommand) {
      for (const { Key } of input.Delete.Objects) {
        this.calls.push(`delete ${Key}`);
        this.objects.delete(Key);
      }
      return {};
    }
    throw new Error(`unexpected ${command.constructor.name}`);
  };
}

function folder(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'umccr-docs-publish-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const SITE = { 'index.html': '<p>home</p>', 'guide/index.html': '<p>guide</p>', '_astro/page.abc123.js': 'x' };
const quiet = () => {};

describe('publish', () => {
  it('uploads, then prunes, then writes the marker', async () => {
    const s3 = new FakeS3({ 'sites/s/old/index.html': 'old', 'sites/s/index.html': 'x', 'sites/other/index.html': 'y' });
    const counts = await publish(folder(SITE), 'bucket', 's', { s3, log: quiet, provenance: { commit: 'abc' } });
    expect(counts).toEqual({ uploaded: 3, deleted: 1 });
    expect(s3.calls.slice(-2)).toEqual(['delete sites/s/old/index.html', `put sites/s/${MARKER_NAME}`]);
    expect(s3.objects.has('sites/other/index.html')).toBe(true);
    const marker = JSON.parse(s3.objects.get(`sites/s/${MARKER_NAME}`)!.body);
    expect(marker).toMatchObject({ slug: 's', files: 3, deleted: 1, commit: 'abc' });
    expect(marker.published).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$/);
  });

  it('sets each file’s cache and content type', async () => {
    const s3 = new FakeS3();
    await publish(folder(SITE), 'bucket', 's', { s3, log: quiet });
    expect(s3.objects.get('sites/s/index.html')).toMatchObject({
      contentType: 'text/html; charset=utf-8',
      cacheControl: REVALIDATE,
    });
    expect(s3.objects.get('sites/s/_astro/page.abc123.js')).toMatchObject({ cacheControl: IMMUTABLE });
    expect(cacheControlFor('pagefind/pagefind.js')).toBe(REVALIDATE);
  });

  it('refuses to delete most of a site’s pages, unless told to', async () => {
    const stale = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`sites/s/old-${i}.html`, 'x']));
    await expect(publish(folder(SITE), 'bucket', 's', { s3: new FakeS3(stale), log: quiet })).rejects.toThrow(
      'Publishing would delete 10 of the 10 pages under sites/s/',
    );
    const s3 = new FakeS3(stale);
    await publish(folder(SITE), 'bucket', 's', { s3, log: quiet, allowMassDelete: true });
    expect([...s3.objects.keys()].filter((key) => key.includes('old-'))).toEqual([]);
  });

  it('replaces every other file without asking while the pages stay, as a site moving from v0.3 does', async () => {
    // /orcasonar/ as v0.3.3 published it: 9 pages, and 50 of Material's assets, its search index and sitemaps.
    const v03 = Object.fromEntries([
      ...['index.html', 'guide/index.html'].map((page) => [`sites/s/${page}`, 'x']),
      ...Array.from({ length: 50 }, (_, i) => [`sites/s/assets/javascripts/bundle-${i}.js`, 'x']),
      [`sites/s/${MARKER_NAME}`, '{}'],
    ]);
    const s3 = new FakeS3(v03);
    expect(await publish(folder(SITE), 'bucket', 's', { s3, log: quiet })).toEqual({ uploaded: 3, deleted: 50 });
    expect([...s3.objects.keys()].filter((key) => key.includes('/assets/'))).toEqual([]);
    expect(isPage('sites/s/guide/index.html')).toBe(true);
    expect(isPage('sites/s/pagefind/fragment/en_1a2b.pf_fragment')).toBe(false);
  });

  it('refuses an empty site, a bad slug, a bad bucket and a site holding the marker', async () => {
    const s3 = new FakeS3();
    await expect(publish(folder({ 'a.html': 'x' }), 'b', 's', { s3, log: quiet })).rejects.toThrow('has no index.html');
    await expect(publish(folder(SITE), 'b', 'Bad Slug', { s3, log: quiet })).rejects.toThrow('must be lowercase');
    await expect(publish(folder(SITE), 'b/c', 's', { s3, log: quiet })).rejects.toThrow('is not a bucket name');
    await expect(publish(folder({ ...SITE, [MARKER_NAME]: '{}' }), 'b', 's', { s3, log: quiet })).rejects.toThrow(
      'the publisher writes it',
    );
  });

  it('changes nothing on a dry run', async () => {
    const s3 = new FakeS3({ 'sites/s/index.html': 'x', 'sites/s/guide/index.html': 'x', 'sites/s/gone.html': 'x' });
    const lines: string[] = [];
    await publish(folder(SITE), 'bucket', 's', { s3, dryRun: true, log: (line) => lines.push(line) });
    expect(s3.calls).toEqual([]);
    expect(lines).toContain('would delete sites/s/gone.html');
  });

  it('records the release, skips an older one, and publishes the same or a newer one', async () => {
    const s3 = new FakeS3();
    await publish(folder(SITE), 'bucket', 's', { s3, log: quiet, release: 7 });
    expect(JSON.parse(s3.objects.get(`sites/s/${MARKER_NAME}`)!.body).release).toBe(7);
    const lines: string[] = [];
    expect(await publish(folder(SITE), 'bucket', 's', { s3, release: 6, log: (line) => lines.push(line) })).toEqual({
      uploaded: 0,
      deleted: 0,
      skipped: 1,
    });
    expect(lines).toEqual(['Skipping release 6 of s: release 7 is already live']);
    expect((await publish(folder(SITE), 'bucket', 's', { s3, log: quiet, release: 7 })).uploaded).toBe(3);
    expect((await publish(folder(SITE), 'bucket', 's', { s3, log: quiet, release: 8 })).uploaded).toBe(3);
  });
});

describe('publishDocuments', () => {
  const KB = { 'index.md': '# Home', 'index.md.metadata.json': '{}', 'guide.md': '# Guide', 'guide.md.metadata.json': '{}' };

  it('mirrors the export into the site’s folder', async () => {
    const s3 = new FakeS3({ 'docs/s/index.md': 'x', 'docs/s/guide.md': 'x', 'docs/s/gone.md': 'x', 'docs/other/a.md': 'x' });
    expect(await publishDocuments(folder(KB), 'ingest', 's', { s3, log: quiet })).toEqual({ uploaded: 4, deleted: 1 });
    expect(s3.objects.get('docs/s/guide.md')!.contentType).toBe('text/markdown; charset=utf-8');
    expect(s3.objects.get('docs/s/guide.md.metadata.json')!.contentType).toBe('application/json');
    expect(s3.objects.has('docs/s/gone.md')).toBe(false);
    expect(s3.objects.has('docs/other/a.md')).toBe(true);
  });

  it('refuses to delete most documents without permission, and an empty export', async () => {
    const stale = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`docs/s/old-${i}.md`, 'x']));
    await expect(publishDocuments(folder(KB), 'ingest', 's', { s3: new FakeS3(stale), log: quiet })).rejects.toThrow(
      'Publishing would delete 10 of the 10 documents',
    );
    await expect(publishDocuments(folder({ 'a.json': '{}' }), 'ingest', 's', { s3: new FakeS3(), log: quiet })).rejects.toThrow(
      'has no documents',
    );
  });
});

describe('the publisher session', () => {
  it('reaches one site only', () => {
    const policy = sessionPolicy('orcasonar');
    expect(JSON.stringify(policy)).toContain('arn:aws:s3:::*/sites/orcasonar/*');
    expect(JSON.stringify(policy)).toContain('arn:aws:s3:::*/docs/orcasonar/*');
    expect(JSON.stringify(policy)).not.toMatch(/sites\/\*|docs\/\*/);
    expect(() => sessionPolicy('../x')).toThrow('must be lowercase');
  });

  it('reads a missing parameter as undefined, and lets other errors through', async () => {
    const ssm = (error?: Error) => ({
      send: async (command: unknown) => {
        expect(command).toBeInstanceOf(GetParameterCommand);
        if (error) throw error;
        return { Parameter: { Value: 'bucket-name' } };
      },
    });
    expect(await parameter(ssm(), '/docs/content-bucket-name')).toBe('bucket-name');
    const missing = Object.assign(new Error('missing'), { name: 'ParameterNotFound' });
    expect(await parameter(ssm(missing), '/x')).toBeUndefined();
    await expect(parameter(ssm(Object.assign(new Error('denied'), { name: 'AccessDeniedException' })), '/x')).rejects.toThrow(
      'denied',
    );
  });
});
