"""Security and functional tests for read-only open-record snapshots (no .sudo() on business data)."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _load_record_snapshot_module():
    path = ROOT / "odoo_mentor" / "services" / "record_snapshot.py"
    spec = importlib.util.spec_from_file_location("record_snapshot_under_test", path)
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


class _FakeUser:
    def __init__(self, internal: bool = True):
        self._internal = internal

    def _is_internal(self):
        return self._internal


class _FakeConfigParam:
    def __init__(self, enabled: str = "1"):
        self._enabled = enabled

    def sudo(self):
        return self

    def get_param(self, key, default=None):
        if key == "odoo_mentor.adhoc_record_read_enabled":
            return self._enabled
        return default


class _FakeRecord:
    def __init__(self, data: dict, allow_read: bool = True):
        self._data = data
        self._allow_read = allow_read

    def exists(self):
        return self

    def check_access(self, mode):
        if not self._allow_read:
            raise PermissionError("Access denied")

    def __getitem__(self, key):
        return self._data[key]


class _FakeModelEnv:
    def __init__(self, records: dict[int, _FakeRecord], fields_meta: dict, allow_model_read: bool = True):
        self._records = records
        self._fields_meta = fields_meta
        self._allow_model_read = allow_model_read
        self.sudo_called = False

    def sudo(self):
        self.sudo_called = True
        raise AssertionError("NEVER call .sudo() on business models!")

    def check_access(self, mode):
        if not self._allow_model_read:
            raise PermissionError("Model read denied")

    def browse(self, rec_id):
        return self._records.get(rec_id, _EmptyRecord())

    def fields_get(self, attributes=None):
        return self._fields_meta


class _EmptyRecord:
    def exists(self):
        return False


class _FakeEnv(dict):
    def __init__(self, user, models_map):
        super().__init__(models_map)
        self.user = user


def test_blocks_portal_users_and_denied_models():
    mod = _load_record_snapshot_module()

    portal_env = _FakeEnv(_FakeUser(internal=False), {"ir.config_parameter": _FakeConfigParam("1")})
    assert mod.build_open_record_snapshot(portal_env, "sale.order", 1) == {
        "ok": False,
        "reason": "forbidden",
    }

    internal_env = _FakeEnv(_FakeUser(internal=True), {"ir.config_parameter": _FakeConfigParam("1")})
    for blocked in ("res.users", "ir.config_parameter", "payment.token", "auth_totp.device", "odoo_mentor.config"):
        assert mod.build_open_record_snapshot(internal_env, blocked, 1) == {
            "ok": False,
            "reason": "model_not_allowed",
        }

    # Global admin kill-switch disables reads cleanly
    disabled_env = _FakeEnv(_FakeUser(internal=True), {"ir.config_parameter": _FakeConfigParam("0")})
    assert mod.build_open_record_snapshot(disabled_env, "sale.order", 1) == {
        "ok": False,
        "reason": "disabled",
    }


def test_enforces_user_acls_without_sudo_and_builds_redacted_snapshot():
    mod = _load_record_snapshot_module()

    fields_meta = {
        "name": {"string": "Order Reference", "type": "char", "required": True},
        "state": {
            "string": "Status",
            "type": "selection",
            "selection": [("draft", "Quotation"), ("sale", "Sales Order")],
        },
        "partner_id": {"string": "Customer", "type": "many2one", "required": True},
        "invoice_status": {"string": "Invoice Status", "type": "selection", "selection": [("no", "Nothing to Invoice")]},
        "amount_total": {"string": "Total", "type": "monetary"},
        "order_line": {"string": "Order Lines", "type": "one2many"},
        "secret_token": {"string": "Token", "type": "char", "required": True},
        "date_order": {"string": "Order Date", "type": "datetime", "required": True},
    }
    rec = _FakeRecord(
        {
            "display_name": "S00014",
            "name": "S00014",
            "state": "draft",
            "partner_id": (7, "Industrias Aurora S.L."),
            "invoice_status": "no",
            "amount_total": 0.0,
            "order_line": [],
            "secret_token": "",
            "date_order": False,
        }
    )
    forbidden_rec = _FakeRecord({"display_name": "S00099"}, allow_read=False)
    sale_env = _FakeModelEnv({14: rec, 99: forbidden_rec}, fields_meta)

    env = _FakeEnv(
        _FakeUser(internal=True),
        {
            "ir.config_parameter": _FakeConfigParam("1"),
            "sale.order": sale_env,
        },
    )

    snap = mod.build_open_record_snapshot(env, "sale.order", 14, include_chatter=False)
    assert snap["ok"] is True
    assert snap["tool"] == "odoo.read_open_record"
    assert snap["display_name"] == "S00014"
    assert snap["state"] == "Quotation"
    assert snap["fields"]["partner_id"] == "Industrias Aurora S.L."
    assert "secret_token" not in snap["fields"]
    assert "Order Date" in snap["missing_required_fields"]
    assert "Token" not in snap["missing_required_fields"]
    assert snap["lines_summary"] == {"field": "order_line", "count": 0, "sample": []}
    assert sale_env.sudo_called is False
    assert len(json.dumps(snap).encode("utf-8")) <= mod.MAX_SNAPSHOT_JSON_BYTES

    # Forbidden record returns neutral 'unavailable' without leaking existence
    assert mod.build_open_record_snapshot(env, "sale.order", 99) == {
        "ok": False,
        "reason": "unavailable",
    }
    assert mod.build_open_record_snapshot(env, "sale.order", 999) == {
        "ok": False,
        "reason": "unavailable",
    }
