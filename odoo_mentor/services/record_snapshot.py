"""Read-only open-record snapshot builder for ad-hoc Odoo AI Tutor support.

Strictly enforces the authenticated user's Odoo ACLs and record rules (NEVER uses .sudo()
on business models), applies a strict model allowlist + denylist, redacts sensitive/PII
fields, and caps serialized payload size to < 6 KB.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

_logger = logging.getLogger(__name__)

MAX_SNAPSHOT_JSON_BYTES = 6 * 1024
MAX_SCALAR_FIELDS = 30
MAX_MISSING_FIELDS = 15
MAX_LINE_SAMPLES = 8
MAX_CHATTER_ITEMS = 3
MAX_VALUE_CHARS = 160
MAX_CHATTER_BODY_CHARS = 180

_HTML_TAG_RE = re.compile(r"<[^>]+>")
_MODEL_NAME_RE = re.compile(r"^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$")

DENIED_MODELS = frozenset(
    {
        "res.users",
        "res.users.apikeys",
        "res.users.settings",
        "ir.config_parameter",
        "ir.model.access",
        "ir.rule",
        "ir.attachment",
        "ir.mail_server",
        "fetchmail.server",
        "payment.token",
        "payment.provider",
        "res.partner.bank",
        "auth_totp.device",
        "hr.contract",
        "hr.payslip",
    }
)

_DENIED_PREFIXES = (
    "auth_",
    "odoo_mentor.",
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
            "taxes_id",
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

_SENSITIVE_FIELD_RE = re.compile(
    r"(password|passwd|secret|token|api[_-]?key|credential|auth|totp|oauth|"
    r"iban|swift|bic|acc_number|bank_account|credit_card|card_number|cvv|"
    r"ssn|sin|social_security|passport|identification_id|tax_id|vat|"
    r"salary|wage|bank_ids|private_|home_address|emergency_|"
    r"email|phone|mobile|street|zip|signature)",
    re.IGNORECASE,
)


def _clean_text(value: Any, max_len: int) -> str:
    if value is None:
        return ""
    text = str(value)
    text = _HTML_TAG_RE.sub(" ", text)
    cleaned = "".join(ch if ord(ch) >= 32 else " " for ch in text)
    return re.sub(r"\s+", " ", cleaned).strip()[:max_len]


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
    if _SENSITIVE_FIELD_RE.search(clean):
        return True
    ftype = str((field_meta or {}).get("type") or "").lower()
    if ftype in {"binary", "image"}:
        return True
    return False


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
        selection = (field_meta or {}).get("selection") or []
        for code, label in selection:
            if code == value:
                return _clean_text(label, 80) or value
        return _clean_text(value, 80)
    if hasattr(value, "mapped") and hasattr(value, "ids"):
        # Recordset (Many2one / Many2many / One2many)
        if not value:
            return None
        names = [_clean_text(n, 60) for n in value[:5].mapped("display_name") if n]
        if not names:
            return None
        return names[0] if len(value) == 1 else ", ".join(names)[:MAX_VALUE_CHARS]
    if isinstance(value, (list, tuple)):
        if len(value) == 2 and isinstance(value[0], int) and isinstance(value[1], str):
            return _clean_text(value[1], MAX_VALUE_CHARS) or None
        parts = [_clean_text(v, 48) for v in value[:5] if v]
        return ", ".join(parts)[:MAX_VALUE_CHARS] if parts else None
    text = _clean_text(value, MAX_VALUE_CHARS)
    return text or None


def _check_model_read_access(model_env: Any) -> None:
    if hasattr(model_env, "check_access"):
        model_env.check_access("read")
    elif hasattr(model_env, "check_access_rights"):
        model_env.check_access_rights("read", raise_exception=True)


def _check_record_read_access(record: Any) -> None:
    if hasattr(record, "check_access"):
        record.check_access("read")
    elif hasattr(record, "check_access_rule"):
        record.check_access_rule("read")


def _is_feature_enabled(env: Any) -> bool:
    try:
        param_env = env["ir.config_parameter"]
        if hasattr(param_env, "sudo"):
            param_env = param_env.sudo()
        raw = param_env.get_param("odoo_mentor.adhoc_record_read_enabled", "1")
        return str(raw or "1").strip().lower() not in {"0", "false", "no", "off"}
    except Exception:
        return True


def build_open_record_snapshot(
    env: Any,
    model_name: str | None,
    res_id: Any,
    *,
    include_lines: bool = True,
    include_chatter: bool = True,
) -> dict[str, Any]:
    """Build a read-only, ACL-checked, PII-redacted snapshot of an open Odoo record."""
    user = getattr(env, "user", None)
    if user is None or (hasattr(user, "_is_internal") and not user._is_internal()):
        return {"ok": False, "reason": "forbidden"}

    if not _is_feature_enabled(env):
        return {"ok": False, "reason": "disabled"}

    clean_model = (model_name or "").strip().lower()
    if not is_allowed_model(clean_model):
        return {"ok": False, "reason": "model_not_allowed"}

    if isinstance(res_id, bool):
        return {"ok": False, "reason": "invalid_res_id"}
    try:
        rec_id = int(res_id)
    except (TypeError, ValueError):
        return {"ok": False, "reason": "invalid_res_id"}
    if rec_id <= 0:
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
    except Exception:
        # Neutral error: never reveal whether a forbidden record ID exists.
        return {"ok": False, "reason": "unavailable"}

    profile = CURATED_MODEL_PROFILES[clean_model]
    try:
        all_fields_meta = model_env.fields_get(
            attributes=["string", "type", "required", "selection"]
        )
    except Exception:
        all_fields_meta = {}

    fields_out: dict[str, Any] = {}
    for fname in profile.get("fields", ()):
        if len(fields_out) >= MAX_SCALAR_FIELDS:
            break
        if all_fields_meta and fname not in all_fields_meta:
            continue
        fmeta = all_fields_meta.get(fname, {})
        if is_sensitive_field(fname, fmeta):
            continue
        try:
            raw_val = rec[fname]
        except Exception:
            continue
        formatted = _format_orm_value(raw_val, fmeta)
        if formatted is not None:
            fields_out[fname] = formatted

    # Detect missing required fields on the open record (non-sensitive only)
    missing_required: list[str] = []
    for fname, fmeta in all_fields_meta.items():
        if len(missing_required) >= MAX_MISSING_FIELDS:
            break
        if not fmeta.get("required") or is_sensitive_field(fname, fmeta):
            continue
        if fname in {"id", "create_uid", "create_date", "write_uid", "write_date"}:
            continue
        try:
            raw_val = rec[fname]
        except Exception:
            continue
        if raw_val in (None, False, "") or (hasattr(raw_val, "__len__") and len(raw_val) == 0):
            label = _clean_text(fmeta.get("string") or fname, 60)
            if label:
                missing_required.append(label)

    # Summarize One2Many lines (e.g. order_line, invoice_line_ids, move_ids)
    lines_summary: dict[str, Any] | None = None
    line_field = profile.get("line_field")
    if include_lines and line_field and (not all_fields_meta or line_field in all_fields_meta):
        try:
            line_records = rec[line_field]
            line_count = len(line_records) if line_records is not None else 0
            line_model_env = line_records if line_records else None
            line_meta = (
                line_model_env.fields_get(attributes=["string", "type", "selection"])
                if line_model_env is not None and hasattr(line_model_env, "fields_get")
                else {}
            )
            sample_rows: list[dict[str, Any]] = []
            for line_rec in line_records[:MAX_LINE_SAMPLES]:
                row: dict[str, Any] = {}
                for lfname in profile.get("line_fields", ()):
                    lfmeta = line_meta.get(lfname, {})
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
            lines_summary = {
                "field": line_field,
                "count": line_count,
                "sample": sample_rows,
            }
        except Exception:
            lines_summary = None

    # Summarize last 3 chatter messages if user has read access to mail.message
    chatter_tail: list[dict[str, str]] = []
    if include_chatter and "mail.message" in env:
        try:
            msg_env = env["mail.message"]
            _check_model_read_access(msg_env)
            msgs = msg_env.search(
                [
                    ("model", "=", clean_model),
                    ("res_id", "=", rec_id),
                    ("message_type", "in", ["comment", "notification"]),
                ],
                order="id desc",
                limit=MAX_CHATTER_ITEMS,
            )
            for msg in msgs:
                body = _clean_text(msg["body"], MAX_CHATTER_BODY_CHARS)
                if not body:
                    continue
                date_str = _clean_text(msg["date"], 32)
                entry = {"body": body}
                if date_str:
                    entry["date"] = date_str
                chatter_tail.append(entry)
        except Exception:
            chatter_tail = []

    try:
        display_name = _clean_text(rec["display_name"], 120) or f"#{rec_id}"
    except Exception:
        display_name = f"#{rec_id}"

    state_val = fields_out.get("state")

    snapshot: dict[str, Any] = {
        "ok": True,
        "tool": "odoo.read_open_record",
        "model": clean_model,
        "res_id": rec_id,
        "display_name": display_name,
        "fields": fields_out,
        "truncated": False,
    }
    if state_val:
        snapshot["state"] = str(state_val)
    if missing_required:
        snapshot["missing_required_fields"] = missing_required
    if lines_summary is not None:
        snapshot["lines_summary"] = lines_summary
    if chatter_tail:
        snapshot["chatter_tail"] = chatter_tail

    # Enforce hard < 6 KB JSON cap
    encoded = json.dumps(snapshot, ensure_ascii=False).encode("utf-8")
    if len(encoded) > MAX_SNAPSHOT_JSON_BYTES:
        snapshot.pop("chatter_tail", None)
        snapshot["truncated"] = True
        encoded = json.dumps(snapshot, ensure_ascii=False).encode("utf-8")
    if len(encoded) > MAX_SNAPSHOT_JSON_BYTES and "lines_summary" in snapshot:
        snapshot["lines_summary"]["sample"] = snapshot["lines_summary"]["sample"][:3]
        snapshot["truncated"] = True
        encoded = json.dumps(snapshot, ensure_ascii=False).encode("utf-8")
    if len(encoded) > MAX_SNAPSHOT_JSON_BYTES:
        trimmed: dict[str, Any] = {}
        for k, v in snapshot["fields"].items():
            trimmed[k] = v
            candidate = {**snapshot, "fields": trimmed, "truncated": True}
            if len(json.dumps(candidate, ensure_ascii=False).encode("utf-8")) > MAX_SNAPSHOT_JSON_BYTES:
                trimmed.pop(k, None)
                break
        snapshot["fields"] = trimmed
        snapshot["truncated"] = True

    return snapshot
