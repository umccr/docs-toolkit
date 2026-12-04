// The colour scheme, set before the page is drawn: the one the reader chose in this browser, else the system's.
// Loaded as a file, before the page's styles apply, rather than written into the page: pages carry no inline script,
// so docs-platform's Content Security Policy can refuse every inline script.
(function () {
  var theme;
  try {
    theme = localStorage.getItem('umccr-docs-theme');
  } catch (error) {
    // Storage the browser refuses: follow the system.
  }
  if (theme !== 'light' && theme !== 'dark') {
    theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.dataset.theme = theme;
})();
