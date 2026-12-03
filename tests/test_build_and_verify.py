import shutil
from html.parser import HTMLParser
from importlib import resources
from pathlib import Path

import pytest
from conftest import EXAMPLES

from umccr_docs.build import THEME_FILES, THEME_SCRIPT, build, effective_config, theme_dir, write_config
from umccr_docs.config import load_project
from umccr_docs.verify import verify_site


@pytest.fixture
def built(tmp_path):
    """Build an example into a temporary site directory with the pinned engine."""

    def run(example: str, slug: str):
        project = load_project(EXAMPLES / example / "mkdocs.yml")
        site = build(project, slug, tmp_path / example)
        shutil.rmtree(EXAMPLES / example / ".umccr-docs", ignore_errors=True)
        return site

    return run


class _Scripts(HTMLParser):
    """Every <script> start tag's attributes, with names in any case, as a browser reads them."""

    def __init__(self) -> None:
        super().__init__()
        self.found: list[dict[str, str | None]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "script":
            self.found.append(dict(attrs))


def inline_scripts(site):
    """Every page's scripts that load no file and are not data, which docs-platform's CSP refuses to run."""
    found = []
    for page in sorted(site.rglob("*.html")):
        parser = _Scripts()
        parser.feed(page.read_text())
        parser.close()
        for attributes in parser.found:
            if "src" not in attributes and (attributes.get("type") or "").lower() != "application/json":
                found.append(f"{page.relative_to(site)}: <script {attributes}>")
    return found


def test_basic_example_builds_strictly_and_passes_verification(built):
    site = built("basic-site", "example-basic")
    assert verify_site(site) == []
    assert inline_scripts(site) == [], "docs-platform's CSP runs no inline script"
    home = (site / "index.html").read_text()
    assert "assets/umccr/umccr.js" in home, "the platform script is on every page"
    assert 'class="md-banner"' not in home, "pages carry no banner: every reader has signed in"
    assert "umccr-provenance" in home, "the footer shows where the page came from"
    components = (site / "guide" / "components" / "index.html").read_text()
    assert components.count('<pre class="mermaid"><code>') == 2, "a mermaid block keeps its text for the theme to draw"


def test_obsidian_example_builds_strictly(built):
    site = built("obsidian-vault", "example-vault")
    assert verify_site(site) == []
    assert inline_scripts(site) == [], "docs-platform's CSP runs no inline script"
    assert (site / "Projects" / "alpha" / "index.html").is_file()
    home = (site / "index.html").read_text()
    assert "Generated from note properties" in home
    assert '<a href="Projects/alpha/">alpha</a></div>' in home, "a Tasks list's note label links to the page"
    beta = (site / "Projects" / "beta" / "index.html").read_text()
    assert '<a href="https://github.com/umccr/docs-toolkit">' in beta, "a bare URL is a link"


def test_each_page_links_its_file_on_github(make_project, tmp_path):
    # GitHub's file view, not its editor; the home note is built as index.md, which is not in the repository.
    root = make_project(
        {
            "mkdocs.yml": """
                site_name: Example
                site_url: https://docs.umccr.org/example/
                repo_url: https://github.com/umccr/example
                edit_uri: edit/main/docs/
                docs_dir: docs
                extra:
                  platform:
                    home: project.md
            """,
            "docs/project.md": "# Project\n\nWhere to start.\n",
            "docs/guide.md": "# Guide\n\nHow to use it.\n",
        }
    )
    site = build(load_project(root / "mkdocs.yml"), "example", tmp_path / "site")
    link = 'href="https://github.com/umccr/example/blob/main/docs/{}" class="umccr-page-meta__source"'
    home, guide = (site / "index.html").read_text(), (site / "guide" / "index.html").read_text()
    assert link.format("project.md") in home
    assert link.format("guide.md") in guide
    assert "Edit this page" not in home + guide


def test_the_written_config_names_python_objects_with_tags(tmp_path):
    project = load_project(EXAMPLES / "basic-site" / "mkdocs.yml")
    text = write_config(effective_config(project, "example-basic"), tmp_path / "mkdocs.yml").read_text()
    assert "format: !!python/name:pymdownx.superfences.fence_code_format" in text
    assert "slugify: !!python/object/apply:pymdownx.slugs.slugify" in text
    assert "__umccr_" not in text


def test_the_platform_config_is_not_overridable():
    project = load_project(EXAMPLES / "basic-site" / "mkdocs.yml")
    config = effective_config(project, "example-basic")
    assert config["theme"]["name"] == "material"
    assert config["theme"]["font"] is False
    assert config["extra_javascript"] == ["assets/umccr/umccr.js"]
    assert config["extra"]["homepage"] == "/platform/"
    assert "platform" not in config["extra"]
    assert "classification" not in config["extra"]
    assert config["edit_uri"] == "blob/main/examples/basic-site/docs/", "pages link their file, not the editor"
    assert config["use_directory_urls"] is True
    assert not any("snippets" in str(extension) for extension in config["markdown_extensions"])


@pytest.mark.parametrize(
    ("relative", "content", "expected"),
    [
        ("assets/app.js.map", "{}", "this kind of file must not be published"),
        (".env", "X=1", "hidden files are not published"),
        # Fake credentials are assembled at run time, so no secret-shaped literal sits in the repository.
        ("leak.html", "key AKIA" + "ABCDEFGHIJKLMNOP here", "an AWS access key ID"),
        ("key.txt", "-----BEGIN RSA " + "PRIVATE KEY-----", "a private key"),
        # A configuration value that breaks out of the theme's attribute, which no source check sees as markup.
        ("guide/index.html", '<a aria-label="Docs" onmouseover="alert(1)">', "an HTML event handler attribute"),
        ("guide/index.html", '<a href="javascript:alert(1)//">Repository</a>', "a javascript: URL"),
        ("img/diagram.svg", "<svg><script>alert(1)</script></svg>", "a <script> element is not allowed"),
        # Read as UTF-8, a UTF-16 SVG shows no tags at all; a browser decodes it and runs the script.
        ("img/diagram.svg", "<svg><script>alert(1)</script></svg>".encode("utf-16"), "must be UTF-8 text"),
        # Served as XML, whatever the extension, so checked as a document; only the theme's .html pages carry scripts.
        ("data.rdf", '<r xmlns:h="http://www.w3.org/1999/xhtml"><h:script>alert(1)</h:script></r>', "a <script>"),
        ("legacy.htm", "<p>Old page</p><script>alert(1)</script>", "a <script> element is not allowed"),
        # The theme's pages load its scripts from files and write none inline.
        ("notes/index.html", "<p>Notes</p><script>alert(1)</script>", "a <script> element is not allowed"),
        ("notes/index.html", '<script type="module">alert(1)</script>', "a <script> element is not allowed"),
        ("notes/index.html", '<script src="../evil.js"></script>', "a <script> element is not allowed"),
        ("notes/index.html", '<script src="https://example.com/x.js"></script>', "a <script> element is not allowed"),
    ],
)
def test_verify_rejects_unpublishable_files(tmp_path, relative, content, expected):
    site = site_with(tmp_path, relative, content)
    assert any(expected in problem for problem in verify_site(site))


def test_files_served_as_bytes_are_not_documents(tmp_path):
    site = site_with(tmp_path, "page.xhtml", "<script>alert(1)</script>")
    assert verify_site(site) == [], "the publisher serves .xhtml as application/octet-stream: a download"


def site_with(tmp_path, relative: str, content: str | bytes):
    site = tmp_path / "site"
    for name in ("index.html", "404.html", *THEME_FILES):
        (site / name).parent.mkdir(parents=True, exist_ok=True)
        (site / name).write_text("ok")
    (site / relative).parent.mkdir(parents=True, exist_ok=True)
    if isinstance(content, bytes):
        (site / relative).write_bytes(content)
    else:
        (site / relative).write_text(content)
    return site


MATERIAL_TEMPLATES = Path(str(resources.files("material") / "templates"))


def site_with_the_theme(tmp_path, pages: dict[str, str]):
    """A site holding the theme's real files, and these pages."""
    site = tmp_path / "site"
    for name in THEME_FILES:
        (site / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(theme_dir() / name, site / name)
    bundle = "assets/javascripts/bundle.d7400e89.min.js"
    (site / bundle).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(MATERIAL_TEMPLATES / bundle, site / bundle)
    for name, content in {"index.html": "<p>Home</p>", "404.html": "<p>Not found</p>", **pages}.items():
        (site / name).parent.mkdir(parents=True, exist_ok=True)
        (site / name).write_text(content)
    return site


def test_verify_accepts_the_theme_scripts_and_material_configuration(tmp_path):
    page = (
        '<script src="../assets/umccr/material-scope.js" data-md-scope=".."></script>'
        '<script id="__config" type="application/json">{"base": ".."}</script>'
        '<script src="../assets/javascripts/bundle.d7400e89.min.js"></script>'
        '<script src="../assets/umccr/umccr.js"></script>'
    )
    # The 404 page is served at any path, so it names the files from the site's root.
    not_found = '<script src="/example/assets/umccr/umccr.js"></script>'
    site = site_with_the_theme(tmp_path, {"guide/index.html": page, "404.html": not_found})
    assert verify_site(site) == []


@pytest.mark.parametrize(
    "script",
    [
        # Inside SVG, href names the script to run, not src.
        '<svg><script src="assets/umccr/umccr.js" href="data:,alert(1)"></script></svg>',
        '<script src="assets/umccr/umccr.js" type="module"></script>',
        '<script src="//example.com/assets/umccr/umccr.js"></script>',
        '<script src="assets/umccr/umccr.js?v=1"></script>',
        '<script src="assets/umccr/%75mccr.js"></script>',
        '<script src="assets/umccr/../../evil.js"></script>',
        '<script src="assets/umccr/logo.svg"></script>',
        '<script type="application/json" src="evil.js"></script>',
        '<script id="__config" type="text/javascript">alert(1)</script>',
    ],
)
def test_verify_accepts_no_other_script(tmp_path, script):
    site = site_with_the_theme(tmp_path, {"page.html": script})
    assert verify_site(site) == ["page.html: a <script> element is not allowed"]


def test_verify_refuses_a_theme_script_the_toolkit_did_not_write(tmp_path):
    site = site_with_the_theme(tmp_path, {"index.html": '<script src="assets/umccr/umccr.js"></script>'})
    (site / THEME_SCRIPT).write_text("alert(1)")
    assert verify_site(site) == ["index.html: a <script> element is not allowed"]


@pytest.mark.parametrize(
    "content",
    [
        # AWS's documented examples, which AWS never issues; assembled here so no key-shaped literal is in the file.
        "CDK fails with access key " + "AKIA" + "IOSFODNN7EXAMPLE",
        "aws_secret_access_key = " + "wJalrXUtnFEMI/K7MDENG/" + "bPxRfiCYEXAMPLEKEY",
        'aws_secret_access_key: "' + "je7MtGbClwBF/2Zp9Utk/" + 'h3yCo8nvbEXAMPLEKEY"',
    ],
)
def test_verify_allows_the_aws_documentation_examples(tmp_path, content):
    assert verify_site(site_with(tmp_path, "guide/index.html", f"<p>{content}</p>")) == []


@pytest.mark.parametrize(
    ("content", "description"),
    [
        ("AKIA" + "IOSFODNN7EXAMPLE and AKIA" + "ABCDEFGHIJKLMNOP", "an AWS access key ID"),
        # An example's characters followed by more of a key's: not the example.
        ("aws_secret_access_key=" + "wJalrXUtnFEMI/K7MDENG/" + "bPxRfiCYEXAMPLEKEY0", "an AWS secret access key"),
    ],
)
def test_verify_still_reports_what_is_not_an_example(tmp_path, content, description):
    problems = verify_site(site_with(tmp_path, "guide/index.html", content))
    assert problems == [f"guide/index.html: looks like it contains {description}"]


def test_verify_requires_index_404_and_the_theme(tmp_path):
    (tmp_path / "site").mkdir()
    assert verify_site(tmp_path / "site") == [
        "index.html is missing from the site root",
        "404.html is missing from the site root",
        *(f"{name} is missing: the toolkit was installed without part of its theme" for name in THEME_FILES),
    ]


def test_verify_refuses_a_site_without_the_theme_script(tmp_path):
    # What v0.1.0's wheel built: every page linked umccr.js, which the package did not hold.
    site = site_with(tmp_path, "guide/index.html", "<p>Guide</p>")
    (site / THEME_SCRIPT).unlink()
    assert verify_site(site) == [f"{THEME_SCRIPT} is missing: the toolkit was installed without part of its theme"]
