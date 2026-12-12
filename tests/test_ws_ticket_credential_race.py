"""Behavioral tests for credential lock/cache race and 401 vs 403 handling in ai_chat.py."""

import importlib.util
import sys
import types
from pathlib import Path
from unittest.mock import MagicMock

ROOT = Path(__file__).parents[1]
INSTALLATION_ID = "1beba3c1-5f17-4ed6-9483-df32b5bd639d"
CREDENTIAL_1 = "cred_first_valid_token_1234567890abcdef"
CREDENTIAL_2 = "cred_second_valid_token_fedcba0987654321"
WS_URL = "wss://tutor-backend.iapps.bond/ws/chat"
API_BASE = "https://tutor-backend.iapps.bond"


def _load_ai_chat_module(monkeypatch):
    """Import odoo_mentor.controllers.ai_chat with lightweight odoo stubs."""
    odoo_mod = types.ModuleType("odoo")
    http_mod = types.ModuleType("odoo.http")

    class DummyController:
        pass

    def dummy_route(*args, **kwargs):
        def decorator(fn):
            return fn

        return decorator

    http_mod.Controller = DummyController
    http_mod.route = dummy_route
    http_mod.request = None
    odoo_mod.http = http_mod

    requests_mod = types.ModuleType("requests")

    class DummyRequestException(Exception):
        pass

    requests_mod.RequestException = DummyRequestException
    requests_mod.post = None

    monkeypatch.setitem(sys.modules, "odoo", odoo_mod)
    monkeypatch.setitem(sys.modules, "odoo.http", http_mod)
    monkeypatch.setitem(sys.modules, "requests", requests_mod)

    # Create lightweight package hierarchy so relative imports resolve without odoo runtime.
    pkg_odoo_mentor = types.ModuleType("odoo_mentor")
    pkg_odoo_mentor.__path__ = [str(ROOT / "odoo_mentor")]
    pkg_controllers = types.ModuleType("odoo_mentor.controllers")
    pkg_controllers.__path__ = [str(ROOT / "odoo_mentor/controllers")]
    pkg_ai = types.ModuleType("odoo_mentor.controllers.ai")
    pkg_ai.__path__ = [str(ROOT / "odoo_mentor/controllers/ai")]
    pkg_services = types.ModuleType("odoo_mentor.services")
    pkg_services.__path__ = [str(ROOT / "odoo_mentor/services")]

    monkeypatch.setitem(sys.modules, "odoo_mentor", pkg_odoo_mentor)
    monkeypatch.setitem(sys.modules, "odoo_mentor.controllers", pkg_controllers)
    monkeypatch.setitem(sys.modules, "odoo_mentor.controllers.ai", pkg_ai)
    monkeypatch.setitem(sys.modules, "odoo_mentor.services", pkg_services)

    def _load(name, rel_path):
        spec = importlib.util.spec_from_file_location(name, ROOT / rel_path)
        mod = importlib.util.module_from_spec(spec)
        monkeypatch.setitem(sys.modules, name, mod)
        spec.loader.exec_module(mod)
        return mod

    _load("odoo_mentor.constants", "odoo_mentor/constants.py")
    _load("odoo_mentor.services.tutor_service_config", "odoo_mentor/services/tutor_service_config.py")
    _load("odoo_mentor.controllers.ai.ai_bot", "odoo_mentor/controllers/ai/ai_bot.py")
    return _load("odoo_mentor.controllers.ai_chat", "odoo_mentor/controllers/ai_chat.py")


class FakeCursor:
    def __init__(self, db_params, dbname="odoo20"):
        self.db_params = db_params
        self.dbname = dbname
        self.executed = []
        self._last_row = None

    def execute(self, query, params=None):
        self.executed.append((query, params))
        if "SELECT value FROM ir_config_parameter" in query:
            key = params[0]
            if key in self.db_params:
                self._last_row = (self.db_params[key],)
            else:
                self._last_row = None

    def fetchone(self):
        return self._last_row


class FakeParams:
    """Simulates ir.config_parameter with a stale in-memory ORM cache."""

    def __init__(self, cached_params, db_params):
        self.cached_params = dict(cached_params)
        self.db_params = db_params
        self.set_calls = []
        self.flush_calls = 0
        self.cache_cleared = 0

    def sudo(self):
        return self

    def get_str(self, key, default=""):
        val = self.cached_params.get(key)
        return default if val is None else val

    def set_str(self, key, value):
        self.set_calls.append((key, value))
        self.cached_params[key] = value
        self.db_params[key] = value

    def flush_model(self, fields=None):
        self.flush_calls += 1

    def clear_caches(self):
        self.cache_cleared += 1


class FakeResponse:
    def __init__(self, status_code, payload=None, text=""):
        self.status_code = status_code
        self._payload = payload or {}
        self.text = text

    def json(self):
        return self._payload


def _build_fake_request(cached_params, db_params):
    params = FakeParams(cached_params, db_params)
    cr = FakeCursor(db_params)
    user = types.SimpleNamespace(id=2, login="admin", name="Admin")
    httprequest = types.SimpleNamespace(
        headers={"Origin": "https://demo.example.com"},
        url_root="https://demo.example.com/",
    )

    class FakeEnv(dict):
        def __init__(self):
            super().__init__({"ir.config_parameter": params})
            self.cr = cr
            self.user = user

    return types.SimpleNamespace(env=FakeEnv(), httprequest=httprequest), params, cr


def test_ws_ticket_reads_uncached_credential_after_advisory_lock(monkeypatch):
    ai_chat = _load_ai_chat_module(monkeypatch)
    # Worker ORM cache still has empty credential, while DB already has CREDENTIAL_1
    # committed by concurrent Request A before Request B acquired the advisory lock.
    cached = {
        "odoo_tutor.installation_id": INSTALLATION_ID,
        "odoo_tutor.installation_credential": "",
        "odoo_tutor.activation_status": "inactive",
        "odoo_tutor.chatbot_ws_base_url": WS_URL,
    }
    db = {
        **cached,
        "odoo_tutor.installation_credential": CREDENTIAL_1,
        "odoo_tutor.activation_status": "active",
        "odoo_tutor.installation_api_base": API_BASE,
    }
    fake_req, fake_params, fake_cr = _build_fake_request(cached, db)
    monkeypatch.setattr(ai_chat, "request", fake_req)

    posted_urls = []

    def fake_post(url, json=None, headers=None, **kwargs):
        posted_urls.append((url, headers))
        if url.endswith("/odoo/ws-ticket"):
            return FakeResponse(200, {"ticket": "signed-ticket-1234567890", "expires_at": 9999999999})
        raise AssertionError(f"Unexpected POST to {url}")

    monkeypatch.setattr(ai_chat.requests, "post", fake_post)

    controller = ai_chat.AiChatController()
    result = controller.ws_ticket()

    assert result == {"ticket": "signed-ticket-1234567890", "expires_at": 9999999999}
    assert len(posted_urls) == 1
    assert posted_urls[0][0].endswith("/odoo/ws-ticket")
    assert posted_urls[0][1]["Authorization"] == f"Bearer {CREDENTIAL_1}"
    assert any("pg_advisory_xact_lock" in q for q, _ in fake_cr.executed)
    assert any("SELECT value FROM ir_config_parameter" in q for q, _ in fake_cr.executed)
    assert fake_params.cache_cleared >= 1


def test_onboarding_proxy_reads_uncached_credential_after_advisory_lock(monkeypatch):
    ai_chat = _load_ai_chat_module(monkeypatch)
    cached = {
        "odoo_tutor.installation_id": INSTALLATION_ID,
        "odoo_tutor.installation_credential": "",
        "odoo_tutor.activation_status": "inactive",
        "odoo_tutor.chatbot_ws_base_url": WS_URL,
    }
    db = {
        **cached,
        "odoo_tutor.installation_credential": CREDENTIAL_1,
        "odoo_tutor.activation_status": "active",
        "odoo_tutor.installation_api_base": API_BASE,
    }
    fake_req, fake_params, fake_cr = _build_fake_request(cached, db)
    monkeypatch.setattr(ai_chat, "request", fake_req)

    post_mock = MagicMock(side_effect=AssertionError("Must not re-provision trial installation"))
    monkeypatch.setattr(ai_chat.requests, "post", post_mock)

    controller = ai_chat.AiChatController()
    err, ctx = controller._onboarding_proxy_context()

    assert err is None
    base_path, headers, origin = ctx
    assert base_path == f"{API_BASE}/odoo/installations/{INSTALLATION_ID}/onboarding"
    assert headers["Authorization"] == f"Bearer {CREDENTIAL_1}"
    assert origin == "https://demo.example.com"
    assert post_mock.call_count == 0
    assert any("SELECT value FROM ir_config_parameter" in q for q, _ in fake_cr.executed)
    assert fake_params.cache_cleared >= 1


def test_ws_ticket_does_not_revoke_installation_on_http_401(monkeypatch):
    ai_chat = _load_ai_chat_module(monkeypatch)
    state = {
        "odoo_tutor.installation_id": INSTALLATION_ID,
        "odoo_tutor.installation_credential": CREDENTIAL_1,
        "odoo_tutor.activation_status": "active",
        "odoo_tutor.installation_api_base": API_BASE,
        "odoo_tutor.chatbot_ws_base_url": WS_URL,
    }
    fake_req, fake_params, _ = _build_fake_request(state, dict(state))
    monkeypatch.setattr(ai_chat, "request", fake_req)
    monkeypatch.setattr(
        ai_chat.requests,
        "post",
        lambda *args, **kwargs: FakeResponse(401, text="Invalid credential"),
    )

    controller = ai_chat.AiChatController()
    result = controller.ws_ticket()

    assert "error" in result
    assert "revoked" not in result["error"].lower()
    assert fake_params.db_params["odoo_tutor.activation_status"] == "active"
    assert fake_params.db_params["odoo_tutor.installation_credential"] == CREDENTIAL_1
    assert ("odoo_tutor.activation_status", "revoked") not in fake_params.set_calls


def test_ws_ticket_retries_once_on_401_when_db_has_fresher_credential(monkeypatch):
    ai_chat = _load_ai_chat_module(monkeypatch)
    cached = {
        "odoo_tutor.installation_id": INSTALLATION_ID,
        "odoo_tutor.installation_credential": CREDENTIAL_1,
        "odoo_tutor.activation_status": "active",
        "odoo_tutor.installation_api_base": API_BASE,
        "odoo_tutor.chatbot_ws_base_url": WS_URL,
    }
    db = {
        **cached,
        "odoo_tutor.installation_credential": CREDENTIAL_2,
    }
    fake_req, fake_params, _ = _build_fake_request(cached, db)
    monkeypatch.setattr(ai_chat, "request", fake_req)

    seen_auth_headers = []

    def fake_post(url, json=None, headers=None, **kwargs):
        seen_auth_headers.append(headers["Authorization"])
        if headers["Authorization"] == f"Bearer {CREDENTIAL_1}":
            return FakeResponse(401, text="Stale credential")
        if headers["Authorization"] == f"Bearer {CREDENTIAL_2}":
            return FakeResponse(200, {"ticket": "fresh-ticket-9876543210", "expires_at": 9999999999})
        raise AssertionError("Unexpected credential")

    monkeypatch.setattr(ai_chat.requests, "post", fake_post)

    controller = ai_chat.AiChatController()
    result = controller.ws_ticket()

    assert result == {"ticket": "fresh-ticket-9876543210", "expires_at": 9999999999}
    assert seen_auth_headers == [f"Bearer {CREDENTIAL_1}", f"Bearer {CREDENTIAL_2}"]
    assert fake_params.db_params["odoo_tutor.activation_status"] == "active"


def test_ws_ticket_revokes_installation_only_on_http_403(monkeypatch):
    ai_chat = _load_ai_chat_module(monkeypatch)
    state = {
        "odoo_tutor.installation_id": INSTALLATION_ID,
        "odoo_tutor.installation_credential": CREDENTIAL_1,
        "odoo_tutor.activation_status": "active",
        "odoo_tutor.installation_api_base": API_BASE,
        "odoo_tutor.chatbot_ws_base_url": WS_URL,
    }
    fake_req, fake_params, _ = _build_fake_request(state, dict(state))
    monkeypatch.setattr(ai_chat, "request", fake_req)
    monkeypatch.setattr(
        ai_chat.requests,
        "post",
        lambda *args, **kwargs: FakeResponse(403, text="Installation revoked"),
    )

    controller = ai_chat.AiChatController()
    result = controller.ws_ticket()

    assert "revoked" in result["error"].lower()
    assert fake_params.db_params["odoo_tutor.activation_status"] == "revoked"
    assert fake_params.db_params["odoo_tutor.installation_credential"] == ""
