"""Regression checks for Odoo 19 (OWL 2 + Odoo 19.0 APIs) compatibility."""

import ast
import importlib.util
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).parents[1]
ADDON_DIR = ROOT / "odoo_mentor"

_CONSTANTS_SPEC = importlib.util.spec_from_file_location(
    "odoo_mentor_constants", ADDON_DIR / "constants.py"
)
_CONSTANTS = importlib.util.module_from_spec(_CONSTANTS_SPEC)
_CONSTANTS_SPEC.loader.exec_module(_CONSTANTS)
ADDON_VERSION = _CONSTANTS.ADDON_VERSION
current_odoo_major_version = _CONSTANTS.current_odoo_major_version


def test_manifest_targets_odoo_19_and_valid_data_files():
    manifest = ast.literal_eval((ADDON_DIR / "__manifest__.py").read_text(encoding="utf-8"))

    assert manifest["version"] == "19.0.1.0.0"
    assert ADDON_VERSION == "19.0.1.0.0"
    assert "Odoo 19" in manifest["summary"]
    assert "Odoo 19" in manifest["description"]
    assert "security/ir.model.access.csv" in manifest["data"]
    assert "security/ir.access.csv" not in manifest["data"]

    for rel_path in manifest["data"]:
        path = ADDON_DIR / rel_path
        assert path.exists(), f"Missing manifest data file: {rel_path}"
        if path.suffix == ".xml":
            ET.parse(path)


def test_owl2_js_and_xml_templates_have_no_owl3_primitives():
    js_files = list((ADDON_DIR / "static/src").rglob("*.js"))
    assert js_files

    for js_file in js_files:
        text = js_file.read_text(encoding="utf-8")
        assert "action_plugin" not in text, f"Odoo 20 action_plugin import found in {js_file}"
        assert "orm_plugin" not in text, f"Odoo 20 orm_plugin import found in {js_file}"
        if "@odoo/owl" in text:
            assert "useLayoutEffect" not in text, f"OWL 3 useLayoutEffect found in {js_file}"
            assert "signal(" not in text and "signal.ref" not in text, (
                f"OWL 3 signal found in {js_file}"
            )
            assert "proxy(" not in text, f"OWL 3 proxy() found in {js_file}"

    for xml_file in (ADDON_DIR / "static/src").rglob("*.xml"):
        text = xml_file.read_text(encoding="utf-8")
        assert 't-ref="this.' not in text, f"OWL 3 t-ref expression found in {xml_file}"
        ET.parse(xml_file)


def test_odoo19_action_and_orm_service_imports():
    action_hook = (ADDON_DIR / "static/src/core/action_service_context_hook.js").read_text(
        encoding="utf-8"
    )
    orm_hook = (ADDON_DIR / "static/src/core/orm_service_event_hook.js").read_text(
        encoding="utf-8"
    )
    owl_compat = (ADDON_DIR / "static/src/core/owl_compat.js").read_text(encoding="utf-8")

    assert 'from "@web/webclient/actions/action_service"' in action_hook
    assert 'import "@web/core/orm_service"' in orm_hook
    assert "useState" in owl_compat and "useRef" in owl_compat


def test_odoo19_config_parameters_and_version_headers():
    for py_file in ADDON_DIR.rglob("*.py"):
        text = py_file.read_text(encoding="utf-8")
        assert ".get_str(" not in text, f"Odoo 20 get_str() found in {py_file}"
        assert ".set_str(" not in text, f"Odoo 20 set_str() found in {py_file}"

    controller = (ADDON_DIR / "controllers/ai_chat.py").read_text(encoding="utf-8")
    assert '"X-Odoo-Version": odoo_version' in controller
    assert '"X-Odoo-Version": current_odoo_major_version()' in controller
    assert '"odoo_version": odoo_version' in controller
    assert '"addon_version": ADDON_VERSION' in controller
    assert current_odoo_major_version() == "19"


def test_odoo19_icons_and_static_images_are_valid():
    """Odoo 19 bundles FontAwesome 4.7 (fa fa-*) and class-based odoo_ui_icons (oi oi-*),
    not Odoo 20's Material Symbols `data-icon` attribute or `oi-filled` class."""
    import re

    src_dir = ADDON_DIR / "static/src"
    for asset_file in list(src_dir.rglob("*.xml")) + list(src_dir.rglob("*.js")):
        text = asset_file.read_text(encoding="utf-8")
        assert "data-icon=" not in text, (
            f"Odoo 20 data-icon attribute found in {asset_file}; use FontAwesome (fa fa-*) in Odoo 19"
        )
        assert "oi-filled" not in text, (
            f"Odoo 20 oi-filled class found in {asset_file}; use FontAwesome (fa fa-*) in Odoo 19"
        )
        for match in re.finditer(r"/odoo_mentor/static/[^\"'`\s)]+", text):
            rel = match.group(0).removeprefix("/odoo_mentor/")
            assert (ADDON_DIR / rel).is_file(), (
                f"Missing static asset {match.group(0)} referenced in {asset_file}"
            )

    manifest = ast.literal_eval((ADDON_DIR / "__manifest__.py").read_text(encoding="utf-8"))
    for img_rel in manifest.get("images", []):
        assert (ADDON_DIR / img_rel).is_file(), f"Missing manifest image: {img_rel}"
    assert (ADDON_DIR / "static/description/icon.png").is_file(), "Missing module web_icon"

    # Verified subset of Font Awesome 4.7 icon classes shipped by Odoo 19 web.assets_backend.
    odoo19_fa47_icons = {
        "fa-bullseye",
        "fa-check",
        "fa-check-circle",
        "fa-circle",
        "fa-comment",
        "fa-comments",
        "fa-crosshairs",
        "fa-dot-circle-o",
        "fa-exclamation-triangle",
        "fa-floppy-o",
        "fa-lightbulb-o",
        "fa-magic",
        "fa-pause",
        "fa-pencil",
        "fa-play",
        "fa-question-circle",
        "fa-refresh",
        "fa-spinner",
        "fa-star",
        "fa-step-backward",
        "fa-step-forward",
        "fa-stop",
        "fa-thumbs-down",
        "fa-thumbs-up",
        "fa-times",
        "fa-trash-o",
        "fa-wrench",
    }
    for xml_rel in (
        "static/src/webclient/sidebar/ai_sidebar.xml",
        "static/src/core/ai_sidebar_toggler/ai_sidebar_toggler.xml",
    ):
        xml_text = (ADDON_DIR / xml_rel).read_text(encoding="utf-8")
        used_fa = set(re.findall(r"\bfa-(?:[a-z0-9-]+)\b", xml_text))
        assert used_fa, f"Expected FontAwesome classes in {xml_rel}"
        unknown = used_fa - odoo19_fa47_icons
        assert not unknown, f"Unverified/invalid FontAwesome 4.7 classes in {xml_rel}: {sorted(unknown)}"
