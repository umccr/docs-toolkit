/**
 * "On this page" marks the heading being read: the last one at or above a line just under the header, as Material's
 * `toc.follow` did. Both lists are marked, beside the page and in the navigation drawer.
 */
const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-umccr-toc-link]')];
const ids = [...new Set(links.map((link) => link.dataset.umccrTocLink!))];
const headings = ids.map((id) => document.getElementById(id)).filter((heading): heading is HTMLElement => heading !== null);

function mark() {
  const header = document.querySelector('.umccr-header')?.getBoundingClientRect().bottom ?? 0;
  const line = header + 24;
  let current: string | undefined;
  for (const heading of headings) {
    if (heading.getBoundingClientRect().top <= line) current = heading.id;
    else break;
  }
  // At the end of the page, the last heading, which may never reach the line.
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) current = headings.at(-1)?.id;
  for (const link of links) link.classList.toggle('is-active', link.dataset.umccrTocLink === current);
}

if (headings.length > 0) {
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      mark();
    });
  };
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  mark();
}
