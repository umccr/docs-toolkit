/**
 * A heading's permanent link, as today's theme has it: a `¶` after the heading's text, shown when the reader points at
 * the heading. It runs after Astro's heading ids (astro.config.mjs). The `¶` is drawn by the stylesheet rather than
 * written as text: Astro names each heading in "On this page" from all the text inside it, links included.
 */
import type { Root } from 'hast';
import { visit } from 'unist-util-visit';

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

export function rehypeHeadingLinks() {
  return (tree: Root) => {
    visit(tree, 'element', (node) => {
      if (!HEADINGS.has(node.tagName) || typeof node.properties.id !== 'string') return;
      node.children.push({
        type: 'element',
        tagName: 'a',
        properties: { className: ['umccr-headerlink'], href: `#${node.properties.id}`, title: 'Permanent link', ariaLabel: 'Permanent link' },
        children: [],
      });
    });
  };
}
