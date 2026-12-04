/** A code block's copy button (src/markdown/rehype-code-blocks.ts): copies the code, and says so for a moment. */
document.addEventListener('click', (event) => {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('.umccr-code__copy') : null;
  const code = button?.closest('.umccr-code')?.querySelector('pre code');
  if (!button || !code) return;
  const text = [...code.querySelectorAll('.line')].map((line) => line.textContent).join('\n') || code.textContent || '';
  void navigator.clipboard.writeText(text).then(() => {
    button.classList.add('is-copied');
    button.setAttribute('aria-label', 'Copied');
    setTimeout(() => {
      button.classList.remove('is-copied');
      button.setAttribute('aria-label', 'Copy to clipboard');
    }, 1500);
  });
});
