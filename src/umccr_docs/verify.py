"""Checks on a built site before it is published."""

import posixpath
import re
from collections.abc import Mapping
from importlib import resources
from pathlib import Path, PurePosixPath

from umccr_docs.active_content import NOT_UTF8, ScriptAllowed, decode_document, unsafe_html
from umccr_docs.build import THEME_FILES, theme_dir
from umccr_docs.media_types import content_type_for, is_document

MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_SITE_BYTES = 500 * 1024 * 1024

# Never published: source maps expose source, the rest are credentials or state.
FORBIDDEN_SUFFIXES = frozenset({".map", ".pem", ".key", ".p12", ".pfx", ".tfstate", ".sqlite", ".db"})
FORBIDDEN_NAMES = frozenset({"id_rsa", "id_ed25519", "credentials", "terraform.tfvars"})

TEXT_SUFFIXES = frozenset({".html", ".htm", ".js", ".css", ".json", ".xml", ".txt", ".md", ".csv", ".yml", ".yaml"})

# A match's `value` group, when it has one, is the credential itself.
SECRET_PATTERNS = [
    (re.compile(r"\b(?P<value>AKIA[0-9A-Z]{16})\b"), "an AWS access key ID"),
    (re.compile(r"-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----"), "a private key"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{36,}\b"), "a GitHub token"),
    (re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}\b"), "a Slack token"),
    (re.compile(r"aws_secret_access_key\s*[=:]\s*(?P<value>\S{20,})", re.IGNORECASE), "an AWS secret access key"),
]

# The example credentials in AWS's own documentation, such as
# https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-files.html, which pages may quote as they are: AWS
# issues no such key.
AWS_EXAMPLE_CREDENTIALS = frozenset(
    {
        "AKIAIOSFODNN7EXAMPLE",  # pragma: allowlist secret
        "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",  # pragma: allowlist secret
        "AKIAI44QH8DHBEXAMPLE",  # pragma: allowlist secret
        "je7MtGbClwBF/2Zp9Utk/h3yCo8nvbEXAMPLEKEY",  # pragma: allowlist secret
    }
)

# Where the theme's scripts are served from: the toolkit's own (theme/assets/umccr/) and Material's. The contract
# keeps a site's files out of both.
THEME_SCRIPT_DIRS = ("assets/umccr/", "assets/javascripts/")


def verify_site(site_dir: Path) -> list[str]:
    """Every problem with the built site, as human-readable lines."""
    problems: list[str] = []
    if not site_dir.is_dir():
        return [f"{site_dir} does not exist"]

    for required in ("index.html", "404.html"):
        if not (site_dir / required).is_file():
            problems.append(f"{required} is missing from the site root")
    # Every page links these, so a site without one loses the catalogue, the account menu or the chat panel. The usual
    # cause is a toolkit installed without part of its theme:
    # https://github.com/umccr/docs-platform/blob/main/docs/issues/2026-10-21-theme-script-missing-from-wheel.md
    for required in THEME_FILES:
        if not (site_dir / required).is_file():
            problems.append(f"{required} is missing: the toolkit was installed without part of its theme")

    theme_scripts: dict[str, bool] = {}
    total = 0
    for path in sorted(site_dir.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(site_dir)
        size = path.stat().st_size
        total += size

        if any(part.startswith(".") for part in relative.parts):
            problems.append(f"{relative}: hidden files are not published")
        if path.suffix.lower() in FORBIDDEN_SUFFIXES or path.name.lower() in FORBIDDEN_NAMES:
            problems.append(f"{relative}: this kind of file must not be published")
        if path.is_symlink():
            problems.append(f"{relative}: symlinks are not published")
        if size > MAX_FILE_BYTES:
            problems.append(
                f"{relative}: {size // (1024 * 1024)} MB is over the {MAX_FILE_BYTES // (1024 * 1024)} MB limit"
            )

        suffix = path.suffix.lower()
        document = is_document(content_type_for(relative.as_posix()))
        if (suffix in TEXT_SUFFIXES or document) and size <= MAX_FILE_BYTES:
            data = path.read_bytes()
            text = data.decode("utf-8", errors="replace")
            for description in _secrets(text):
                problems.append(f"{relative}: looks like it contains {description}")
            if document:
                problems.extend(_document_problems(site_dir, relative, data, theme_scripts))

    if total > MAX_SITE_BYTES:
        problems.append(f"the site is {total // (1024 * 1024)} MB, over the {MAX_SITE_BYTES // (1024 * 1024)} MB limit")
    return problems


def _secrets(text: str) -> list[str]:
    """What `text` looks like it contains, once each, leaving out AWS's documented examples."""
    found = []
    for pattern, description in SECRET_PATTERNS:
        for match in pattern.finditer(text):
            if "value" not in pattern.groupindex or not _aws_example(text[match.start("value") :]):
                found.append(description)
                break
    return found


def _aws_example(value: str) -> bool:
    """Whether `value`, which may be quoted and run on into the markup after it, is one of AWS's examples."""
    value = value.lstrip("\"'`")
    return any(
        value.startswith(example) and not re.match(r"[A-Za-z0-9/+=]", value[len(example) :])
        for example in AWS_EXAMPLE_CREDENTIALS
    )


def _document_problems(site_dir: Path, relative: Path, data: bytes, theme_scripts: dict[str, bool]) -> list[str]:
    """
    What could run code in a file the site serves as a document. The theme prints configuration and front matter
    values unescaped, so this catches what one could still do inside an attribute. The theme's pages load its own
    scripts; nothing else may run one.
    """
    text = decode_document(data)
    if text is None:
        return [f"{relative}: {NOT_UTF8}"]
    page = PurePosixPath(relative.as_posix())
    allowed = _theme_script(site_dir, page, theme_scripts) if page.suffix.lower() == ".html" else None
    found = unsafe_html(text, script_allowed=allowed)
    return [f"{relative}: {description} is not allowed" for description in found]


def _theme_script(site_dir: Path, page: PurePosixPath, checked: dict[str, bool]) -> ScriptAllowed:
    """
    Accepts a `<script>` element on one of the theme's pages when it loads one of the theme's files, byte for byte as
    the toolkit holds it, or holds data (Material's configuration), which a browser does not run. The theme writes no
    inline script, so docs-platform's CSP refuses them all; a page that has one was built by something else.
    """

    def allowed(attributes: Mapping[str, str | None]) -> bool:
        names = set(attributes)
        if "src" not in names:
            return names <= {"id", "type"} and (attributes.get("type") or "").strip().lower() == "application/json"
        # Nothing but where the file is and data for it: inside SVG, `href` names the script to run instead of `src`.
        if any(name != "src" and not name.startswith("data-") for name in names):
            return False
        path = _served_path(page, attributes["src"] or "")
        if path is None:
            return False
        if path not in checked:
            checked[path] = _is_theme_file(site_dir, path)
        return checked[path]

    return allowed


def _served_path(page: PurePosixPath, src: str) -> str | None:
    """
    The path in the site that a page's `src` loads, or None when it may load anything else: another host, a query, or
    a path a browser could read differently. An absolute path starts with a site's slug, as on the 404 page.
    """
    src = src.strip()
    if not src or re.search(r"^[a-z][a-z0-9+.-]*:|[\\?#%]|^//", src, re.IGNORECASE):
        return None
    if src.startswith("/"):
        _, slash, path = src[1:].partition("/")
        if not slash:
            return None
    else:
        path = posixpath.join(page.parent.as_posix(), src)
    path = posixpath.normpath(path)
    return None if path == ".." or path.startswith("../") or path.startswith("/") else path


def _is_theme_file(site_dir: Path, path: str) -> bool:
    """Whether `path` is one of the theme's scripts, as the toolkit's own theme or Material holds it."""
    if not path.startswith(THEME_SCRIPT_DIRS) or not path.endswith(".js"):
        return False
    served = site_dir / path
    if not served.is_file() or served.is_symlink():
        return False
    # Where the engine looks: the theme's overrides first, then Material's own files.
    for root in (theme_dir(), Path(str(resources.files("material") / "templates"))):
        original = root / path
        if original.is_file():
            return served.read_bytes() == original.read_bytes()
    return False
