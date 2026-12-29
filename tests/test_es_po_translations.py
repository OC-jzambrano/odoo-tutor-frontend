"""Regression guards for odoo_mentor/i18n/es.po completeness and placeholder integrity."""

import ast
import re
import xml.etree.ElementTree as ET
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


def _parse_po_blocks_by_msgid(path: Path) -> dict[str, str]:
    text = path.read_text(encoding="utf-8")
    blocks: dict[str, str] = {}
    for block in re.split(r"\n\n+", text):
        mid = re.search(r'msgid\s+((?:"(?:\\.|[^"\\])*"\s*)+)', block)
        if not mid:
            continue
        msgid = "".join(re.findall(r'"((?:\\.|[^"\\])*)"', mid.group(1)))
        msgid = msgid.replace('\\"', '"').replace("\\n", "\n")
        if msgid:
            blocks[msgid] = block
    return blocks


def _extract_xml_view_strings() -> set[str]:
    strings: set[str] = set()
    for xml_path in sorted((ROOT / "views").glob("*.xml")):
        for elem in ET.parse(xml_path).iter():
            tag = elem.tag
            if tag == "block" and elem.attrib.get("title"):
                strings.add(elem.attrib["title"].strip())
            elif tag == "setting":
                for attr in ("string", "help"):
                    if elem.attrib.get(attr):
                        strings.add(elem.attrib[attr].strip())
            elif tag in {"list", "search", "filter"} and elem.attrib.get("string"):
                strings.add(elem.attrib["string"].strip())
            elif tag == "field" and elem.attrib.get("sum"):
                strings.add(elem.attrib["sum"].strip())
            elif tag == "menuitem" and elem.attrib.get("name"):
                strings.add(elem.attrib["name"].strip())
            elif tag == "record" and elem.attrib.get("model") == "ir.actions.act_window":
                strings.update(_extract_action_window_strings(elem))
    return strings


def _extract_action_window_strings(record_elem: ET.Element) -> set[str]:
    strings: set[str] = set()
    for field in record_elem.findall("field"):
        fname = field.attrib.get("name")
        if fname == "name" and field.text and field.text.strip():
            strings.add(field.text.strip())
        elif fname == "help":
            for p in field.findall(".//p"):
                txt = " ".join("".join(p.itertext()).split())
                if txt:
                    strings.add(txt)
    return strings


def _extract_security_group_strings() -> set[str]:
    strings: set[str] = set()
    sec_path = ROOT / "security" / "odoo_tutor_security.xml"
    if not sec_path.exists():
        return strings
    for rec in ET.parse(sec_path).iter("record"):
        if rec.attrib.get("model") != "res.groups":
            continue
        for field in rec.findall("field"):
            if field.attrib.get("name") == "name" and field.text and field.text.strip():
                strings.add(field.text.strip())
    return strings


def _extract_model_field_strings() -> set[str]:
    strings: set[str] = set()
    for py_name in ("res_config_settings.py", "ai_exercise_completion.py"):
        tree = ast.parse((ROOT / "models" / py_name).read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            for kw in node.keywords:
                if kw.arg == "string" and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                    strings.add(kw.value.value.strip())
            if (
                isinstance(node.func, ast.Attribute)
                and node.func.attr == "Selection"
                and node.args
                and isinstance(node.args[0], ast.List | ast.Tuple)
            ):
                for elt in node.args[0].elts:
                    if isinstance(elt, ast.List | ast.Tuple) and len(elt.elts) >= 2:
                        label = elt.elts[1]
                        if isinstance(label, ast.Constant) and isinstance(label.value, str):
                            strings.add(label.value.strip())
    return strings


def test_es_po_covers_all_odoo_views_menus_security_and_model_strings():
    """Every server-side view, menu, security group, and settings/model label must have a Spanish PO entry."""
    blocks = _parse_po_blocks_by_msgid(PO_PATH)
    excluded = {"Odoo Tutor", "OpenAI", "Claude (Anthropic)", "Gemini (Google)"}
    expected = (
        _extract_xml_view_strings()
        | _extract_security_group_strings()
        | _extract_model_field_strings()
    ) - excluded

    missing = sorted(s for s in expected if s not in blocks)
    assert not missing, f"Odoo view/model/security strings missing from es.po: {missing}"

    missing_model_ref = sorted(
        s
        for s in expected
        if not any(
            ln.startswith("#: model:") or ln.startswith("#: model_terms:")
            for ln in blocks[s].splitlines()
        )
    )
    assert not missing_model_ref, (
        f"Odoo view/model/security PO entries missing #: model:/model_terms: metadata: {missing_model_ref}"
    )
