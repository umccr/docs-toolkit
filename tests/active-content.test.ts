// The port of tests/test_active_content.py: every case it had, unchanged, and the cases the port's parser needed.
import { describe, expect, it } from 'vitest';

import {
  BASE,
  EMBED,
  ENTITY,
  HANDLER,
  SCRIPT,
  SCRIPT_URL,
  STYLESHEET,
  decodeDocument,
  unsafeHtml,
} from '../scripts/lib/active-content.ts';

describe('unsafeHtml', () => {
  it.each([
    ['<SCRIPT src=x></SCRIPT>', [SCRIPT]],
    ['<svg><script href="x.js"/></svg>', [SCRIPT]],
    ['<iframe src=x></iframe>', [EMBED]],
    ['<base href="/other-site/">', [BASE]],
    ['<img src="x" onerror="steal()">', [HANDLER]],
    ['<img/src="x"/onerror=steal()>', [HANDLER]],
    ['<a href="javascript:alert(1)">x</a>', [SCRIPT_URL]],
    ['<a href="&#106;avascript:alert(1)">x</a>', [SCRIPT_URL]],
    ['<a href=" java\tscript:alert(1)">x</a>', [SCRIPT_URL]],
    ['<a href="VBScript:x">x</a>', [SCRIPT_URL]],
    ['<form action="javascript:alert(1)"><button>x</button></form>', [SCRIPT_URL]],
    ['<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>', [SCRIPT_URL]],
    ['<svg><a><animate attributeName="href" values="x;javascript:alert(1)"/></a></svg>', [SCRIPT_URL]],
    ['<svg><set attributeName="onmouseover" to="alert(1)"/></svg>', [HANDLER]],
    ['<?xml-stylesheet type="text/xsl" href="x.xsl"?><svg/>', [STYLESHEET]],
    ['<!DOCTYPE svg [<!ENTITY x "&#60;script&#62;">]><svg>&x;</svg>', [ENTITY]],
    // Named entities a browser decodes in attributes, which XML would not.
    ['<a href="javascript&colon;alert(1)">x</a>', [SCRIPT_URL]],
  ])('detects what can run code: %s', (html, expected) => {
    expect(unsafeHtml(html)).toEqual(expected);
  });

  it.each([
    // A browser parses <style> and <title> inside SVG as markup, and can end a comment at `--!>`.
    '<svg><style><img src=x onerror=alert(1)></style></svg>',
    '<svg><title><img src=x onerror=alert(1)></title></svg>',
    '<!-- --!><img src=x onerror=alert(1)> -->',
    '<![CDATA[<img src=x onerror=alert(1)>]]>',
    // The parser reads CDATA inside SVG as text, as a browser does; it is read as markup anyway, as before.
    '<svg><![CDATA[<img src=x onerror=alert(1)>]]></svg>',
    // The other elements the parser reads as text, and ones never closed.
    '<textarea><img src=x onerror=alert(1)></textarea>',
    '<xmp><img src=x onerror=alert(1)></xmp>',
    '<noembed><img src=x onerror=alert(1)></noembed>',
    '<svg><style><img src=x onerror=alert(1)>',
  ])('reads what a browser may parse as markup: %s', (html) => {
    expect(unsafeHtml(html)).toEqual([HANDLER]);
  });

  it.each([
    '<p><a href="https://example.org" title="javascript: the good parts">x</a></p>',
    '<p><img alt="diagram" src="diagram.png" width="300"></p>',
    '<a class="md-button" href="../guide/" target="_blank">Guide</a>',
    '<pre><code>&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>',
    '<input type="checkbox" disabled checked><label for="__tabbed_1_1">Tab</label>',
    // Escaped markup stays text, in a title as anywhere else.
    '<svg><title>&lt;img src=x onerror=alert(1)&gt;</title></svg>',
    '<style>.note::before { content: "<"; }</style><p>after</p>',
  ])('lets ordinary content pass: %s', (html) => {
    expect(unsafeHtml(html)).toEqual([]);
  });

  it('reports each kind once, in order', () => {
    const html = '<img src=x onerror=a()><a href="javascript:b()">x</a><img src=y onload=c()>';
    expect(unsafeHtml(html)).toEqual([HANDLER, SCRIPT_URL]);
  });

  it('lets theme pages carry scripts, but nothing else', () => {
    const page = '<script>__md_scope=new URL("..",location)</script><a href=x onclick=y()>x</a>';
    expect(unsafeHtml(page, { scriptAllowed: () => true })).toEqual([HANDLER]);
  });
});

describe('decodeDocument', () => {
  const utf16 = (text: string, byteOrderMark: boolean): Uint8Array => {
    const bytes = new Uint8Array((text.length + (byteOrderMark ? 1 : 0)) * 2);
    const view = new DataView(bytes.buffer);
    [...(byteOrderMark ? '﻿' : ''), ...text].forEach((c, i) => view.setUint16(i * 2, c.charCodeAt(0), true));
    return bytes;
  };

  it.each([
    ['UTF-8', new TextEncoder().encode('<svg/>'), '<svg/>'],
    ['UTF-8 with a byte order mark', new TextEncoder().encode('﻿<p>café</p>'), '<p>café</p>'],
    // A UTF-16 document, with its byte order mark or without, and anything that is not UTF-8, is refused.
    ['UTF-16', utf16('<svg><script>alert(1)</script></svg>', true), undefined],
    ['UTF-16 without a byte order mark', utf16('<svg><script>alert(1)</script></svg>', false), undefined],
    ['Latin-1', Uint8Array.from([0x3c, 0x70, 0x3e, 0x63, 0x61, 0x66, 0xe9, 0x3c, 0x2f, 0x70, 0x3e]), undefined],
  ])('reads documents as UTF-8 or not at all: %s', (_, data, text) => {
    expect(decodeDocument(data)).toEqual(text);
  });
});
