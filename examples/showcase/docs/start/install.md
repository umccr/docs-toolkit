# Install the toolkit

The toolkit checks a site and builds it the way the site pipeline does. Install it once; each site's repository then
needs nothing else.

## Before you start

You need Node.js 24 and pnpm, which Node.js ships through corepack.

1. Check the version of Node.js:

    ```sh
    node --version
    ```

2. Turn corepack on, so `pnpm` is the version the toolkit names:

    ```sh
    corepack enable
    ```

3. Clone the toolkit beside your site's repository, and install it:

    ```sh
    git clone https://github.com/umccr/docs-toolkit.git
    cd docs-toolkit && pnpm install --frozen-lockfile
    ```

!!! tip
    Run the commands from your site's repository with `pnpm --dir ../docs-toolkit umccr-docs`, or put the toolkit's
    `scripts/` folder on your `PATH`.

## Check a site

```console
$ pnpm umccr-docs check --config docs-site.yml
Showcase: no problems
```

A problem names its file and line, and says what to write instead:

```text
error: 2 problems in Showcase:
  - docs/guide.md:12: 'setup.md' is not a file in the docs folder
  - docs/guide.md:30: an HTML event handler attribute is not allowed
```

Press <kbd>Ctrl</kbd>+<kbd>C</kbd> to stop a preview.
