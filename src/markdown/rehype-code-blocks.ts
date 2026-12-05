/**
 * Code blocks as today's theme draws them: dark, highlighted, under a header that names the block's `title="…"` or
 * its language, with a button that copies the code (src/scripts/code-copy.ts). Shell blocks are headed "terminal",
 * plain text has no header, and a few languages are named in lower case, as `CODE_TITLES` in v0.3's build.py had
 * them. A ```mermaid block keeps its text, in <pre class="mermaid">, for src/scripts/mermaid.ts to draw.
 *
 * Shiki highlights with CSS variables for its colours, which src/styles/code.css sets, so one highlighting serves both
 * colour schemes and no colour is written into a page twice.
 */
import type { Element, ElementContent, Root } from 'hast';
import { toString } from 'hast-util-to-string';
import { bundledLanguagesInfo, createCssVariablesTheme, createHighlighter, type Highlighter } from 'shiki';
import { visit } from 'unist-util-visit';

import { iconElement } from './remark-callouts.ts';

const THEME = createCssVariablesTheme({ name: 'umccr', variablePrefix: '--umccr-code-' });
// A shell command's words in the text's colour, as Pygments left them in v0.3, and a diff's lines in its colours.
THEME.tokenColors = [
  ...(THEME.tokenColors ?? []),
  { scope: ['string.unquoted.argument.shell', 'entity.name.command', 'constant.other.option'], settings: { foreground: 'var(--umccr-code-foreground)' } },
  { scope: ['markup.deleted', 'punctuation.definition.deleted'], settings: { foreground: 'var(--umccr-code-deleted)' } },
  { scope: ['markup.inserted', 'punctuation.definition.inserted'], settings: { foreground: 'var(--umccr-code-inserted)' } },
];

/** Headers that are not the language's own name. A block with no language, or plain text, has none. */
const TITLES: Record<string, string> = {
  text: '',
  txt: '',
  plain: '',
  plaintext: '',
  ...Object.fromEntries(['bash', 'sh', 'shell', 'shellscript', 'zsh', 'console', 'shellsession'].map((name) => [name, 'terminal'])),
  ...Object.fromEntries(
    Object.entries({
      css: ['css'],
      diff: ['diff'],
      html: ['html'],
      ini: ['ini'],
      json: ['json', 'jsonc'],
      javascript: ['javascript', 'js', 'mjs', 'cjs'],
      makefile: ['makefile', 'make'],
      markdown: ['markdown', 'md'],
      python: ['python', 'py'],
      sql: ['sql'],
      toml: ['toml'],
      typescript: ['typescript', 'ts', 'mts', 'cts'],
      yaml: ['yaml', 'yml'],
    }).flatMap(([title, names]) => names.map((name) => [name, title])),
  ),
};

/** Every language and alias Shiki has, to its id and its name for people. */
const LANGUAGES = new Map(
  bundledLanguagesInfo.flatMap((language) =>
    [language.id, ...(language.aliases ?? [])].map((alias) => [alias, { id: language.id, name: language.name }] as const),
  ),
);

let highlighter: Promise<Highlighter> | undefined;

async function highlight(code: string, language: string | undefined): Promise<ElementContent> {
  highlighter ??= createHighlighter({ themes: [THEME], langs: [] });
  const shiki = await highlighter;
  const known = language === undefined ? undefined : LANGUAGES.get(language);
  if (known && !shiki.getLoadedLanguages().includes(known.id)) await shiki.loadLanguage(known.id as never);
  const root = shiki.codeToHast(code, {
    lang: known?.id ?? 'text',
    theme: 'umccr',
    transformers: [
      {
        // A diff's removed and added lines, marked so the stylesheet tints them.
        line(line, number) {
          if (known?.id !== 'diff') return;
          const first = code.split('\n')[number - 1]?.[0];
          if (first === '-' || first === '+') this.addClassToHast(line, first === '-' ? 'umccr-code__deleted' : 'umccr-code__inserted');
        },
      },
    ],
  });
  const pre = root.children.find((child): child is Element => child.type === 'element' && child.tagName === 'pre')!;
  // Shiki's own class and colours: the block's look is the theme's, and its colours come from CSS.
  pre.properties = { className: ['umccr-code__pre'], tabIndex: 0 };
  return pre;
}

/** The block's header: its `title="…"`, else what its language is called. */
export function codeTitle(language: string | undefined, meta: string | undefined): string {
  const title = meta ? /(?:^|\s)title=(?:"([^"]*)"|'([^']*)')/.exec(meta) : null;
  if (title) return title[1] ?? title[2] ?? '';
  if (language === undefined) return '';
  const lower = language.toLowerCase();
  if (lower in TITLES) return TITLES[lower]!;
  return LANGUAGES.get(lower)?.name ?? language;
}

export function rehypeCodeBlocks() {
  return async (tree: Root) => {
    const blocks: { pre: Element; index: number; parent: Element | Root }[] = [];
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'pre' || index === undefined || !parent) return;
      const code = node.children.find((child): child is Element => child.type === 'element' && child.tagName === 'code');
      if (code) blocks.push({ pre: node, index, parent: parent as Element | Root });
    });
    for (const { pre, index, parent } of blocks) {
      const code = pre.children.find((child): child is Element => child.type === 'element' && child.tagName === 'code')!;
      const classes = Array.isArray(code.properties.className) ? code.properties.className.map(String) : [];
      const language = classes.find((name) => name.startsWith('language-'))?.slice('language-'.length);
      const meta = (code.data as { meta?: string } | undefined)?.meta;
      const text = toString(code).replace(/\n$/, '');
      if (language === 'mermaid') {
        parent.children[index] = {
          type: 'element',
          tagName: 'pre',
          properties: { className: ['mermaid'] },
          children: [{ type: 'element', tagName: 'code', properties: {}, children: [{ type: 'text', value: text }] }],
        };
        continue;
      }
      const title = codeTitle(language, meta);
      const copy: Element = {
        type: 'element',
        tagName: 'button',
        properties: { type: 'button', className: ['umccr-code__copy'], title: 'Copy to clipboard', ariaLabel: 'Copy to clipboard' },
        children: [iconElement('copy', 'umccr-code__copy-icon'), ...(title ? [{ type: 'element' as const, tagName: 'span', properties: {}, children: [{ type: 'text' as const, value: 'Copy' }] }] : [])],
      };
      parent.children[index] = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['umccr-code', ...(title ? ['umccr-code--titled'] : [])], ...(language ? { dataLanguage: language } : {}) },
        children: [
          ...(title
            ? [{ type: 'element' as const, tagName: 'div', properties: { className: ['umccr-code__title'] }, children: [{ type: 'text' as const, value: title }] }]
            : []),
          copy,
          await highlight(text, language?.toLowerCase()),
        ],
      };
    }
  };
}
