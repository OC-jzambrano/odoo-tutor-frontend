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
    access_csv = (ROOT / "odoo_mentor/security/ir.access.csv").read_text(encoding="utf-8")
    menus_xml = (ROOT / "odoo_mentor/views/odoo_tutor_menus.xml").read_text(encoding="utf-8")
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(encoding="utf-8")

    assert '"views/ai_exercise_completion_views.xml"' in manifest
    assert "ai.exercise.completion" in access_csv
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


def test_visual_check_and_ai_creator_proxies_security_contracts():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    visual_route = controller.split("def recording_draft_visual_check_proxy", 1)[1].split(
        "@http.route", 1
    )[0]
    assert 'self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")' in visual_route
    assert "data:image/(?:jpeg|jpg|png|webp);base64," in visual_route
    assert "allow_redirects=False" in visual_route

    plan_route = controller.split("def ai_creator_plan_proxy", 1)[1].split(
        "@http.route", 1
    )[0]
    assert 'self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")' in plan_route
    assert "self._get_user_lang_info()" in plan_route
    assert "isinstance(prompt, str)" in plan_route
    assert "isinstance(max_steps, bool)" in plan_route
    assert "allow_redirects=False" in plan_route
    assert 'f"{base_path}/ai-creator/plan"' in plan_route

    # Companion in-browser AI Creator proxy routes must share RBAC & allow_redirects=False
    for route_path in (
        "/ai_chat/recording_drafts/ai_creator/decide_action",
        "/ai_chat/recording_drafts/ai_creator/compile",
        "/ai_chat/recording_drafts/ai_creator/heal_step",
    ):
        assert route_path in controller
    helper_block = controller.split("def _ai_creator_json_proxy", 1)[1].split(
        "@http.route", 1
    )[0]
    assert 'self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")' in helper_block
    assert "allow_redirects=False" in helper_block

    strip_helper = controller.split("def _strip_rejected_draft_step_fields", 1)[1].split(
        "@http.route", 1
    )[0]
    assert '"visual_checkpoint"' in strip_helper
    assert '"reference_screenshot"' in strip_helper
    assert '"visual_criteria"' in strip_helper


def test_visual_check_and_ai_creator_proxies_runtime_execution(monkeypatch):
    import importlib.util
    import sys
    import types

    fake_odoo = types.ModuleType("odoo")
    fake_http = types.ModuleType("odoo.http")

    class _FakeController:
        pass

    def _fake_route(*args, **kwargs):
        return lambda fn: fn

    fake_http.Controller = _FakeController
    fake_http.route = _fake_route
    fake_http.request = types.SimpleNamespace(
        env=types.SimpleNamespace(
            user=types.SimpleNamespace(lang="es_ES"),
            context={"lang": "es_ES"},
        )
    )
    fake_odoo.http = fake_http
    fake_odoo.release = types.SimpleNamespace(version_info=(20, 0, 0, "final", 0, ""))

    fake_pkg = types.ModuleType("odoo_mentor")
    fake_pkg.__path__ = [str(ROOT / "odoo_mentor")]
    fake_ctrl_pkg = types.ModuleType("odoo_mentor.controllers")
    fake_ctrl_pkg.__path__ = [str(ROOT / "odoo_mentor/controllers")]

    fake_requests = types.ModuleType("requests")
    fake_requests.RequestException = Exception
    fake_requests.post = None

    monkeypatch.setitem(sys.modules, "requests", fake_requests)
    monkeypatch.setitem(sys.modules, "odoo", fake_odoo)
    monkeypatch.setitem(sys.modules, "odoo.http", fake_http)
    monkeypatch.setitem(sys.modules, "odoo.release", fake_odoo.release)
    monkeypatch.setitem(sys.modules, "odoo_mentor", fake_pkg)
    monkeypatch.setitem(sys.modules, "odoo_mentor.controllers", fake_ctrl_pkg)
    monkeypatch.delitem(sys.modules, "odoo_mentor.constants", raising=False)
    monkeypatch.delitem(sys.modules, "odoo_mentor.controllers.ai_chat", raising=False)

    const_spec = importlib.util.spec_from_file_location(
        "odoo_mentor.constants", ROOT / "odoo_mentor/constants.py"
    )
    const_mod = importlib.util.module_from_spec(const_spec)
    monkeypatch.setitem(sys.modules, "odoo_mentor.constants", const_mod)
    const_spec.loader.exec_module(const_mod)

    spec = importlib.util.spec_from_file_location(
        "odoo_mentor.controllers.ai_chat", ROOT / "odoo_mentor/controllers/ai_chat.py"
    )
    ai_chat_mod = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, "odoo_mentor.controllers.ai_chat", ai_chat_mod)
    spec.loader.exec_module(ai_chat_mod)

    ctrl = ai_chat_mod.AiChatController()
    monkeypatch.setattr(
        ctrl,
        "_recording_proxy_context",
        lambda group: (None, ("https://backend.example/recording-drafts", {"X-Test": "1"})),
    )

    # SVG data URI must be rejected with 422
    svg_res = ctrl.recording_draft_visual_check_proxy(
        actual_screenshot="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="
    )
    assert svg_res["status"] == 422

    # Non-string prompt must be rejected with 422
    bad_plan = ctrl.ai_creator_plan_proxy(prompt=True, module="purchase")
    assert bad_plan["status"] == 422

    calls = []

    class _FakeResp:
        status_code = 200
        content = b'{"blueprint": {"title": "Test"}, "verdict": "pass"}'
        text = '{"blueprint": {"title": "Test"}, "verdict": "pass"}'

        def json(self):
            return {"blueprint": {"title": "Test"}, "verdict": "pass"}

    def _fake_post(url, json=None, headers=None, timeout=None, allow_redirects=None):
        calls.append({"url": url, "json": json, "allow_redirects": allow_redirects})
        return _FakeResp()

    monkeypatch.setattr(ai_chat_mod.requests, "post", _fake_post)

    vis_res = ctrl.recording_draft_visual_check_proxy(
        actual_screenshot="data:image/jpeg;base64,/9j/4AAQ",
        reference_screenshot="data:image/png;base64,iVBORw0K",
        instruction="Confirm PO",
    )
    assert vis_res["ok"] is True
    assert calls[-1]["url"] == "https://backend.example/recording-drafts/visual-check"
    assert calls[-1]["allow_redirects"] is False

    plan_res = ctrl.ai_creator_plan_proxy(
        prompt="Create a purchase RFQ", module="purchase", max_steps=True, mission_mode="multi"
    )
    assert plan_res["ok"] is True
    assert calls[-1]["url"] == "https://backend.example/recording-drafts/ai-creator/plan"
    assert calls[-1]["json"]["odoo_version"] == "20"
    assert calls[-1]["json"]["lang"] == "es"
    assert calls[-1]["json"]["max_steps"] == 10
    assert calls[-1]["json"]["mission_mode"] == "multi"
    assert calls[-1]["allow_redirects"] is False

    # Invalid mission_mode falls back safely to "auto"
    ctrl.ai_creator_plan_proxy(
        prompt="Create a purchase RFQ", module="purchase", mission_mode="invalid_mode"
    )
    assert calls[-1]["json"]["mission_mode"] == "auto"

    # Stage 2 decide_action forwards remaining_steps and strips SVG screenshot
    dec_res = ctrl.ai_creator_decide_action_proxy(
        blueprint={"title": "Test"},
        observation={
            "url": "http://odoo/odoo/hr",
            "elements": [],
            "screenshot_data_uri": "data:image/svg+xml;base64,PHN2Zz4=",
        },
        history=[],
        remaining_steps=6,
    )
    assert dec_res["ok"] is True
    assert calls[-1]["url"] == "https://backend.example/recording-drafts/ai-creator/decide-action"
    assert calls[-1]["json"]["remaining_steps"] == 6
    assert calls[-1]["json"]["observation"]["screenshot_data_uri"] is None

    # Stage 3 compile rejects empty raw_steps or SVG final_screenshot with 422
    assert ctrl.ai_creator_compile_proxy(blueprint={}, raw_steps=[])["status"] == 422
    assert (
        ctrl.ai_creator_compile_proxy(
            blueprint={},
            raw_steps=[{"action": "click", "label": "New"}],
            final_screenshot="data:image/svg+xml;base64,PHN2Zz4=",
        )["status"]
        == 422
    )
    comp_res = ctrl.ai_creator_compile_proxy(
        blueprint={"title": "Test"},
        raw_steps=[{"action": "click", "label": "New", "reference_screenshot": "data:image/jpeg;base64,/9j/4AAQ"}],
        final_screenshot="data:image/jpeg;base64,/9j/4AAQ",
    )
    assert comp_res["ok"] is True
    assert calls[-1]["url"] == "https://backend.example/recording-drafts/ai-creator/compile"
    assert "raw_steps" in calls[-1]["json"]
    assert calls[-1]["json"]["final_screenshot"] == "data:image/jpeg;base64,/9j/4AAQ"

    # Stage 4 heal_step clamps failed_step_index and defaults blank failure_reason
    heal_res = ctrl.ai_creator_heal_step_proxy(
        blueprint={"title": "Test"},
        failed_step_index=-5,
        failed_step={"id": "s1"},
        failure_reason="   ",
        observation={"url": "http://odoo/odoo/hr", "elements": []},
    )
    assert heal_res["ok"] is True
    assert calls[-1]["url"] == "https://backend.example/recording-drafts/ai-creator/heal-step"
    assert calls[-1]["json"]["failed_step_index"] == 0
    assert calls[-1]["json"]["failure_reason"] == "Step verification failed"

    # Track Progress proxies: portal 403, student /progress/me, admin /progress/team & /export
    get_calls = []

    class _FakeGetResp:
        def __init__(self, content=b'{"overall": {"completion_pct": 50}, "kpis": {"global_adoption_pct": 70}}', content_type="application/json"):
            self.status_code = 200
            self.content = content
            self.text = content.decode("utf-8", errors="ignore")
            self.headers = {"Content-Type": content_type}

        def json(self):
            return {"overall": {"completion_pct": 50}, "kpis": {"global_adoption_pct": 70}}

        def iter_content(self, chunk_size=65536):
            yield self.content

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def _fake_get(url, params=None, headers=None, timeout=None, allow_redirects=None, stream=False):
        get_calls.append({"url": url, "params": params, "headers": headers, "allow_redirects": allow_redirects, "stream": stream})
        if url.endswith("/export"):
            return _FakeGetResp(content=b"user,pct\nana,80\n", content_type="text/csv; charset=utf-8")
        return _FakeGetResp()

    monkeypatch.setattr(ai_chat_mod.requests, "get", _fake_get, raising=False)
    monkeypatch.setattr(
        ctrl,
        "_onboarding_proxy_context",
        lambda: (None, ("https://backend.example/onboarding", {"X-Test": "1"}, "https://odoo.example")),
    )

    # Portal user (not base.group_user) must be rejected with 403 on /progress/me
    ai_chat_mod.request.env.user.has_group = lambda g: False
    portal_res = ctrl.track_progress_me_proxy()
    assert portal_res["status"] == 403

    # Internal user succeeds on /progress/me
    ai_chat_mod.request.env.user.has_group = lambda g: g in {
        "base.group_user",
        "base.group_system",
        "odoo_mentor.group_odoo_tutor_reviewer",
    }
    me_res = ctrl.track_progress_me_proxy()
    assert me_res["ok"] is True
    assert get_calls[-1]["url"] == "https://backend.example/progress/me"
    assert get_calls[-1]["allow_redirects"] is False

    team_res = ctrl.track_progress_team_proxy(days=999, role="  sales\r\n  ")
    assert team_res["ok"] is True
    assert get_calls[-1]["url"] == "https://backend.example/progress/team"
    assert get_calls[-1]["params"]["days"] == 365
    assert get_calls[-1]["params"]["role"] == "sales"
    assert get_calls[-1]["allow_redirects"] is False

    # CSV export streams with security headers
    ai_chat_mod.request.make_response = lambda body, headers=None, status=200: {
        "body": body,
        "headers": dict(headers or []),
        "status": status,
    }
    exp_res = ctrl.track_progress_team_export_proxy(days=float("inf"), role="operations")
    assert exp_res["status"] == 200
    assert exp_res["headers"]["Content-Type"] == "text/csv; charset=utf-8"
    assert exp_res["headers"]["Cache-Control"] == "no-store"
    assert exp_res["headers"]["X-Content-Type-Options"] == "nosniff"
    assert exp_res["headers"]["Cross-Origin-Resource-Policy"] == "same-origin"
    assert get_calls[-1]["stream"] is True
    assert get_calls[-1]["params"]["days"] == 30



