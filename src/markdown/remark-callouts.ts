/**
 * Callouts: `:::note[Title]` and the rest of Material's kinds, as today's theme draws them. Staging writes MkDocs'
 * `!!! note "Title"` and `??? note` this way too (scripts/stage/admonitions.ts), so both read the same.
 *
 *   :::warning[Before you push]          an aside: its icon, "Before you push:", then the text
 *   :::info[Folded detail]{collapsible}  a <details>, closed; with `open` as well, open
 *   :::note{notitle}                     no title, as MkDocs' `!!! note ""`
 *
 * A directive of any other name is left for Starlight, which writes it back as the text it was.
 */
import type { ElementContent } from 'hast';
import type { BlockContent, DefinitionContent, Paragraph, PhrasingContent, Root } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import { visit } from 'unist-util-visit';

import { ICONS, type IconName } from '../lib/icons.ts';

/** Each kind's colour and icon, as Material groups its admonition types and today's theme colours them. */
const KINDS: Record<string, { colour: string; icon: IconName }> = {};
const add = (colour: string, icon: IconName, ...names: string[]) => {
  for (const name of names) KINDS[name] = { colour, icon };
};
add('blue', 'info', 'note', 'info', 'todo', 'seealso');
add('blue', 'checklist', 'abstract', 'summary', 'tldr');
add('green', 'lightBulb', 'tip', 'hint', 'important');
add('green', 'checkCircle', 'success', 'check', 'done');
add('amber', 'alert', 'warning', 'caution', 'attention');
add('amber', 'question', 'question', 'help', 'faq');
add('red', 'zap', 'danger', 'error');
add('red', 'xCircle', 'failure', 'fail', 'missing');
add('red', 'bug', 'bug');
add('violet', 'beaker', 'example');
add('slate', 'quote', 'quote', 'cite');

export const CALLOUT_KINDS: readonly string[] = Object.keys(KINDS);

/** An inline SVG icon, as hast, for markup the Markdown steps write. */
export function iconElement(name: IconName, className: string): ElementContent {
  return {
    type: 'element',
    tagName: 'svg',
    properties: { className: [className], viewBox: '0 0 16 16', fill: 'currentColor', ariaHidden: 'true', focusable: 'false' },
    children: ICONS[name].map((d) => ({ type: 'element', tagName: 'path', properties: { d }, children: [] })),
  };
}

export function remarkCallouts() {
  return (tree: Root) => {
    // Innermost first, so a callout inside another is drawn before the outer one takes its children.
    const found: { node: ContainerDirective; parent: { children: unknown[] } }[] = [];
    visit(tree, 'containerDirective', (node: ContainerDirective, _index, parent) => {
      if (KINDS[node.name] && parent) found.push({ node, parent });
    });
    for (const { node, parent } of found.reverse()) {
      const kind = KINDS[node.name]!;
      const index = parent.children.indexOf(node);
      const attributes = node.attributes ?? {};
      const [first, ...rest] = node.children;
      const labelled = first?.type === 'paragraph' && first.data?.directiveLabel === true;
      const body = (labelled ? rest : node.children) as (BlockContent | DefinitionContent)[];
      const label: PhrasingContent[] = labelled
        ? (first as Paragraph).children
        : [{ type: 'text', value: node.name[0]!.toUpperCase() + node.name.slice(1) }];
      const hasTitle = !('notitle' in attributes) && label.length > 0;
      const icon = { type: 'umccrIcon', data: { hName: 'span', hChildren: [iconElement(kind.icon, 'umccr-callout__icon')] } };
      const className = ['umccr-callout', `umccr-callout--${kind.colour}`, `umccr-callout--${node.name}`];

      const callout =
        'collapsible' in attributes
          ? {
              type: 'umccrCallout',
              data: {
                hName: 'details',
                hProperties: { className, ...('open' in attributes ? { open: true } : {}) },
              },
              children: [
                {
                  type: 'umccrSummary',
                  data: { hName: 'summary', hProperties: { className: ['umccr-callout__title'] } },
                  children: [icon, ...(hasTitle ? label : [{ type: 'text', value: '' }])],
                },
                ...body,
              ],
            }
          : {
              type: 'umccrCallout',
              data: { hName: 'aside', hProperties: { className } },
              // Material draws the icon with the title, so a callout without a title has neither.
              children: [
                ...(hasTitle ? [icon] : []),
                ...(hasTitle
                  ? [{ type: 'paragraph', data: { hProperties: { className: ['umccr-callout__title'] } }, children: label }]
                  : []),
                ...body,
              ],
            };
      parent.children.splice(index, 1, callout);
    }
  };
}
