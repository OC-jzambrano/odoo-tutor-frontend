"""Behavioral tests for REPEATABLE READ snapshot race and 401 vs 403 handling in ai_chat.py."""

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
    """Import odoo_mentor.controllers.ai_chat with isolated odoo and requests stubs."""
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
    _load(
        "odoo_mentor.services.tutor_service_config",
        "odoo_mentor/services/tutor_service_config.py",
    )
    _load("odoo_mentor.controllers.ai.ai_bot", "odoo_mentor/controllers/ai/ai_bot.py")
    return _load("odoo_mentor.controllers.ai_chat", "odoo_mentor/controllers/ai_chat.py")


class FakeDatabase:
    """In-memory PostgreSQL MVCC simulator modeling REPEATABLE READ vs READ COMMITTED."""

    def __init__(self, initial_rows, on_advisory_lock=None):
        self.committed_rows = dict(initial_rows)
        self.on_advisory_lock = on_advisory_lock
        self.cursors = []


class FakeMVCCCursor:
    """Cursor that freezes a REPEATABLE READ snapshot on first query unless switched to READ COMMITTED."""

    def __init__(self, db, dbname="odoo20"):
        self.db = db
        self.dbname = dbname
        self.isolation = "repeatable_read"
        self.snapshot = None
        self.pending_writes = {}
        self.executed = []
        self.committed = False
        self.closed = False
        self._last_row = None
        self._last_rows = []
        db.cursors.append(self)

    def _ensure_snapshot(self):
        if self.isolation == "repeatable_read" and self.snapshot is None:
            self.snapshot = dict(self.db.committed_rows)

    def read_visible(self, key):
        if key in self.pending_writes:
            return self.pending_writes[key]
        if self.isolation == "read_committed":
            return self.db.committed_rows.get(key)
        self._ensure_snapshot()
        return self.snapshot.get(key)

    def stage_write(self, key, value):
        self.pending_writes[key] = value

    def execute(self, query, params=None):
        self.executed.append((query, params))
        normalized = " ".join(query.strip().upper().split())
        if normalized == "SET TRANSACTION ISOLATION LEVEL READ COMMITTED":
            if self.snapshot is not None:
                raise RuntimeError("SET TRANSACTION ISOLATION LEVEL must be called before any query")
            self.isolation = "read_committed"
            return
        if "PG_ADVISORY_XACT_LOCK" in normalized:
            self._ensure_snapshot()
            # Simulate concurrent Request A committing right before Request B acquires the lock.
            if callable(self.db.on_advisory_lock):
                cb = self.db.on_advisory_lock
                self.db.on_advisory_lock = None
                cb(self.db)
            return
        if "SELECT VALUE FROM IR_CONFIG_PARAMETER" in normalized:
            key = params[0]
            val = self.read_visible(key)
            self._last_row = (val,) if val is not None else None
        elif "SELECT KEY, VALUE FROM IR_CONFIG_PARAMETER" in normalized:
            rows = []
            for key in params or ():
                val = self.read_visible(key)
                if val is not None:
                    rows.append((key, val))
            self._last_rows = rows

    def fetchone(self):
        return self._last_row

    def fetchall(self):
        return list(self._last_rows)

    def commit(self):
        self.db.committed_rows.update(self.pending_writes)
        self.pending_writes.clear()
        self.committed = True

    def rollback(self):
        self.pending_writes.clear()

    def close(self):
        self.closed = True

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        if exc_type is None:
            self.commit()
        else:
            self.rollback()
        self.close()
        return False


class FakeParams:
    """Simulates ir.config_parameter backed by a cursor plus an in-memory ORM cache."""

    def __init__(self, cr, cached_params=None):
        self.cr = cr
        self.cached_params = dict(cached_params) if cached_params is not None else None
        self.set_calls = []
        self.flush_calls = 0
        self.cache_cleared = 0

    def sudo(self):
        return self

    def get_str(self, key, default=""):
        if self.cached_params is not None and key in self.cached_params:
            val = self.cached_params[key]
        else:
            val = self.cr.read_visible(key)
        return default if val is None else val

    def set_str(self, key, value):
        self.set_calls.append((key, value))
        if self.cached_params is not None:
            self.cached_params[key] = value
        self.cr.stage_write(key, value)

    def flush_model(self, fields=None):
        self.flush_calls += 1

    def clear_caches(self):
        self.cache_cleared += 1
        if self.cached_params is not None:
            self.cached_params.clear()


class FakeRegistry:
    def __init__(self, db):
        self.db = db

    def cursor(self):
        return FakeMVCCCursor(self.db)


class FakeResponse:
    def __init__(self, status_code, payload=None, text=""):
        self.status_code = status_code
        self._payload = payload or {}
        self.text = text

    def json(self):
        return self._payload


def _build_fake_request(db, cached_params=None):
    request_cr = FakeMVCCCursor(db)
    # Freeze request_cr's REPEATABLE READ snapshot immediately (as Odoo does at request start).
    request_cr._ensure_snapshot()
    params = FakeParams(request_cr, cached_params=cached_params)
    registry = FakeRegistry(db)
    user = types.SimpleNamespace(id=2, login="admin", name="Admin")
    httprequest = types.SimpleNamespace(
        headers={"Origin": "https://demo.example.com"},
        url_root="https://demo.example.com/",
    )

    class FakeEnv(dict):
        def __init__(self, cr, env_params):
            super().__init__({"ir.config_parameter": env_params})
            self.cr = cr
            self.user = user
            self.registry = registry

        def __call__(self, cr=None, **kwargs):
            target_cr = cr or self.cr
            return FakeEnv(target_cr, FakeParams(target_cr))

    return types.SimpleNamespace(env=FakeEnv(request_cr, params), httprequest=httprequest), params, request_cr


def test_ws_ticket_sees_concurrent_commit_across_repeatable_read_snapshot(monkeypatch):
    ai_chat = _load_ai_chat_module(monkeypatch)
    initial_rows = {
        "odoo_tutor.installation_id": INSTALLATION_ID,
        "odoo_tutor.installation_credential": "",
        "odoo_tutor.activation_status": "inactive",
        "odoo_tutor.chatbot_ws_base_url": WS_URL,
    }

    def commit_request_a(db):
        # Concurrent Request A finishes provisioning and commits while Request B waits on lock.
        db.committed_rows["odoo_tutor.installation_credential"] = CREDENTIAL_1
        db.committed_rows["odoo_tutor.activation_status"] = "active"
        db.committed_rows["odoo_tutor.installation_api_base"] = API_BASE

    db = FakeDatabase(initial_rows, on_advisory_lock=commit_request_a)
    fake_req, fake_params, request_cr = _build_fake_request(db, cached_params=initial_rows)
    monkeypatch.setattr(ai_chat, "request", fake_req)

    # Confirm Request B's main REPEATABLE READ snapshot is frozen before Request A commits.
    assert request_cr.snapshot["odoo_tutor.installation_credential"] == ""

    posted_urls = []

    def fake_post(url, json=None, headers=None, **kwargs):
        posted_urls.append((url, headers))
        if url.endswith("/odoo/ws-ticket"):
            return FakeResponse(
                200,
                {"ticket": "signed-ticket-1234567890", "expires_at": 9999999999},
            )
        raise AssertionError(f"Unexpected POST to {url}")

    monkeypatch.setattr(ai_chat.requests, "post", fake_post)

    controller = ai_chat.AiChatController()
    result = controller.ws_ticket()

    assert result == {"ticket": "signed-ticket-1234567890", "expires_at": 9999999999}
    assert len(posted_urls) == 1
    assert posted_urls[0][0].endswith("/odoo/ws-ticket")
    assert posted_urls[0][1]["Authorization"] == f"Bearer {CREDENTIAL_1}"
    # Lock cursor switched to READ COMMITTED before taking advisory lock.
    lock_cursors = [c for c in db.cursors if c is not request_cr]
    assert len(lock_cursors) == 1
    assert lock_cursors[0].isolation == "read_committed"
    assert any("pg_advisory_xact_lock" in q for q, _ in lock_cursors[0].executed)
    assert fake_params.cache_cleared >= 1


def test_onboarding_proxy_sees_concurrent_commit_across_repeatable_read_snapshot(monkeypatch):
    ai_chat = _load_ai_chat_module(monkeypatch)
    initial_rows = {
        "odoo_tutor.installation_id": INSTALLATION_ID,
        "odoo_tutor.installation_credential": "",
        "odoo_tutor.activation_status": "inactive",
        "odoo_tutor.chatbot_ws_base_url": WS_URL,
    }

    def commit_request_a(db):
        db.committed_rows["odoo_tutor.installation_credential"] = CREDENTIAL_1
        db.committed_rows["odoo_tutor.activation_status"] = "active"
        db.committed_rows["odoo_tutor.installation_api_base"] = API_BASE

    db = FakeDatabase(initial_rows, on_advisory_lock=commit_request_a)
    fake_req, fake_params, request_cr = _build_fake_request(db, cached_params=initial_rows)
    monkeypatch.setattr(ai_chat, "request", fake_req)

    post_mock = MagicMock(
        side_effect=AssertionError("Must not re-provision trial installation")
    )
    monkeypatch.setattr(ai_chat.requests, "post", post_mock)

    controller = ai_chat.AiChatController()
    err, ctx = controller._onboarding_proxy_context()

    assert err is None
    base_path, headers, origin = ctx
    assert base_path == f"{API_BASE}/odoo/installations/{INSTALLATION_ID}/onboarding"
    assert headers["Authorization"] == f"Bearer {CREDENTIAL_1}"
    assert origin == "https://demo.example.com"
    assert post_mock.call_count == 0
    assert any(c.isolation == "read_committed" for c in db.cursors if c is not request_cr)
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
    db = FakeDatabase(state)
    fake_req, fake_params, _ = _build_fake_request(db, cached_params=state)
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
    assert db.committed_rows["odoo_tutor.activation_status"] == "active"
    assert db.committed_rows["odoo_tutor.installation_credential"] == CREDENTIAL_1
    assert ("odoo_tutor.activation_status", "revoked") not in fake_params.set_calls


def test_ws_ticket_401_recovery_sees_replacement_committed_after_request_snapshot(monkeypatch):
    ai_chat = _load_ai_chat_module(monkeypatch)
    initial_rows = {
        "odoo_tutor.installation_id": INSTALLATION_ID,
        "odoo_tutor.installation_credential": CREDENTIAL_1,
        "odoo_tutor.activation_status": "active",
        "odoo_tutor.installation_api_base": API_BASE,
        "odoo_tutor.chatbot_ws_base_url": WS_URL,
    }
    db = FakeDatabase(initial_rows)
    fake_req, _, request_cr = _build_fake_request(db, cached_params=initial_rows)
    monkeypatch.setattr(ai_chat, "request", fake_req)

    # Another worker commits CREDENTIAL_2 AFTER Request B's REPEATABLE READ snapshot was frozen.
    db.committed_rows["odoo_tutor.installation_credential"] = CREDENTIAL_2
    assert request_cr.read_visible("odoo_tutor.installation_credential") == CREDENTIAL_1

    seen_auth_headers = []

    def fake_post(url, json=None, headers=None, **kwargs):
        seen_auth_headers.append(headers["Authorization"])
        if headers["Authorization"] == f"Bearer {CREDENTIAL_1}":
            return FakeResponse(401, text="Stale credential")
        if headers["Authorization"] == f"Bearer {CREDENTIAL_2}":
            return FakeResponse(
                200,
                {"ticket": "fresh-ticket-9876543210", "expires_at": 9999999999},
            )
        raise AssertionError("Unexpected credential")

    monkeypatch.setattr(ai_chat.requests, "post", fake_post)

    controller = ai_chat.AiChatController()
    result = controller.ws_ticket()

    assert result == {"ticket": "fresh-ticket-9876543210", "expires_at": 9999999999}
    assert seen_auth_headers == [f"Bearer {CREDENTIAL_1}", f"Bearer {CREDENTIAL_2}"]
    assert db.committed_rows["odoo_tutor.activation_status"] == "active"


def test_ws_ticket_401_recovery_skips_retry_when_backend_target_changed(monkeypatch):
    ai_chat = _load_ai_chat_module(monkeypatch)
    initial_rows = {
        "odoo_tutor.installation_id": INSTALLATION_ID,
        "odoo_tutor.installation_credential": CREDENTIAL_1,
        "odoo_tutor.activation_status": "active",
        "odoo_tutor.installation_api_base": API_BASE,
        "odoo_tutor.chatbot_ws_base_url": WS_URL,
    }
    db = FakeDatabase(initial_rows)
    fake_req, _, _ = _build_fake_request(db, cached_params=initial_rows)
    monkeypatch.setattr(ai_chat, "request", fake_req)

    # Another request switched backend target and provisioned CREDENTIAL_2 for a different host.
    db.committed_rows["odoo_tutor.installation_credential"] = CREDENTIAL_2
    db.committed_rows["odoo_tutor.installation_api_base"] = "https://other-backend.example.com"

    seen_calls = []

    def fake_post(url, json=None, headers=None, **kwargs):
        seen_calls.append((url, headers["Authorization"]))
        return FakeResponse(401, text="Stale credential")

    monkeypatch.setattr(ai_chat.requests, "post", fake_post)

    controller = ai_chat.AiChatController()
    result = controller.ws_ticket()

    assert "error" in result
    assert "revoked" not in result["error"].lower()
    # Must NOT leak CREDENTIAL_2 (bound to other-backend.example.com) to API_BASE.
    assert seen_calls == [(f"{API_BASE}/odoo/ws-ticket", f"Bearer {CREDENTIAL_1}")]
    assert db.committed_rows["odoo_tutor.activation_status"] == "active"


def test_ws_ticket_revokes_installation_only_on_http_403(monkeypatch):
    ai_chat = _load_ai_chat_module(monkeypatch)
    state = {
        "odoo_tutor.installation_id": INSTALLATION_ID,
        "odoo_tutor.installation_credential": CREDENTIAL_1,
        "odoo_tutor.activation_status": "active",
        "odoo_tutor.installation_api_base": API_BASE,
        "odoo_tutor.chatbot_ws_base_url": WS_URL,
    }
    db = FakeDatabase(state)
    fake_req, fake_params, request_cr = _build_fake_request(db, cached_params=state)
    monkeypatch.setattr(ai_chat, "request", fake_req)
    monkeypatch.setattr(
        ai_chat.requests,
        "post",
        lambda *args, **kwargs: FakeResponse(403, text="Installation revoked"),
    )

    controller = ai_chat.AiChatController()
    result = controller.ws_ticket()

    assert "revoked" in result["error"].lower()
    assert ("odoo_tutor.activation_status", "revoked") in fake_params.set_calls
    assert ("odoo_tutor.installation_credential", "") in fake_params.set_calls
    request_cr.commit()
    assert db.committed_rows["odoo_tutor.activation_status"] == "revoked"
    assert db.committed_rows["odoo_tutor.installation_credential"] == ""
