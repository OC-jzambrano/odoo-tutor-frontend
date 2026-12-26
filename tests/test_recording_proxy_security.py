"""Security and permission checks for Odoo recording draft proxy endpoints."""

from pathlib import Path


ROOT = Path(__file__).parents[1]


def test_recording_security_groups_registered_in_manifest():
    manifest = (ROOT / "odoo_mentor/__manifest__.py").read_text(encoding="utf-8")
    security_xml = (ROOT / "odoo_mentor/security/odoo_tutor_security.xml").read_text(
        encoding="utf-8"
    )

    assert '"security/odoo_tutor_security.xml"' in manifest
    assert 'id="group_odoo_tutor_expert"' in security_xml
    assert 'id="group_odoo_tutor_reviewer"' in security_xml
    assert 'id="base.group_system"' in security_xml


def test_recording_proxy_checks_permissions_and_derives_server_identity():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    proxy_section = controller.split("def _recording_proxy_context", 1)[1]

    assert "request.env.user.has_group(required_group)" in proxy_section
    assert '"X-Odoo-Database": request.env.cr.dbname' in proxy_section
    assert '"X-Odoo-User-Id": str(request.env.user.id)' in proxy_section
    assert '"Authorization": "Bearer " + credential' in proxy_section
    assert "odoo_mentor.group_odoo_tutor_expert" in proxy_section
    assert "odoo_mentor.group_odoo_tutor_reviewer" in proxy_section
    assert "/ai_chat/recording_drafts/polish" in proxy_section
    assert "def polish_recording_draft_proxy" in proxy_section
    assert "installation_credential" in proxy_section
    assert 'return {"ok": True, "data": body}' in proxy_section


def test_recorder_excludes_credential_and_raw_input_capture():
    recorder = (ROOT / "odoo_mentor/static/src/core/ai_recorder.js").read_text(
        encoding="utf-8"
    )
    assert "isSensitiveInputElement" in recorder
    assert "isRecorderUiElement" in recorder
    assert "value_preview" not in recorder
    assert "value: null" in recorder


def test_recorder_does_not_call_llm_per_step_during_recording():
    recorder = (ROOT / "odoo_mentor/static/src/core/ai_recorder.js").read_text(
        encoding="utf-8"
    )
    assert "/ai_chat/recording_drafts/polish" not in recorder
    assert "polish" not in recorder.lower()


def test_polish_proxy_checks_permissions_and_sanitizes_batched_steps():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    assert '/ai_chat/recording_drafts/polish' in controller
    polish_route = controller.split("def polish_recording_draft_proxy", 1)[1].split(
        "@http.route", 1
    )[0]
    assert 'self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")' in polish_route
    assert 'f"{base_path}/polish"' in polish_route
    assert "allow_redirects=False" in polish_route
    assert '"value"' not in polish_route


def test_review_decision_and_publish_proxies_use_extended_timeout_and_reviewer_group():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    decision_route = controller.split("def review_draft_decision_proxy", 1)[1].split(
        "@http.route", 1
    )[0]
    assert 'self._recording_proxy_context("odoo_mentor.group_odoo_tutor_reviewer")' in decision_route
    assert "timeout=(3, 25)" in decision_route
    assert "allow_redirects=False" in decision_route

    assert "/ai_chat/recording_drafts/review_publish" in controller
    publish_route = controller.split("def review_draft_publish_proxy", 1)[1]
    assert 'self._recording_proxy_context("odoo_mentor.group_odoo_tutor_reviewer")' in publish_route
    assert 'f"{base_path}/review/{safe_id}/publish"' in publish_route
    assert "timeout=(3, 25)" in publish_route
    assert "allow_redirects=False" in publish_route


def test_save_draft_proxy_has_extra_field_422_fallback():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    save_route = controller.split("def save_recording_draft_proxy", 1)[1].split(
        "@http.route", 1
    )[0]
    assert "response.status_code == 422" in save_route
    assert "_strip_rejected_draft_step_fields" in save_route


def test_list_exercises_proxy_forwards_scope_and_all_status():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    list_route = controller.split("def list_exercises_proxy", 1)[1].split(
        "@http.route", 1
    )[0]
    assert 'self._exercises_proxy_context("odoo_mentor.group_odoo_tutor_expert")' in list_route
    assert '"all"' in list_route
    assert 'if scope in {"tenant", "global", "all"}:' in list_route
    assert 'params["scope"] = scope' in list_route
    assert "allow_redirects=False" in list_route


def test_recording_proxy_forwards_author_identity_and_enriches_author_names():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    assert '"X-Odoo-User-Login": self._safe_header_value(request.env.user.login)' in controller
    assert '"X-Odoo-User-Name": self._safe_header_value(request.env.user.name)' in controller
    assert "def _enrich_author_metadata(self, payload):" in controller
    assert controller.count("self._enrich_author_metadata(") >= 5


def test_exercise_completion_model_views_and_endpoint_registered():
    manifest = (ROOT / "odoo_mentor/__manifest__.py").read_text(encoding="utf-8")
    access_csv = (ROOT / "odoo_mentor/security/ir.model.access.csv").read_text(encoding="utf-8")
    menus_xml = (ROOT / "odoo_mentor/views/odoo_tutor_menus.xml").read_text(encoding="utf-8")
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(encoding="utf-8")

    assert '"views/ai_exercise_completion_views.xml"' in manifest
    assert '"security/ir.model.access.csv"' in manifest
    assert "model_ai_exercise_completion" in access_csv
    assert 'action="action_ai_exercise_completion"' in menus_xml
    assert '/ai_chat/exercise_completion' in controller
    completion_route = controller.split("def record_exercise_completion", 1)[1]
    assert '"user_id": request.env.user.id' in completion_route
    assert '"/exercise-completions"' in completion_route
    assert "allow_redirects=False" in completion_route


def test_publish_path_proxy_gates_auto_approve_behind_reviewer_group():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    assert "/ai_chat/recording_drafts/publish_path" in controller
    route = controller.split("def publish_recording_path_proxy", 1)[1].split(
        "@http.route", 1
    )[0]
    assert 'self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")' in route
    assert "want_auto_approve = auto_approve is True" in route
    assert 'request.env.user.has_group(' in route
    assert '"odoo_mentor.group_odoo_tutor_reviewer"' in route
    assert '"status": 403' in route
    assert '"auto_approve": want_auto_approve' in route
    assert "allow_redirects=False" in route


def test_strip_rejected_draft_step_fields_supports_hint():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    helper = controller.split("def _strip_rejected_draft_step_fields", 1)[1].split(
        "@http.route", 1
    )[0]
    assert '"hint"' in helper


def test_owl_xml_templates_do_not_call_unreserved_js_globals():
    import re

    bad_pattern = re.compile(r"\b(?:Boolean|String|Number)\s*\(")
    offenders = []
    for xml_path in sorted((ROOT / "odoo_mentor/static/src").rglob("*.xml")):
        text = xml_path.read_text(encoding="utf-8")
        if bad_pattern.search(text):
            offenders.append(str(xml_path.relative_to(ROOT)))
    assert not offenders, f"Unreserved Owl template globals found in: {offenders}"


