"""Regression guards for odoo_mentor/i18n/es.po completeness and placeholder integrity."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "odoo_mentor"
PO_PATH = ROOT / "i18n" / "es.po"
CALL_RE = re.compile(r"""(?:_t|translate)\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')""")


def _parse_po(path: Path) -> list[tuple[str, str]]:
    text = path.read_text(encoding="utf-8")
    entries: list[tuple[str, str]] = []
    for block in re.split(r"\n\n+", text):
        mid = re.search(r'msgid\s+((?:"(?:\\.|[^"\\])*"\s*)+)', block)
        mstr = re.search(r'msgstr\s+((?:"(?:\\.|[^"\\])*"\s*)+)', block)
        if not mid or not mstr:
            continue
        msgid = "".join(re.findall(r'"((?:\\.|[^"\\])*)"', mid.group(1)))
        msgstr = "".join(re.findall(r'"((?:\\.|[^"\\])*)"', mstr.group(1)))
        msgid = msgid.replace('\\"', '"').replace("\\n", "\n")
        msgstr = msgstr.replace('\\"', '"').replace("\\n", "\n")
        if msgid:
            entries.append((msgid, msgstr))
    return entries


def test_es_po_has_no_duplicates_or_empty_translations_and_preserves_placeholders():
    entries = _parse_po(PO_PATH)
    assert len(entries) >= 400
    seen: set[str] = set()
    for msgid, msgstr in entries:
        assert msgid not in seen, f"Duplicate msgid in es.po: {msgid!r}"
        seen.add(msgid)
        assert msgstr.strip(), f"Empty msgstr in es.po for: {msgid!r}"
        assert msgid.count("%s") == msgstr.count("%s"), (
            f"Placeholder count mismatch for {msgid!r} -> {msgstr!r}"
        )


def test_es_po_covers_all_static_src_translation_calls():
    text = PO_PATH.read_text(encoding="utf-8")
    translated = {msgid for msgid, _ in _parse_po(PO_PATH)}
    missing: set[str] = set()
    for path in sorted((ROOT / "static" / "src").rglob("*")):
        if path.suffix not in {".js", ".xml"}:
            continue
        content = path.read_text(encoding="utf-8")
        for match in CALL_RE.finditer(content):
            raw = match.group(1) if match.group(1) is not None else match.group(2)
            key = raw.replace('\\"', '"').replace("\\'", "'").replace("\\n", "\n")
            if key and key not in translated:
                missing.add(key)
    assert not missing, f"Untranslated UI strings missing from es.po: {sorted(missing)}"

    # Ensure every JS or static/src/ PO block carries Odoo's required webclient metadata
    # (`#. odoo-javascript` + `#: code:` prefix) so PoFileReader loads them at runtime.
    bad_blocks: list[str] = []
    for block in re.split(r"\n\n+", text.strip())[1:]:
        if "static/src/" not in block and "#. odoo-javascript" not in block:
            continue
        has_js = "#. odoo-javascript" in block
        has_code_ref = any(
            ln.startswith("#: code:") and "static/src/" in ln
            for ln in block.splitlines()
        )
        if not (has_js and has_code_ref):
            mid = re.search(r'msgid\s+"([^"]*)"', block)
            bad_blocks.append(mid.group(1) if mid else block[:60])
    assert not bad_blocks, (
        f"PO entries missing #. odoo-javascript or #: code: metadata: {bad_blocks[:5]}"
    )


def test_es_po_covers_all_onboarding_catalog_and_option_strings():
    translated = {msgid for msgid, _ in _parse_po(PO_PATH)}
    onboarding_js = (ROOT / "static" / "src" / "core" / "onboarding_panel.js").read_text(
        encoding="utf-8"
    )
    patterns = (
        r'\bid:\s*"([^"]+)"',
        r'\bsubtitle:\s*"([^"]+)"',
        r'\blabel:\s*"([^"]+)"',
        r'\btitle:\s*"([^"]+)"',
        r'\bprompt:\s*"([^"]+)"',
        r'errors\.(?:email|topics)\s*=\s*"([^"]+)"',
    )
    keys: set[str] = set()
    for pat in patterns:
        for match in re.finditer(pat, onboarding_js):
            val = match.group(1)
            if val and not val.startswith("onboarding_"):
                keys.add(val)

    missing = sorted(k for k in keys if k not in translated)
    assert not missing, f"Onboarding strings missing from es.po: {missing}"
