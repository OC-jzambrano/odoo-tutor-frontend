"""Security, sanitization, and fallback checks for onboarding proxy endpoints."""

from pathlib import Path


ROOT = Path(__file__).parents[1]


def test_onboarding_proxy_derives_server_identity_and_blocks_redirects():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    assert "def _onboarding_proxy_context" in controller
    section = controller.split("def _onboarding_proxy_context", 1)[1]

    assert '"Authorization": "Bearer " + credential' in section
    assert '"X-Odoo-Database": request.env.cr.dbname' in section
    assert '"X-Odoo-User-Id": str(request.env.user.id)' in section
    assert '"X-Odoo-User-Login": self._safe_header_value(request.env.user.login)' in section
    assert '"X-Odoo-Origin": origin' in section
    assert '"X-Odoo-Visitor-Id": safe_visitor_id' in section
    assert "def _sanitize_visitor_id" in section
    assert '"auto_open": bool(body.get("auto_open", False))' in section
    assert "allow_redirects=False" in section
    assert '"/ai_chat/onboarding/status"' in section
    assert '"/ai_chat/onboarding/profile"' in section
    assert '"/ai_chat/onboarding/skip"' in section


def test_onboarding_status_proxy_degrades_gracefully_for_unupgraded_backends():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    status_route = controller.split("def onboarding_status_proxy", 1)[1].split(
        "@http.route", 1
    )[0]

    assert "response.status_code in (404, 405, 501)" in status_route
    assert '"needs_profile": False' in status_route
    assert '"unsupported": True' in status_route
    assert '"available_exercises": available_exercises' in status_route


def test_onboarding_profile_sanitization_validates_required_and_optional_fields():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    sanitizer = controller.split("def _sanitize_onboarding_profile", 1)[1].split(
        "@http.route", 1
    )[0]

    assert "Please enter a valid work email." in sanitizer
    assert "Select at least one focus area to continue." in sanitizer
    assert '"full_name"' in sanitizer
    assert '"phone"' in sanitizer
    assert '"company"' in sanitizer
    assert '"role"' in sanitizer
    assert '"odoo_version"' in sanitizer
    assert '"not_using_yet"' in sanitizer
    assert '"not_sure"' in sanitizer
    assert '"database": request.env.cr.dbname' in sanitizer
    assert '"user_id": request.env.user.id' in sanitizer


def test_sidebar_template_never_hides_active_recorder_or_exercise_cancel_behind_onboarding():
    template = (
        ROOT / "odoo_mentor/static/src/webclient/sidebar/ai_sidebar.xml"
    ).read_text(encoding="utf-8")

    # Recorder workspace container and header exercise cancel button must never gate on onboarding.
    assert (
        '<div t-if="this.state.processActive and !this.state.showRecorderPanel" class="d-flex align-items-center">'
        in template
    )
    assert (
        '<div t-att-class="this.state.showRecorderPanel ? \'flex-grow-1 d-flex flex-column h-100\' : \'d-none\'">'
        in template
    )
    # Onboarding overlay itself must use the deferred visibility getter, never raw onboardingActive.
    assert 't-if="this.showOnboardingOverlay"' in template
    assert "this.state.onboardingActive" not in template


def test_exercise_progress_proxy_uses_installation_context_and_disables_redirects():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(encoding="utf-8")
    route = controller.split("def exercise_progress_proxy", 1)[1].split("@http.route", 1)[0]
    assert "self._onboarding_proxy_context()" in route
    assert 'base_path.rsplit("/onboarding", 1)[0] + "/progress"' in route
    assert "allow_redirects=False" in route


def test_dev_force_onboarding_flag_is_strictly_gated_to_dev_env():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    compose = (ROOT / "docker-compose.documents.yml").read_text(encoding="utf-8")

    assert "def _is_dev_env():" in controller
    assert "def _should_force_dev_onboarding(cls, force_onboarding=False):" in controller
    helper = controller.split("def _should_force_dev_onboarding", 1)[1].split(
        "def ", 1
    )[0]
    assert "if not cls._is_dev_env():" in helper
    assert "return False" in helper
    assert '"ODOO_TUTOR_FORCE_ONBOARDING"' in helper
    assert "ODOO_TUTOR_FORCE_ONBOARDING" in compose


def test_onboarding_status_proxy_forwards_demo_and_creator_capability_flags():
    controller = (ROOT / "odoo_mentor/controllers/ai_chat.py").read_text(
        encoding="utf-8"
    )
    status_route = controller.split("def onboarding_status_proxy", 1)[1].split(
        "@http.route", 1
    )[0]

    assert '"exercise_creation_enabled": body.get("exercise_creation_enabled")' in status_route
    assert '"creator_reward_enabled": body.get("creator_reward_enabled")' in status_route
    assert '"creator_reward_days": body.get("creator_reward_days")' in status_route
    assert '"is_demo": body.get("is_demo", body.get("demo_mode"))' in status_route
