/**
 * Each table in a box that scrolls sideways when the table is wider than the page, so the page itself never does
 * (src/styles/typeset.css), as today's theme wraps them.
 */
import type { Element, Root } from 'hast';
import { visit } from 'unist-util-visit';

export function rehypeTables() {
  return (tree: Root) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'table' || index === undefined || !parent) return;
      if (parent.type === 'element' && (parent as Element).properties.className?.toString() === 'umccr-table') return;
      parent.children[index] = { type: 'element', tagName: 'div', properties: { className: ['umccr-table'] }, children: [node] };
    });
  };
}
