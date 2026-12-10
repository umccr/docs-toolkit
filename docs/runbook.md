# Runbook

How to develop, update, release and roll back docs-toolkit. The toolkit has no infrastructure to deploy: a release is
how a change reaches the sites. Site-side procedures, such as starting a site release by hand, are in docs-platform's
[runbook](https://github.com/umccr/docs-platform/blob/main/docs/site/runbook.md#toolkit-releases). This page is
`docs/runbook.md` in the repository, so it can be read on GitHub when docs.umccr.org is down.

## Prerequisites

Node.js 24 with `corepack enable` run once, [pre-commit](https://pre-commit.com), and Chrome for `make compare`. The
GitHub CLI, signed in with `gh auth login`, for the commands below that read releases. Only the platform owners create
`v*` tags.

## Develop

```sh
git clone https://github.com/umccr/docs-toolkit.git && cd docs-toolkit
make install                       # the dependencies from the lockfile, and the git hook
git switch -c fix/<what-it-fixes>  # the history uses feat/, fix/, docs/ and release/ branches
make check && make test && make sites
```

Describe changes that sites will notice under `## Unreleased` in `CHANGELOG.md`. In the pull request, say if it is a
security change (the scan for code, the content schema, `verify-site`, content types or the theme's scripts) or needs
sites to change. Merge once CI's two checks pass and it is reviewed. A merge changes how no site is built: sites move
only with a release.

## Preview a change

```sh
make preview                                   # the showcase, on http://localhost:4321/example-showcase/
make preview SITE=examples/obsidian-vault      # the example vault
pnpm umccr-docs fetch umccr/orcasonar          # a real site, cloned into .sites/orcasonar
pnpm umccr-docs serve --config .sites/orcasonar/docs-site.yml
make compare                                   # the showcase as v0.3 and this checkout draw it, side by side
```

Check a change to the look on the showcase, in both colour schemes, and with `make compare`, which needs the `v0.3`
worktree installed ([CONTRIBUTING.md](https://github.com/umccr/docs-toolkit/blob/main/CONTRIBUTING.md#worktrees)). A
preview has no sign-in and no OrcaSonar, so the account menu shows `?` and the chat panel says it is not available:
their tests run them against fakes. Build the live sites only on your own machine, never in CI.

## Update pinned dependencies

- **npm packages:** `pnpm add --save-exact <package>@<version>`, `-D` for a development one, then `make check`,
  `make test` and `make sites`. pnpm refuses a release less than a week old. A new Astro, Starlight or Mermaid can
  change every site's pages: compare them with `make compare`, and preview a real site.
- **OrcaSonar's API:** copy `app/schema/openapi.yaml` from umccr/orcasonar to `src/lib/orcasonar/openapi.yaml`, run
  `pnpm sonar-types`, then `make check` and `make test`.
- **pre-commit hooks:** `pre-commit autoupdate --freeze`, then `make check`. pre-commit itself is pinned in `ci.yml`.
- **GitHub Actions:** change the commit and its version comment together; this finds the commit:

```sh
curl -fsS https://api.github.com/repos/actions/checkout/commits/v7.0.1 | node -e \
  'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).sha))'
```

## Release

### 1. Prepare

A change that could break a site takes the next major version, with a migration note; fixes and compatible additions
take the next patch ([Versioning](#versioning)). Fixes for the MkDocs toolkit, `v0.3.4` and later, take the same steps
on the `v0.3` branch instead of `main`, with its own runbook, until 2027-05-05
([Retire the v0.3 line](#retire-the-v03-line)). On a branch `release/vX.Y.Z` off `main`:

| File | Change |
| --- | --- |
| `package.json` | the version, such as `1.0.1` |
| `CHANGELOG.md` | `## Unreleased` becomes `## vX.Y.Z`, opening with what changes for sites; it becomes the release notes |

Run `make check`, `make test` and `make sites`, and open the pull request `Release vX.Y.Z`.

### 2. Merge and tag

Tag only once the release pull request has merged, with `make tag` on `main`:

```sh
git switch main && git pull --ff-only
git log -1 --oneline                  # the release pull request's merge commit
make tag                              # vX.Y.Z, from package.json's version
git push origin vX.Y.Z
```

`make tag` names the tag after `package.json`'s version, signed when git has a signing key, otherwise annotated. It
refuses unless `HEAD` is `origin/main` as it has just fetched, with nothing uncommitted, `CHANGELOG.md` has the
version's section, and origin has no such tag yet. A tag made by hand before the merge lands on the previous release's
commit, and the release workflow refuses it; a pushed tag cannot be moved, so the release then takes the next version.

### 3. Check the release

The release workflow checks the tag against the version in `package.json`, takes the notes from `CHANGELOG.md`, and
creates the GitHub release, marked Latest when no released version is higher:

```sh
gh release view vX.Y.Z --repo umccr/docs-toolkit
curl -fsS -o /dev/null -w '%{redirect_url}\n' https://github.com/umccr/docs-toolkit/releases/latest   # ends in vX.Y.Z
```

### 4. Follow the sites

Nothing merges in docs-platform. Its CI builds `/platform/` with the release on its next run, and its build job names
the release: a red build there is the first sign of trouble. Each unpinned site builds with the release at its next
push. To move a site sooner, start a site release by hand with the tag
([Rebuild the sites that should not wait](https://github.com/umccr/docs-platform/blob/main/docs/site/runbook.md#rebuild-the-sites-that-should-not-wait)).
A run's `TOOLKIT_REF` and its Build log line `umccr-docs <version>` show which release built a site; neither the
marker nor the footer does.

## The tag system

```mermaid
flowchart TD
    merge["Release pull request merged to main"] --> tag["Tag vX.Y.Z on the merge commit"]
    tag --> workflow["release.yml: the tag equals the package version, notes from CHANGELOG.md"]
    workflow -->|"the tag has a suffix, such as -rc.1"| pre["Pre-release, never latest"]
    workflow -->|"no released version is higher"| latest["Release marked Latest"]
    workflow -->|"a higher version is released"| older["Release, not latest"]
    latest --> follow["Sites that follow latest build with it at their next push"]
    pre --> pinned["Only sites pinned to the tag build with it"]
    older --> pinned
```

### Tag names

| Tag | Is | Package version |
| --- | --- | --- |
| `vX.Y.Z`, such as `v1.0.0` | a release, Latest when no released version is higher | `1.0.0` |
| `vX.Y.Z-<suffix>`, such as `v1.0.0-rc.1` | a pre-release, never latest | `1.0.0-rc.1` |

- The tag is `v` and the version in `package.json`, and `CHANGELOG.md` has a `## <tag>` section; the release workflow
  refuses anything else.
- A suffix uses only letters, digits and dots, the only form docs-platform accepts.
- Tags go on the release's merge commit, annotated or signed, and are never moved or deleted. A tag the release
  workflow refused stays, without a release, and is listed below; the release takes the next version.

### Tags so far

| Tag | Tagged | Notes |
| --- | --- | --- |
| `v0.1.0` to `v0.1.2` | 2026-10-21 to 2026-10-27 | in docs-platform only; no site uses them |
| `v0.2.0`, `v0.2.1` | 2026-10-28 | carried over from docs-platform; `v0.2.1`'s package still reads `0.2.0` |
| `v0.3.0`, `v0.3.1` | 2026-11-04 | carried over from docs-platform |
| `v0.3.2` | 2026-11-18 | the first from here, with a GitHub release |
| `v0.3.3` | 2026-12-04 | a security fix; the latest release until `v1.0.0` |
| `v1.0.0-rc.1` | 2026-12-05 | the first release candidate for `v1.0.0`, a pre-release; it cannot publish a site moving from `v0.3` |
| `v1.0.0-rc.2` | 2026-12-07 | refused, with no release: tagged on `v1.0.0-rc.1`'s commit before its release pull request merged. Never pin it |
| `v1.0.0-rc.3` | 2026-12-07 | the release candidate in `v1.0.0-rc.1`'s place: `publish` counts pages for its mass-delete guard |
| `v1.0.0` | 2026-12-09 | the toolkit on Astro and Starlight, `v1.0.0-rc.3`'s code; the latest release |

Each carried-over tag holds exactly what `toolkit/` held at that tag in docs-platform.
The tags so far are annotated; none is signed.

### Which release is latest

The release workflow compares a new version with the current latest (`sort -V`) and marks it Latest only when it is
higher, so a patch to an older line, such as `v0.3.4` after `v1.0.0`, leaves the sites alone. A tag with a suffix
becomes a pre-release. A release made by hand takes `--latest=false` unless it is the highest version, because GitHub
otherwise marks every new release Latest.

### How a site chooses its release

| `toolkitRef` in docs-platform's `infrastructure/sites.ts` | The site builds with |
| --- | --- |
| `latest`, the default (`DOCS_TOOLKIT_REF`) | the latest release when each site release starts |
| a release tag or a full commit | that release, until the entry changes |
| a branch | nothing: the registry refuses it |
| a `v0.x` tag | nothing: the registry refuses it, since 2026-12-09 |

The fetch build resolves `latest` once per site release, by following `releases/latest` to a `vX.Y.Z` tag. Every step
of the run, and any retry, installs that tag; the site pipeline refuses a `TOOLKIT_REF` that is not a tag or a commit.
A site's `configPath` names a `docs-site.yml`: the registry refuses a `mkdocs.yml`, which only `v0.x` read.

### What protects a tag

| Protection | On 2026-12-09 |
| --- | --- |
| `v*` tag rulesets: only the platform owners create tags (`v-tags-create`), and nobody updates or deletes them (`v-tags-immutable`) | on |
| Release immutability: each release locks its tag to its commit | on |
| The release workflow's version and changelog checks | in place |
| Review on `main`: one approval and the `ci` checks | a pull request is required; approval and checks are not yet |

### Versioning

Releases are semantic versions, and the package version is the tag without its `v`. `v1.0.0` is the toolkit on Astro
and Starlight ([Moving to Astro and Starlight](astro-starlight.md)): a new engine, language and Markdown syntax, so it
takes the first major version. From then on, a breaking change takes a new major version. Until 2027-05-05,
fixes for the MkDocs toolkit are `v0.3.x` releases from the `v0.3` branch, and a breaking change there would take the
next minor version and a migration note. docs-platform has built no site with a `v0.x` release since 2026-12-09, when
its site pipeline stopped installing them; after 2027-05-05 the line is retired
([Retire the v0.3 line](#retire-the-v03-line)).

## Try a release on one site first

1. On a branch `release/v1.0.0-rc.1`, set the version in `package.json` to `1.0.0-rc.1` and rename
   `## Unreleased` to `## v1.0.0-rc.1`. Merge, and tag `v1.0.0-rc.1`. It becomes a pre-release, which no unpinned
   site builds with.
2. Move one site to it, `/orcasonar/` first, in two pull requests merged in this order
   ([Move a site to toolkit v1](https://github.com/umccr/docs-platform/blob/main/docs/site/runbook.md#move-a-site-to-toolkit-v1)):
   in docs-platform, its registry entry with `toolkitRef: 'v1.0.0-rc.1'` and `docs-site.yml` as its settings, merged
   and through pipeline 1's self-update; then in the site's repository, `docs-site.yml` in place of `mkdocs.yml`, whose
   merge publishes the site with the candidate. `/platform/` moves in one pull request in docs-platform.
3. Check the site in dev, then in prod
   ([Check](https://github.com/umccr/docs-platform/blob/main/docs/site/runbook.md#check)), and move the next. Once
   every site builds with the candidate, release `v1.0.0` as usual, and remove the pins.

## Roll back a release

A release that cannot build a site stops at Build, and the live site stays as it was. For one that builds but
publishes something wrong:

| To | Do | Takes effect |
| --- | --- | --- |
| move every unpinned site back | mark the previous release Latest | at each site's next push |
| hold one site back | pin it in docs-platform's registry | after pipeline 1's self-update |
| rebuild a site now | start a site release by hand with the previous tag | within minutes |

```sh
gh release edit v1.0.0 --repo umccr/docs-toolkit --latest   # for example, back from v1.0.1 to v1.0.0
```

Never mark a `v0.x` release Latest: docs-platform's site pipeline has installed `v1.0.0` and later only since
2026-12-09, so every unpinned site would stop at Build. No site can be pinned to `v0.x` either, as the registry refuses
it. Going back to `v0.3` would first take docs-platform restoring the `v0.x` install
([Move a site to toolkit v1](https://github.com/umccr/docs-platform/blob/main/docs/site/runbook.md#move-a-site-to-toolkit-v1)),
so roll back to an earlier `v1` release, or fix forward, instead.

Retrying an old site release does not help: it keeps its `TOOLKIT_REF`, and is skipped when a newer site release is
live. Fix the cause on `main` and release the next patch.

## The release workflow refused a tag

| The log says | Do |
| --- | --- |
| `Tag vX.Y.Z does not match the package version in package.json, A.B.C` | the tag is on a commit before the release pull request merged, or the version was not changed: release the next version from the merge commit, with `make tag` |
| `CHANGELOG.md has no '## vX.Y.Z' section to take the release notes from` | add the section, and release the next version |
| `Could not read the latest release: ...` | re-run it with `gh run rerun <run-id> --repo umccr/docs-toolkit --failed`; nothing was created |

The next version is the next patch, or for a pre-release the next release candidate: `v1.0.0-rc.3` after
`v1.0.0-rc.2`. A refused tag has no release, so no unpinned site uses it. Leave it in place, add it to
[Tags so far](#tags-so-far) as refused, and never pin a site to it.

## Retire the v0.3 line

On or after 2027-05-05, when Material for MkDocs stops getting fixes, the `v0.3` branch stops getting them too.
docs-platform's site pipeline has installed `v1.0.0` and later only since 2026-12-09, so no site builds with `v0.3`
and nothing is deployed. The tags `v0.3.0` to `v0.3.3` and their releases stay: the tag rulesets keep them.

1. Check that nothing still needs the branch: no open pull request into `v0.3`
   (<https://github.com/umccr/docs-toolkit/pulls?q=is%3Aopen+base%3Av0.3>), and no fix on it without a release, so
   that `git -C main log --oneline v0.3.3..origin/v0.3` prints nothing (name the last `v0.3.x` tag if one followed).
2. On a branch `docs/retire-v0.3` off `main`, change the pages that promise `v0.3.x` fixes to say the line was retired,
   and when: the status in `README.md`; the worktree list and Versioning in `CONTRIBUTING.md`, where the `v0.3`
   worktree becomes `git worktree add --detach v0.3 v0.3.3`, so `make compare` keeps building with that tag; the
   Older line and the open item in [What it is](product.md); [Prepare](#1-prepare), [Versioning](#versioning) and
   this section here; the last item of
   [the plan's Step 2](astro-starlight.md#step-2-move-the-sites-february-to-march); and the `v0.3` branch in
   [Structure](structure.md#github-resources). `git grep -n 2027-05-05` lists them. Merge it.
3. Delete the branch on GitHub, and in your checkout keep the `v0.3` worktree on the tag for `make compare`:

   ```sh
   cd docs-toolkit
   git -C main push origin --delete v0.3
   git -C v0.3 switch --detach v0.3.3
   git -C main branch -D v0.3
   ```

## Publish a site by hand

Only in an emergency, with a stage's admin credentials, following docs-platform's
[Publishing by hand](https://github.com/umccr/docs-platform/blob/main/docs/site/deploy.md#publishing-by-hand).
Without `--role-arn` nothing narrows the publish to one site: check `--slug`, run with `--dry-run` first, build from a
clean `git archive` of the commit, and never publish while the pipeline is publishing the same site.

## Update these pages

The pages are `docs/*.md`, in the order `docs-site.yml` gives them in `nav`, where `product.md`, the home page, is the
front page. Check a change from the repository root:

```sh
pnpm umccr-docs check
pnpm umccr-docs build --site-dir build/sites/docs-toolkit && pnpm umccr-docs verify-site build/sites/docs-toolkit
pnpm umccr-docs serve
```

Once the pages are registered as a site, a merge that changes `docs/` or `docs-site.yml` publishes them, built with
the latest release. People read them, and the chat panel quotes them out of context, so:

- open each page with what it covers, and give each heading a subject that stands on its own;
- name things instead of writing "it" or "above", use the [Vocabulary](product.md#vocabulary), and write "toolkit
  release" or "site release" wherever "release" alone could mean either;
- put facts in tables, and date whatever will change;
- give every Mermaid diagram the same facts in text;
- link pages with relative `.md` links, and other files with full GitHub URLs;
- change [Checks and errors](checks.md) in the same pull request as a message.

## Repository settings

These guard every unpinned site, and an organisation owner sets them:

| Setting | Should be | On 2026-12-09 |
| --- | --- | --- |
| `main` ruleset | a pull request with one approval and the two `ci` checks; no force pushes or deletion | `protect-main`: a pull request, no force pushes or deletion; no approval or checks |
| `v*` tag rulesets | only the platform owners create tags; nobody updates or deletes one ([two rulesets](https://github.com/umccr/docs-toolkit/blob/main/CONTRIBUTING.md#repository-settings)) | `v-tags-create`: creation, with the owners as its bypass list; `v-tags-immutable`: updates, deletions and force pushes, with no bypass list |
| Release immutability | on | on |
| Secret scanning, push protection, Dependabot alerts, private vulnerability reporting | on | visible only to admins |

```sh
gh api repos/umccr/docs-toolkit/rulesets --jq '.[] | [.name, .target, .enforcement] | @tsv'
gh api repos/umccr/docs-toolkit/releases --jq '.[] | [.tag_name, .prerelease, .immutable] | @tsv'
```
