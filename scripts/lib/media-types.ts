/**
 * The Content-Type each published file is served with, and which of those a browser opens as a document that can run
 * script. Staging, `verify-site` and `publish` all decide with this, so a file is checked as what it is served as,
 * whatever its extension.
 */
import { extname } from 'node:path';

import { lookup } from 'mime-types';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.gz': 'application/gzip',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

// A compressed file such as x.svgz is served as bytes: without a Content-Encoding no browser can open it.
const COMPRESSED = new Set(['.gz', '.br', '.z', '.bz2', '.xz', '.zst', '.svgz']);

// Types a browser parses as a document, where markup can run script: HTML, and XML in any of its forms.
const DOCUMENT_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'text/xml',
  'application/xml',
  'text/xsl',
]);

export function isDocument(contentType: string): boolean {
  const mediaType = contentType.split(';', 1)[0]!.trim().toLowerCase();
  return DOCUMENT_TYPES.has(mediaType) || mediaType.endsWith('+xml');
}

export function contentTypeFor(path: string): string {
  const suffix = extname(path).toLowerCase();
  const known = CONTENT_TYPES[suffix];
  if (known) return known;
  if (COMPRESSED.has(suffix)) return 'application/octet-stream';
  const guessed = lookup(path);
  if (!guessed) return 'application/octet-stream';
  // Documents are served as UTF-8, the encoding they are checked in, so no declaration inside one can change it.
  return isDocument(guessed) ? `${guessed}; charset=utf-8` : guessed;
}
