/**
 * Diagrams: each ```mermaid block (src/markdown/rehype-code-blocks.ts) is drawn when the page opens, with Mermaid in
 * its strict security mode, loaded only on a page that has one. A drawing that still holds anything the build refuses
 * in a page stays as its text, as does one that does not parse. As in today's theme, a diagram too wide for the page
 * is fitted to it, and a click shows it at full size.
 */
import { DIAGRAM_CSS } from '../lib/diagram-css.ts';

// What the build refuses in a page: elements that run or embed code, event handler attributes and script URLs.
const UNSAFE_ELEMENT = /^(script|iframe|frame|frameset|object|embed|base)$/i;
const URL_ATTRIBUTE = /(^|:)(href|src|action|formaction)$/i;
const SCRIPT_URL = /^(javascript|vbscript):/i;

/** Why a diagram's SVG could run code if it were shown, or '' if it could not. */
export function unsafeDiagram(svg: string): string {
  // A document parsed this way is inert: nothing in it runs or loads.
  for (const element of new DOMParser().parseFromString(svg, 'text/html').getElementsByTagName('*')) {
    if (UNSAFE_ELEMENT.test(element.localName)) return `a <${element.localName}> element`;
    for (const attribute of element.attributes) {
      // Browsers ignore whitespace and control characters in a URL's scheme.
      const value = attribute.value.replace(/[\u0000- ]+/g, '');
      if (/^on/i.test(attribute.name)) return `an event handler, ${attribute.name}`;
      if (URL_ATTRIBUTE.test(attribute.name) && SCRIPT_URL.test(value)) return `a script URL in ${attribute.name}`;
    }
  }
  return '';
}

/** A drawing wider than the page fits it, and shows at full size while its diagram is marked so (a click). */
function zoomable(svg: string, room: number): string {
  return svg.replace(/^(<svg\b[^>]*?\bstyle="max-width: )([\d.]+)(px;)/, (tag, start: string, width: string, end: string) =>
    Number(width) <= room
      ? tag
      : `${start}${width}${end} min-width: calc(var(--umccr-diagram-full, 0) * ${width}px); cursor: var(--umccr-diagram-cursor, zoom-in);`,
  );
}

async function draw(blocks: HTMLPreElement[]) {
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    themeCSS: DIAGRAM_CSS,
    fontFamily: 'var(--umccr-diagram-font-family)',
    sequence: { actorFontSize: '16px', messageFontSize: '16px', noteFontSize: '16px' },
  });
  for (const [index, block] of blocks.entries()) {
    try {
      const { svg } = await mermaid.render(`umccr-diagram-${index}`, block.textContent ?? '');
      const problem = unsafeDiagram(svg);
      if (problem) throw new Error(`its SVG has ${problem}`);
      const room = block.closest('.umccr-typeset')?.clientWidth ?? Infinity;
      const diagram = document.createElement('div');
      diagram.className = 'mermaid';
      // The drawing in its own tree, as Material drew it, so the page's styles and the drawing's do not meet.
      diagram.attachShadow({ mode: 'closed' }).innerHTML = zoomable(svg, room);
      block.replaceWith(diagram);
    } catch (error) {
      console.warn('A Mermaid diagram was not drawn:', error);
    }
  }
}

const blocks = [...document.querySelectorAll<HTMLPreElement>('.umccr-typeset pre.mermaid')];
if (blocks.length > 0) {
  void draw(blocks);
  document.addEventListener('click', (event) => {
    const diagram = event.target instanceof Element ? event.target.closest('.umccr-typeset div.mermaid') : null;
    diagram?.classList.toggle('umccr-diagram-full');
  });
}
