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
    def __init__(self, internal: bool = True, use_has_group: bool = True):
        self._internal = internal
        self._use_has_group = use_has_group

    def has_group(self, xmlid: str):
        if self._use_has_group:
            return self._internal and xmlid == "base.group_user"
        raise AttributeError("no has_group")

    def _is_internal(self):
        return self._internal


class _FakeConfigParamOdoo20:
    """Odoo 20 ir.config_parameter exposes get_str() without get_param()."""

    def __init__(self, values: dict[str, str] | None = None, boom: bool = False):
        self._values = values or {}
        self._boom = boom

    def sudo(self):
        return self

    def get_str(self, key, default=""):
        if self._boom:
            raise RuntimeError("DB failure")
        return self._values.get(key, default)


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


class _FakeLineRecordset(list):
    def __init__(self, items, fields_meta: dict, allow_read: bool = True):
        super().__init__(items)
        self._fields_meta = fields_meta
        self._allow_read = allow_read

    def check_access(self, mode):
        if not self._allow_read:
            raise PermissionError("Line access denied")

    def fields_get(self, attributes=None):
        return self._fields_meta

    def __getitem__(self, item):
        res = super().__getitem__(item)
        if isinstance(item, slice):
            return _FakeLineRecordset(res, self._fields_meta, self._allow_read)
        return res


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


class _FakeMailMessageEnv:
    def __init__(self, messages: list[dict]):
        self._messages = messages
        self.last_domain = None

    def check_access(self, mode):
        return None

    def search(self, domain, order=None, limit=None):
        self.last_domain = domain
        return _FakeLineRecordset(self._messages[:limit], {}, allow_read=True)


class _EmptyRecord:
    def exists(self):
        return False


class _FakeEnv(dict):
    def __init__(self, user, models_map):
        super().__init__(models_map)
        self.user = user


def test_blocks_portal_users_denied_models_and_odoo20_kill_switch():
    mod = _load_record_snapshot_module()

    portal_env = _FakeEnv(
        _FakeUser(internal=False),
        {"ir.config_parameter": _FakeConfigParamOdoo20({"odoo_tutor.adhoc_record_read_enabled": "1"})},
    )
    assert mod.build_open_record_snapshot(portal_env, "sale.order", 1) == {
        "ok": False,
        "reason": "forbidden",
    }

    internal_env = _FakeEnv(
        _FakeUser(internal=True),
        {"ir.config_parameter": _FakeConfigParamOdoo20({"odoo_tutor.adhoc_record_read_enabled": "1"})},
    )
    for blocked in ("res.users", "ir.config_parameter", "payment.token", "auth_totp.device", "odoo_mentor.config"):
        assert mod.build_open_record_snapshot(internal_env, blocked, 1) == {
            "ok": False,
            "reason": "model_not_allowed",
        }

    # Odoo 20 get_str kill-switch disables reads cleanly (P0-1)
    disabled_env = _FakeEnv(
        _FakeUser(internal=True),
        {"ir.config_parameter": _FakeConfigParamOdoo20({"odoo_tutor.adhoc_record_read_enabled": "0"})},
    )
    assert mod.build_open_record_snapshot(disabled_env, "sale.order", 1) == {
        "ok": False,
        "reason": "disabled",
    }

    # Unexpected error reading kill-switch MUST fail closed (P0-1)
    broken_env = _FakeEnv(
        _FakeUser(internal=True),
        {"ir.config_parameter": _FakeConfigParamOdoo20(boom=True)},
    )
    assert mod.build_open_record_snapshot(broken_env, "sale.order", 1) == {
        "ok": False,
        "reason": "disabled",
    }

    # Oversized INT4 / float res_id rejected cleanly before ORM browse (P1-5)
    assert mod.build_open_record_snapshot(internal_env, "sale.order", 2_147_483_648) == {
        "ok": False,
        "reason": "invalid_res_id",
    }
    assert mod.build_open_record_snapshot(internal_env, "sale.order", 14.9) == {
        "ok": False,
        "reason": "invalid_res_id",
    }


def test_enforces_user_acls_redacts_chatter_preserves_tax_ids_and_zero_values():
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
        "amount_total": {"string": "Total", "type": "monetary", "required": True},
        "locked": {"string": "Locked", "type": "boolean", "required": True},
        "order_line": {"string": "Order Lines", "type": "one2many"},
        "secret_token": {"string": "Token", "type": "char", "required": True},
        "date_order": {"string": "Order Date", "type": "datetime", "required": True},
    }
    line_meta = {
        "product_id": {"string": "Product", "type": "many2one"},
        "product_uom_qty": {"string": "Quantity", "type": "float"},
        "tax_ids": {"string": "Taxes", "type": "many2many"},
    }
    lines = _FakeLineRecordset(
        [{"product_id": (1, "Desk"), "product_uom_qty": 2.0, "tax_ids": ["21% IVA"]}],
        line_meta,
    )
    rec = _FakeRecord(
        {
            "display_name": "S00014",
            "name": "S00014",
            "state": "draft",
            "partner_id": (7, "Industrias Aurora S.L."),
            "invoice_status": "no",
            "amount_total": 0.0,  # Valid zero MUST NOT be flagged as missing required (P1-4)
            "locked": False,  # Valid False boolean MUST NOT be flagged as missing required (P1-4)
            "order_line": lines,
            "secret_token": "",
            "date_order": False,
        }
    )
    forbidden_rec = _FakeRecord({"display_name": "S00099"}, allow_read=False)
    sale_env = _FakeModelEnv({14: rec, 99: forbidden_rec}, fields_meta)
    msg_env = _FakeMailMessageEnv(
        [
            {
                "date": "2026-12-29",
                "body": "<style>.x{color:red}</style><p>Email ceo@aurora.es IBAN ES9121000418450200051332 password=topsecret &amp; sk-secret1234567890</p>",
            }
        ]
    )

    env = _FakeEnv(
        _FakeUser(internal=True),
        {
            "ir.config_parameter": _FakeConfigParamOdoo20({"odoo_tutor.adhoc_record_read_enabled": "1"}),
            "sale.order": sale_env,
            "mail.message": msg_env,
        },
    )

    snap = mod.build_open_record_snapshot(env, "sale.order", 14)
    assert snap["ok"] is True
    assert snap["tool"] == "odoo.read_open_record"
    assert snap["display_name"] == "S00014"
    assert snap["state"] == "Quotation"
    assert snap["fields"]["partner_id"] == "Industrias Aurora S.L."
    assert "secret_token" not in snap["fields"]
    assert "Order Date" in snap["missing_required_fields"]
    assert "Total" not in snap["missing_required_fields"]
    assert "Locked" not in snap["missing_required_fields"]
    assert "Token" not in snap["missing_required_fields"]
    # tax_ids preserved (P1-3)
    assert snap["lines_summary"]["count"] == 1
    assert snap["lines_summary"]["sample"][0]["tax_ids"] == "21% IVA"
    # Chatter PII/secrets scrubbed & style stripped (P0-2)
    chatter_body = snap["chatter_tail"][0]["body"]
    assert "color:red" not in chatter_body
    assert "ceo@aurora.es" not in chatter_body
    assert "ES9121000418450200051332" not in chatter_body
    assert "topsecret" not in chatter_body
    assert "sk-secret1234567890" not in chatter_body
    assert ("is_internal", "=", False) in msg_env.last_domain
    assert sale_env.sudo_called is False
    assert len(json.dumps(snap).encode("utf-8")) <= mod.MAX_SNAPSHOT_JSON_BYTES

    # Forbidden & missing records return identical neutral 'unavailable'
    assert mod.build_open_record_snapshot(env, "sale.order", 99) == {"ok": False, "reason": "unavailable"}
    assert mod.build_open_record_snapshot(env, "sale.order", 999) == {"ok": False, "reason": "unavailable"}
