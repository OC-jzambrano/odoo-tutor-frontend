"""Read-only open-record snapshot builder for ad-hoc Odoo AI Tutor support.

Strictly enforces the authenticated user's Odoo ACLs and record rules (NEVER uses .sudo()
on business models), applies a strict model allowlist + denylist, redacts sensitive/PII
fields and free-text values, and caps serialized payload size to < 6 KB.
"""

from __future__ import annotations

import html as html_lib
import json
import logging
import re
import unicodedata
from typing import Any

_logger = logging.getLogger(__name__)

MAX_SNAPSHOT_JSON_BYTES = 6 * 1024
MAX_SCALAR_FIELDS = 30
MAX_MISSING_FIELDS = 15
MAX_LINE_SAMPLES = 8
MAX_CHATTER_ITEMS = 3
MAX_VALUE_CHARS = 160
MAX_CHATTER_BODY_CHARS = 180
MAX_PG_INT4 = 2_147_483_647

_STYLE_SCRIPT_RE = re.compile(r"<(style|script)\b[^>]*>.*?</\1>", re.IGNORECASE | re.DOTALL)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_MODEL_NAME_RE = re.compile(r"^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$")
_POS_INT_STR_RE = re.compile(r"^[1-9]\d{0,9}$")

# Value-level PII/secret redactors for chatter bodies and free-text fields
_VAL_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_VAL_IBAN_RE = re.compile(r"\b[A-Z]{2}\d{2}[A-Z0-9\s]{10,30}\b")
_VAL_CARD_RE = re.compile(r"\b(?:\d[ -]*?){13,19}\b")
_VAL_PHONE_RE = re.compile(r"(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}\b")
_VAL_SECRET_TOKEN_RE = re.compile(
    r"(?:sk-[A-Za-z0-9_\-]{12,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|"
    r"AIza[0-9A-Za-z_\-]{20,}|Bearer\s+[A-Za-z0-9._\-]{12,}|"
    r"eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,})",
    re.IGNORECASE,
)
_VAL_KV_SECRET_RE = re.compile(
    r"\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S+",
    re.IGNORECASE,
)

DENIED_MODELS = frozenset(
    {
        "res.users",
        "res.users.apikeys",
        "res.users.settings",
        "res.device",
        "res.device.log",
        "ir.config_parameter",
        "ir.model.access",
        "ir.rule",
        "ir.attachment",
        "ir.mail_server",
        "ir.actions.server",
        "fetchmail.server",
        "payment.token",
        "payment.provider",
        "payment.transaction",
        "res.partner.bank",
        "auth_totp.device",
        "hr.employee",
        "hr.contract",
        "hr.version",
        "hr.payslip",
    }
)

_DENIED_PREFIXES = (
    "auth_",
    "odoo_mentor.",
    "res.users.",
    "hr.employee.",
    "hr.payslip.",
    "payment.",
    "account.online.",
    "ir.cron",
    "ir.logging",
    "base.import",
)

# Curated v1 allowlist covering the 6 core modules (sale, purchase, stock, account, crm, project)
# plus supporting product/partner records.
CURATED_MODEL_PROFILES: dict[str, dict[str, Any]] = {
    "sale.order": {
        "fields": (
            "name",
            "state",
            "partner_id",
            "date_order",
            "validity_date",
            "pricelist_id",
            "payment_term_id",
            "invoice_status",
            "delivery_status",
            "amount_untaxed",
            "amount_tax",
            "amount_total",
            "currency_id",
            "user_id",
            "team_id",
            "company_id",
            "locked",
        ),
        "line_field": "order_line",
        "line_fields": (
            "product_id",
            "product_uom_qty",
            "qty_delivered",
            "qty_invoiced",
            "price_unit",
            "discount",
            "tax_ids",
            "price_subtotal",
        ),
    },
    "purchase.order": {
        "fields": (
            "name",
            "state",
            "partner_id",
            "date_order",
            "date_planned",
            "invoice_status",
            "receipt_status",
            "incoterm_id",
            "payment_term_id",
            "amount_untaxed",
            "amount_tax",
            "amount_total",
            "currency_id",
            "user_id",
            "company_id",
        ),
        "line_field": "order_line",
        "line_fields": (
            "product_id",
            "product_qty",
            "qty_received",
            "qty_invoiced",
            "price_unit",
            "tax_ids",
            "price_subtotal",
        ),
    },
    "account.move": {
        "fields": (
            "name",
            "move_type",
            "state",
            "payment_state",
            "partner_id",
            "invoice_date",
            "invoice_date_due",
            "journal_id",
            "invoice_payment_term_id",
            "amount_untaxed",
            "amount_tax",
            "amount_total",
            "amount_residual",
            "currency_id",
            "company_id",
        ),
        "line_field": "invoice_line_ids",
        "line_fields": (
            "product_id",
            "quantity",
            "price_unit",
            "discount",
            "tax_ids",
            "price_subtotal",
        ),
    },
    "stock.picking": {
        "fields": (
            "name",
            "state",
            "picking_type_id",
            "partner_id",
            "location_id",
            "location_dest_id",
            "origin",
            "scheduled_date",
            "date_done",
            "backorder_id",
            "company_id",
        ),
        "line_field": "move_ids",
        "line_fields": (
            "product_id",
            "product_uom_qty",
            "quantity",
            "state",
            "availability",
        ),
    },
    "stock.scrap": {
        "fields": (
            "name",
            "state",
            "product_id",
            "scrap_qty",
            "location_id",
            "scrap_location_id",
            "origin",
            "company_id",
        ),
    },
    "stock.warehouse.orderpoint": {
        "fields": (
            "name",
            "product_id",
            "warehouse_id",
            "location_id",
            "product_min_qty",
            "product_max_qty",
            "qty_on_hand",
            "qty_forecast",
            "qty_to_order",
            "trigger",
            "route_id",
            "company_id",
        ),
    },
    "crm.lead": {
        "fields": (
            "name",
            "type",
            "stage_id",
            "partner_id",
            "expected_revenue",
            "probability",
            "priority",
            "user_id",
            "team_id",
            "date_deadline",
            "active",
            "company_id",
        ),
    },
    "project.project": {
        "fields": (
            "name",
            "partner_id",
            "user_id",
            "stage_id",
            "allow_billable",
            "allow_task_dependencies",
            "allow_milestones",
            "active",
            "company_id",
        ),
    },
    "project.task": {
        "fields": (
            "name",
            "project_id",
            "stage_id",
            "state",
            "partner_id",
            "user_ids",
            "priority",
            "date_deadline",
            "depend_on_ids",
            "dependent_ids",
            "active",
            "company_id",
        ),
    },
    "product.template": {
        "fields": (
            "name",
            "type",
            "is_storable",
            "sale_ok",
            "purchase_ok",
            "list_price",
            "standard_price",
            "categ_id",
            "invoice_policy",
            "service_policy",
            "purchase_line_warn",
            "active",
            "company_id",
        ),
    },
    "product.product": {
        "fields": (
            "name",
            "type",
            "is_storable",
            "sale_ok",
            "purchase_ok",
            "list_price",
            "standard_price",
            "qty_available",
            "virtual_available",
            "categ_id",
            "active",
            "company_id",
        ),
    },
    "res.partner": {
        "fields": (
            "name",
            "is_company",
            "company_type",
            "parent_id",
            "type",
            "country_id",
            "property_product_pricelist",
            "property_payment_term_id",
            "property_supplier_payment_term_id",
            "customer_rank",
            "supplier_rank",
            "active",
            "company_id",
        ),
    },
}

ALLOWED_MODELS = frozenset(CURATED_MODEL_PROFILES.keys())

_SENSITIVE_SUBSTRING_RE = re.compile(
    r"(password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|"
    r"client[_-]?secret|credential|totp|oauth|bearer|cookie|webhook|"
    r"iban|swift|acc_number|bank_account|credit_card|card_number|"
    r"social_security|passport|identification_id|"
    r"salary|wage|private_|home_address|emergency_|birthday|birth_date|visa_no|permit_no|"
    r"email|phone|mobile|street|signature)",
    re.IGNORECASE,
)

_SENSITIVE_BOUNDARY_RE = re.compile(
    r"(?:^|[_\-\s.])(?:tax_id|vat|sin|ssn|bic|cvv|zip|auth|pin|bank|bank_id|bank_ids|partner_bank_id)(?:$|[_\-\s.])",
    re.IGNORECASE,
)


def _redact_sensitive_text(text: str) -> str:
    text = _VAL_KV_SECRET_RE.sub("[REDACTED]", text)
    text = _VAL_SECRET_TOKEN_RE.sub("[REDACTED]", text)
    text = _VAL_EMAIL_RE.sub("[REDACTED_EMAIL]", text)
    text = _VAL_IBAN_RE.sub("[REDACTED_IBAN]", text)
    text = _VAL_CARD_RE.sub("[REDACTED_CARD]", text)
    return _VAL_PHONE_RE.sub("[REDACTED_PHONE]", text)


def _clean_text(value: Any, max_len: int, *, redact_pii: bool = False) -> str:
    if value is None:
        return ""
    raw = str(value)[: max_len * 6]
    raw = _STYLE_SCRIPT_RE.sub(" ", raw)
    raw = _HTML_TAG_RE.sub(" ", raw)
    raw = html_lib.unescape(raw)
    out_chars: list[str] = []
    for ch in raw:
        cat = unicodedata.category(ch)
        if cat in ("Cc", "Cf"):
            if ch in ("\n", "\r", "\t"):
                out_chars.append(" ")
            continue
        if cat in ("Zl", "Zp"):
            out_chars.append(" ")
            continue
        out_chars.append(ch)
    cleaned = re.sub(r"\s+", " ", "".join(out_chars)).strip()
    if redact_pii and cleaned:
        cleaned = _redact_sensitive_text(cleaned)
    return cleaned[:max_len]


def is_allowed_model(model_name: str | None) -> bool:
    clean = (model_name or "").strip().lower()
    if not clean or not _MODEL_NAME_RE.match(clean):
        return False
    if clean in DENIED_MODELS or any(clean.startswith(p) for p in _DENIED_PREFIXES):
        return False
    return clean in ALLOWED_MODELS


def is_sensitive_field(field_name: str, field_meta: dict[str, Any] | None = None) -> bool:
    clean = (field_name or "").strip().lower()
    if not clean:
        return True
    if _SENSITIVE_SUBSTRING_RE.search(clean) or _SENSITIVE_BOUNDARY_RE.search(clean):
        return True
    ftype = str((field_meta or {}).get("type") or "").lower()
    return ftype in {"binary", "image"}


def _is_internal_user(user: Any) -> bool:
    if user is None:
        return False
    has_group = getattr(user, "has_group", None)
    if callable(has_group):
        try:
            return bool(has_group("base.group_user"))
        except Exception:
            return False
    is_internal = getattr(user, "_is_internal", None)
    if callable(is_internal):
        try:
            return bool(is_internal())
        except Exception:
            return False
    return False


def _check_model_read_access(model_env: Any) -> None:
    if hasattr(model_env, "check_access"):
        model_env.check_access("read")
    elif hasattr(model_env, "check_access_rights"):
        model_env.check_access_rights("read", raise_exception=True)
    else:
        raise PermissionError("Model read access check unavailable")


def _check_record_read_access(record: Any) -> None:
    if hasattr(record, "check_access"):
        record.check_access("read")
    elif hasattr(record, "check_access_rule"):
        record.check_access_rule("read")
    else:
        raise PermissionError("Record read access check unavailable")


def _is_feature_enabled(env: Any) -> bool:
    """Read global admin kill-switch compatibly across Odoo 19 & 20; fail closed on errors."""
    try:
        param_env = env["ir.config_parameter"]
        if hasattr(param_env, "sudo"):
            param_env = param_env.sudo()
        getter = getattr(param_env, "get_str", None) or getattr(param_env, "get_param", None)
        if getter is None:
            _logger.warning("ir.config_parameter has no get_str/get_param; disabling record snapshots")
            return False
        raw = getter("odoo_tutor.adhoc_record_read_enabled", "")
        if not str(raw or "").strip():
            raw = getter("odoo_mentor.adhoc_record_read_enabled", "1")
        return str(raw or "1").strip().lower() not in {"0", "false", "no", "off"}
    except Exception:
        _logger.warning("Failed to read adhoc_record_read_enabled; failing closed", exc_info=True)
        return False


def _parse_positive_res_id(res_id: Any) -> int | None:
    if isinstance(res_id, bool | float) or res_id is None:
        return None
    if isinstance(res_id, str):
        stripped = res_id.strip()
        if not _POS_INT_STR_RE.match(stripped):
            return None
        val = int(stripped)
    elif isinstance(res_id, int):
        val = res_id
    else:
        return None
    return val if 1 <= val <= MAX_PG_INT4 else None


def _format_orm_value(value: Any, field_meta: dict[str, Any] | None = None) -> Any:
    if value is None or value is False:
        ftype = str((field_meta or {}).get("type") or "").lower()
        return False if ftype == "boolean" else None
    if isinstance(value, bool):
        return value
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return round(value, 4)
    ftype = str((field_meta or {}).get("type") or "").lower()
    if ftype == "selection" and isinstance(value, str):
        for code, label in (field_meta or {}).get("selection") or []:
            if code == value:
                return _clean_text(label, 80) or value
        return _clean_text(value, 80)
    if hasattr(value, "mapped") and hasattr(value, "ids"):
        if not value:
            return None
        sample_recs = value[:5]
        try:
            _check_record_read_access(sample_recs)
        except Exception:
            return None
        names = [_clean_text(n, 60, redact_pii=True) for n in sample_recs.mapped("display_name") if n]
        if not names:
            return None
        return names[0] if len(value) == 1 else ", ".join(names)[:MAX_VALUE_CHARS]
    if isinstance(value, list | tuple):
        if len(value) == 2 and isinstance(value[0], int) and isinstance(value[1], str):
            return _clean_text(value[1], MAX_VALUE_CHARS, redact_pii=True) or None
        parts = [_clean_text(v, 48, redact_pii=True) for v in value[:5] if v]
        return ", ".join(parts)[:MAX_VALUE_CHARS] if parts else None
    text = _clean_text(value, MAX_VALUE_CHARS, redact_pii=True)
    return text or None


def _extract_scalar_fields(
    rec: Any,
    profile: dict[str, Any],
    all_fields_meta: dict[str, Any],
) -> dict[str, Any]:
    fields_out: dict[str, Any] = {}
    for fname in profile.get("fields", ()):
        if len(fields_out) >= MAX_SCALAR_FIELDS:
            break
        if fname not in all_fields_meta:
            continue
        fmeta = all_fields_meta[fname]
        if is_sensitive_field(fname, fmeta):
            continue
        try:
            raw_val = rec[fname]
        except Exception:
            continue
        formatted = _format_orm_value(raw_val, fmeta)
        if formatted is not None:
            fields_out[fname] = formatted
    return fields_out


def _extract_missing_required(rec: Any, all_fields_meta: dict[str, Any]) -> list[str]:
    missing: list[str] = []
    skip_system = {"id", "create_uid", "create_date", "write_uid", "write_date"}
    for fname, fmeta in all_fields_meta.items():
        if len(missing) >= MAX_MISSING_FIELDS:
            break
        if not fmeta.get("required") or fname in skip_system or is_sensitive_field(fname, fmeta):
            continue
        if str(fmeta.get("type") or "").lower() == "boolean":
            continue
        try:
            raw_val = rec[fname]
        except Exception:
            continue
        is_empty = (
            raw_val is None
            or raw_val is False
            or raw_val == ""
            or (hasattr(raw_val, "__len__") and len(raw_val) == 0)
        )
        if is_empty:
            label = _clean_text(fmeta.get("string") or fname, 60)
            if label:
                missing.append(label)
    return missing


def _extract_lines_summary(
    rec: Any,
    profile: dict[str, Any],
    all_fields_meta: dict[str, Any],
) -> dict[str, Any] | None:
    line_field = profile.get("line_field")
    if not line_field or line_field not in all_fields_meta:
        return None
    try:
        line_records = rec[line_field]
        if line_records is None:
            return {"field": line_field, "count": 0, "sample": []}
        line_count = len(line_records)
        if line_count == 0:
            return {"field": line_field, "count": 0, "sample": []}
        _check_model_read_access(line_records)
        sample_lines = line_records[:MAX_LINE_SAMPLES]
        _check_record_read_access(sample_lines)
        line_meta = line_records.fields_get(attributes=["string", "type", "selection"])
        if not isinstance(line_meta, dict) or not line_meta:
            return {"field": line_field, "count": line_count, "sample": []}
    except Exception:
        return None

    sample_rows: list[dict[str, Any]] = []
    for line_rec in sample_lines:
        row: dict[str, Any] = {}
        for lfname in profile.get("line_fields", ()):
            if lfname not in line_meta:
                continue
            lfmeta = line_meta[lfname]
            if is_sensitive_field(lfname, lfmeta):
                continue
            try:
                lval = _format_orm_value(line_rec[lfname], lfmeta)
            except Exception:
                continue
            if lval is not None:
                row[lfname] = lval
        if row:
            sample_rows.append(row)
    return {"field": line_field, "count": line_count, "sample": sample_rows}


def _extract_chatter_tail(env: Any, clean_model: str, rec_id: int) -> list[dict[str, str]]:
    if "mail.message" not in env:
        return []
    try:
        msg_env = env["mail.message"]
        _check_model_read_access(msg_env)
        msgs = msg_env.search(
            [
                ("model", "=", clean_model),
                ("res_id", "=", rec_id),
                ("message_type", "in", ["comment", "notification"]),
                ("is_internal", "=", False),
            ],
            order="id desc",
            limit=MAX_CHATTER_ITEMS * 3,
        )
        if msgs:
            _check_record_read_access(msgs)
    except Exception:
        return []

    chatter_tail: list[dict[str, str]] = []
    for msg in msgs:
        if len(chatter_tail) >= MAX_CHATTER_ITEMS:
            break
        try:
            body = _clean_text(msg["body"], MAX_CHATTER_BODY_CHARS, redact_pii=True)
            date_str = _clean_text(msg["date"], 32)
        except Exception:
            continue
        if not body:
            continue
        entry = {"body": body}
        if date_str:
            entry["date"] = date_str
        chatter_tail.append(entry)
    return chatter_tail


def _enforce_size_cap(snapshot: dict[str, Any]) -> dict[str, Any]:
    def _size(obj: dict[str, Any]) -> int:
        return len(json.dumps(obj, ensure_ascii=False).encode("utf-8"))

    if _size(snapshot) <= MAX_SNAPSHOT_JSON_BYTES:
        return snapshot

    snapshot["truncated"] = True
    snapshot.pop("chatter_tail", None)
    if _size(snapshot) <= MAX_SNAPSHOT_JSON_BYTES:
        return snapshot

    if "lines_summary" in snapshot:
        for cap in (3, 1, 0):
            snapshot["lines_summary"]["sample"] = snapshot["lines_summary"]["sample"][:cap]
            if _size(snapshot) <= MAX_SNAPSHOT_JSON_BYTES:
                return snapshot

    if snapshot.get("missing_required_fields"):
        snapshot.pop("missing_required_fields", None)
        if _size(snapshot) <= MAX_SNAPSHOT_JSON_BYTES:
            return snapshot

    trimmed: dict[str, Any] = {}
    for k, v in snapshot.get("fields", {}).items():
        trimmed[k] = v
        if _size({**snapshot, "fields": trimmed}) > MAX_SNAPSHOT_JSON_BYTES:
            trimmed.pop(k, None)
            break
    snapshot["fields"] = trimmed
    return snapshot


def build_open_record_snapshot(
    env: Any,
    model_name: str | None,
    res_id: Any,
    *,
    include_lines: bool = True,
    include_chatter: bool = True,
) -> dict[str, Any]:
    """Build a read-only, ACL-checked, PII-redacted snapshot of an open Odoo record."""
    if not _is_internal_user(getattr(env, "user", None)):
        return {"ok": False, "reason": "forbidden"}
    if not _is_feature_enabled(env):
        return {"ok": False, "reason": "disabled"}

    clean_model = (model_name or "").strip().lower()
    if not is_allowed_model(clean_model):
        return {"ok": False, "reason": "model_not_allowed"}

    rec_id = _parse_positive_res_id(res_id)
    if rec_id is None:
        return {"ok": False, "reason": "invalid_res_id"}
    if clean_model not in env:
        return {"ok": False, "reason": "unavailable"}

    model_env = env[clean_model]
    try:
        _check_model_read_access(model_env)
        rec = model_env.browse(rec_id).exists()
        if not rec:
            return {"ok": False, "reason": "unavailable"}
        _check_record_read_access(rec)
        all_fields_meta = model_env.fields_get(
            attributes=["string", "type", "required", "selection"]
        )
        if not isinstance(all_fields_meta, dict) or not all_fields_meta:
            return {"ok": False, "reason": "unavailable"}
    except Exception:
        return {"ok": False, "reason": "unavailable"}

    profile = CURATED_MODEL_PROFILES[clean_model]
    fields_out = _extract_scalar_fields(rec, profile, all_fields_meta)
    missing_required = _extract_missing_required(rec, all_fields_meta)
    lines_summary = (
        _extract_lines_summary(rec, profile, all_fields_meta) if include_lines else None
    )
    chatter_tail = (
        _extract_chatter_tail(env, clean_model, rec_id) if include_chatter else []
    )

    try:
        display_name = _clean_text(rec["display_name"], 120, redact_pii=True) or f"#{rec_id}"
    except Exception:
        display_name = f"#{rec_id}"

    snapshot: dict[str, Any] = {
        "ok": True,
        "tool": "odoo.read_open_record",
        "model": clean_model,
        "res_id": rec_id,
        "display_name": display_name,
        "fields": fields_out,
        "truncated": False,
    }
    if fields_out.get("state"):
        snapshot["state"] = str(fields_out["state"])
    if missing_required:
        snapshot["missing_required_fields"] = missing_required
    if lines_summary is not None:
        snapshot["lines_summary"] = lines_summary
    if chatter_tail:
        snapshot["chatter_tail"] = chatter_tail

    return _enforce_size_cap(snapshot)
