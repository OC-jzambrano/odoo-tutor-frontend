import json
import logging
import os
import re
import time
import uuid
from collections.abc import Mapping
from urllib.parse import quote, urlsplit, urlunsplit

import requests

from odoo import http
from odoo.http import request

_logger = logging.getLogger(__name__)

from ..constants import (
    ADDON_VERSION,
    current_odoo_major_version,
    default_chatbot_ws_base_url,
    default_tutor_plans_url,
)
from ..services.tutor_service_config import (
    backend_api_base_from_ws_url,
    canonical_https_origin,
    parse_activation_response,
    parse_ticket_response,
)
from .ai.ai_bot import AiBot


def _server_api_base_for_request(api_base):
    """Rewrite localhost API targets to host.docker.internal when running in Docker."""
    if not os.path.exists("/.dockerenv"):
        return api_base
    parsed = urlsplit(api_base)
    host = parsed.hostname
    if host in {"localhost", "127.0.0.1"}:
        netloc = f"host.docker.internal:{parsed.port}" if parsed.port else "host.docker.internal"
        return urlunsplit((parsed.scheme, netloc, parsed.path, parsed.query, parsed.fragment))
    return api_base


class AiChatController(http.Controller):
    @staticmethod
    def _env_flag(name, default=False):
        value = os.getenv(name)
        if value is None:
            return default
        return value.strip().lower() in {"1", "true", "yes", "on"}

    @staticmethod
    def _is_dev_env():
        return os.getenv("APP_ENV", "").strip().lower() in {"dev", "development", "local"}

    @classmethod
    def _should_force_dev_onboarding(cls, force_onboarding=False):
        if not cls._is_dev_env():
            return False
        return cls._env_flag("ODOO_TUTOR_FORCE_ONBOARDING", False) or bool(force_onboarding)

    @staticmethod
    def _env_positive_int(name, default):
        value = os.getenv(name)
        if value is None:
            return default
        try:
            parsed = int(value.strip())
        except (TypeError, ValueError):
            return default
        return parsed if parsed > 0 else default

    def _get_ws_base_url(self):
        default_ws_url = default_chatbot_ws_base_url()
        ws_base_url = (
            request.env["ir.config_parameter"]
            .sudo()
            .get_param("odoo_tutor.chatbot_ws_base_url", default_ws_url)
        )
        return (ws_base_url or "").strip() or default_ws_url

    @staticmethod
    def _is_valid_installation_credential(credential):
        return (
            isinstance(credential, str)
            and 32 <= len(credential) <= 4096
            and not any(ord(char) < 32 for char in credential)
        )

    @staticmethod
    def _invalidate_config_param_cache(params):
        """Clear ir.config_parameter ORM cache so concurrent writes become visible."""
        get_param_fn = getattr(params, "_get_param", None)
        if hasattr(get_param_fn, "clear_cache"):
            try:
                get_param_fn.clear_cache(params)
            except Exception:
                _logger.debug(
                    "Could not clear ir.config_parameter._get_param cache",
                    exc_info=True,
                )
        elif hasattr(params, "clear_caches"):
            try:
                params.clear_caches()
            except Exception:
                _logger.debug("Could not clear ir.config_parameter caches", exc_info=True)

    @classmethod
    def _read_config_param_from_cursor(cls, cr, key, default=""):
        """Read an ir.config_parameter value directly from the given cursor."""
        cr.execute(
            "SELECT value FROM ir_config_parameter WHERE key = %s LIMIT 1",
            (key,),
        )
        row = cr.fetchone()
        if not row or row[0] is None:
            return default
        return row[0]

    @classmethod
    def _read_uncached_config_param(cls, key, default=""):
        """Read an ir.config_parameter value in a fresh DB snapshot, bypassing ORM cache."""
        registry = getattr(request.env, "registry", None)
        if registry is not None and hasattr(registry, "cursor"):
            with registry.cursor() as read_cr:
                read_cr.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
                return cls._read_config_param_from_cursor(read_cr, key, default)
        params = request.env["ir.config_parameter"].sudo()
        if hasattr(params, "flush_model"):
            params.flush_model(["key", "value"])
        return cls._read_config_param_from_cursor(request.env.cr, key, default)

    def _provision_credential_on_cursor(
        self, cr, params, installation_id, origin, api_base, odoo_version
    ):
        """Acquire advisory lock, inspect fresh DB rows, and provision once if needed."""
        cr.execute(
            "SELECT pg_advisory_xact_lock(hashtext(%s))",
            ("odoo_tutor_trial_installation:" + installation_id,),
        )
        credential = (
            self._read_config_param_from_cursor(
                cr, "odoo_tutor.installation_credential", ""
            )
            or ""
        )
        activation_status = (
            self._read_config_param_from_cursor(
                cr, "odoo_tutor.activation_status", "inactive"
            )
            or "inactive"
        )
        credential_api_base = (
            self._read_config_param_from_cursor(
                cr, "odoo_tutor.installation_api_base", ""
            )
            or ""
        ).strip()
        if credential_api_base and credential_api_base != api_base:
            # Backend target changed; drop credentials/status bound to the previous backend.
            params.set_param("odoo_tutor.installation_credential", "")
            params.set_param("odoo_tutor.activation_status", "inactive")
            params.set_param("odoo_tutor.installation_api_base", "")
            credential = ""
            activation_status = "inactive"
            credential_api_base = ""
        if activation_status == "revoked":
            return 403, "Tutor service installation was revoked", "", credential_api_base
        if not credential:
            try:
                provisioned = requests.post(
                    api_base + "/odoo/trial-installation",
                    json={
                        "installation_id": installation_id,
                        "origin": origin,
                        "addon_version": ADDON_VERSION,
                        "odoo_version": odoo_version,
                    },
                    headers={"X-Odoo-Version": odoo_version},
                    timeout=(3, 10),
                    allow_redirects=False,
                )
                if provisioned.status_code != 200:
                    return 503, "Tutor trial service is unavailable", "", credential_api_base
                credential = parse_activation_response(
                    provisioned.json(), installation_id
                )
                params.set_param("odoo_tutor.installation_credential", credential)
                params.set_param("odoo_tutor.activation_status", "active")
                params.set_param("odoo_tutor.installation_api_base", api_base)
                credential_api_base = api_base
            except (requests.RequestException, ValueError, TypeError):
                return 503, "Tutor trial service is unavailable", "", credential_api_base
        return None, None, credential, credential_api_base

    def _ensure_installation_credential(
        self, params, installation_id, origin, api_base, odoo_version
    ):
        """Serialize trial provisioning in a fresh READ COMMITTED transaction snapshot."""
        registry = getattr(request.env, "registry", None)
        if registry is not None and hasattr(registry, "cursor"):
            with registry.cursor() as lock_cr:
                lock_cr.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
                lock_params = request.env(cr=lock_cr)["ir.config_parameter"].sudo()
                result = self._provision_credential_on_cursor(
                    lock_cr, lock_params, installation_id, origin, api_base, odoo_version
                )
                lock_cr.commit()
            self._invalidate_config_param_cache(params)
            return result
        if hasattr(params, "flush_model"):
            params.flush_model(["key", "value"])
        result = self._provision_credential_on_cursor(
            request.env.cr, params, installation_id, origin, api_base, odoo_version
        )
        self._invalidate_config_param_cache(params)
        return result

    @classmethod
    def _read_config_params_from_cursor(cls, cr, keys):
        """Read multiple ir.config_parameter values in a single query from the given cursor."""
        placeholders = ", ".join(["%s"] * len(keys))
        cr.execute(
            f"SELECT key, value FROM ir_config_parameter WHERE key IN ({placeholders})",
            tuple(keys),
        )
        rows = cr.fetchall() or []
        return {row[0]: row[1] for row in rows if row and row[0] is not None}

    @classmethod
    def _read_uncached_config_params(cls, keys):
        """Read multiple ir.config_parameter values atomically from a fresh DB snapshot."""
        registry = getattr(request.env, "registry", None)
        if registry is not None and hasattr(registry, "cursor"):
            with registry.cursor() as read_cr:
                return cls._read_config_params_from_cursor(read_cr, keys)
        params = request.env["ir.config_parameter"].sudo()
        if hasattr(params, "flush_model"):
            params.flush_model(["key", "value"])
        return cls._read_config_params_from_cursor(request.env.cr, keys)

    def _refresh_credential_after_401(self, params, current_credential, expected_api_base):
        """Re-read credential + backend binding atomically after 401; retry only if bound to same backend."""
        self._invalidate_config_param_cache(params)
        fresh_values = self._read_uncached_config_params(
            ("odoo_tutor.installation_credential", "odoo_tutor.installation_api_base")
        )
        fresh = fresh_values.get("odoo_tutor.installation_credential") or ""
        fresh_api_base = (fresh_values.get("odoo_tutor.installation_api_base") or "").strip()
        if fresh_api_base != expected_api_base:
            return None
        if fresh and fresh != current_credential and self._is_valid_installation_credential(fresh):
            return fresh
        return None

    def _get_user_lang_info(self):
        raw_lang = (
            getattr(request.env.user, "lang", None)
            or (getattr(request.env, "context", None) or {}).get("lang")
            or "en_US"
        )
        clean_raw = str(raw_lang).strip() if raw_lang else "en_US"
        primary = clean_raw.lower().replace("-", "_").split("_")[0]
        user_lang = "es" if primary == "es" else "en"
        return user_lang, clean_raw or "en_US"

    def _resolve_sample_lang(self, odoo_lang=None):
        """Return a validated installed Odoo language code, falling back to request.env.lang."""
        if isinstance(odoo_lang, str):
            candidate = odoo_lang.strip().replace("-", "_")
            if candidate:
                try:
                    if "res.lang" not in request.env:
                        return candidate
                    installed = {
                        code for code, _ in request.env["res.lang"].sudo().get_installed()
                    }
                    if candidate in installed:
                        return candidate
                except Exception:
                    _logger.debug(
                        "Could not validate installed Odoo language %r", candidate, exc_info=True
                    )
        return getattr(request.env, "lang", None)

    def _run_in_savepoint(self, fn):
        cr = getattr(request.env, "cr", None)
        savepoint = getattr(cr, "savepoint", None)
        if callable(savepoint):
            with savepoint():
                return fn()
        return fn()

    def _fetch_sample_customer(self, lang_ctx):
        Partner = request.env["res.partner"]
        if lang_ctx:
            Partner = Partner.with_context(**lang_ctx)
        company_partner = getattr(getattr(request.env, "company", None), "partner_id", None)
        company_pid = getattr(company_partner, "id", None)
        partner = None
        if company_pid:
            partner = Partner.search(
                [("is_company", "=", True), ("active", "=", True), ("id", "!=", company_pid)],
                limit=1,
            )
        if not partner:
            partner = Partner.search([("is_company", "=", True), ("active", "=", True)], limit=1)
        if not partner:
            partner = Partner.search([("active", "=", True)], limit=1)
        return str(partner.name).strip() if partner and partner.name else None

    def _fetch_sample_products(self, lang_ctx):
        if "product.template" not in request.env:
            return []
        Product = request.env["product.template"]
        if lang_ctx:
            Product = Product.with_context(**lang_ctx)
        # Prefer simple physical goods usable in both Sales and Purchase (without
        # variant attributes or combo configurators) and belonging to the active
        # company so Purchase/Inventory exercises never pick sale-only services
        # or another company's products.
        fields = getattr(Product, "_fields", None)
        field_names = fields if isinstance(fields, Mapping | set | frozenset | tuple | list) else ()
        base_domain = [
            ("sale_ok", "=", True),
            ("active", "=", True),
            ("attribute_line_ids", "=", False),
            ("type", "!=", "combo"),
        ]
        company_id = getattr(getattr(request.env, "company", None), "id", None)
        if (
            "company_id" in field_names
            and isinstance(company_id, int)
            and not isinstance(company_id, bool)
            and company_id > 0
        ):
            base_domain.append(("company_id", "in", [False, company_id]))

        tier_extras = (
            [[("purchase_ok", "=", True), ("type", "=", "consu")], [("purchase_ok", "=", True)], []]
            if "purchase_ok" in field_names
            else [[]]
        )
        simple_products = []
        for extra in tier_extras:
            remaining = 2 - len(simple_products)
            if remaining <= 0:
                break
            exclude_ids = [
                p.id
                for p in simple_products
                if isinstance(getattr(p, "id", None), int) and not isinstance(p.id, bool)
            ]
            domain = base_domain + extra + ([("id", "not in", exclude_ids)] if exclude_ids else [])
            simple_products.extend(Product.search(domain, limit=remaining))
        return [str(p.name).strip() for p in simple_products if p and p.name]

    def _get_sample_records(self, odoo_lang=None):
        """Return lightweight real sample records from the user's DB in their active Odoo language."""
        try:
            if not request.env.user.has_group("base.group_user"):
                return {}
        except Exception:
            return {}

        samples = {}
        resolved_lang = self._resolve_sample_lang(odoo_lang)
        lang_ctx = {"lang": resolved_lang} if resolved_lang else {}

        try:
            customer = self._run_in_savepoint(lambda: self._fetch_sample_customer(lang_ctx))
            if customer:
                samples["customer"] = customer
        except Exception:
            _logger.debug("Could not fetch sample customer record", exc_info=True)

        try:
            products = self._run_in_savepoint(lambda: self._fetch_sample_products(lang_ctx))
            if len(products) >= 1:
                samples["product_1"] = products[0]
            if len(products) >= 2:
                samples["product_2"] = products[1]
        except Exception:
            _logger.debug("Could not fetch sample product records", exc_info=True)

        return samples

    @http.route("/ai_chat/ws_config", type="jsonrpc", auth="user")
    def ws_config(self, **kwargs):
        user_lang, odoo_lang = self._get_user_lang_info()
        return {
            "ws_base_url": self._get_ws_base_url(),
            "enable_skip_step": self._env_flag("ODOO_TUTOR_ENABLE_SKIP_STEP"),
            "hint_badge_auto_hide_ms": self._env_positive_int(
                "ODOO_TUTOR_HINT_BADGE_SECONDS", 30
            ) * 1000,
            "plans_url": default_tutor_plans_url(),
            "user_lang": user_lang,
            "odoo_lang": odoo_lang,
            "sample_records": self._get_sample_records(odoo_lang=odoo_lang),
        }

    @http.route("/ai_chat/ws_ticket", type="jsonrpc", auth="user", methods=["POST"])
    def ws_ticket(self, **kwargs):
        """Request a short-lived ticket from the backend for the logged-in Odoo user."""
        params = request.env["ir.config_parameter"].sudo()
        installation_id = params.get_param("odoo_tutor.installation_id", "") or ""
        credential = params.get_param("odoo_tutor.installation_credential", "") or ""
        activation_status = params.get_param("odoo_tutor.activation_status", "inactive") or "inactive"
        odoo_version = current_odoo_major_version()
        try:
            installation_id = str(uuid.UUID(installation_id))
            origin = canonical_https_origin(
                request.httprequest.headers.get("Origin")
                or request.httprequest.url_root
                or params.get_param("web.base.url", "")
                or ""
            )
            api_base = _server_api_base_for_request(
                backend_api_base_from_ws_url(self._get_ws_base_url())
            )
        except (TypeError, ValueError, UnicodeError):
            return {"error": "Odoo public HTTPS URL is not configured"}
        credential_api_base = (params.get_param("odoo_tutor.installation_api_base", "") or "").strip()
        backend_changed = False
        if credential_api_base and credential_api_base != api_base:
            backend_changed = True
        if activation_status == "revoked" and not backend_changed:
            return {"error": "Tutor service installation was revoked"}
        if not credential or backend_changed:
            _err_status, err_msg, credential, credential_api_base = (
                self._ensure_installation_credential(
                    params, installation_id, origin, api_base, odoo_version
                )
            )
            if err_msg:
                return {"error": err_msg}
        if not self._is_valid_installation_credential(credential):
            return {"error": "Tutor service installation is not active"}
        try:
            ticket_payload = {
                "installation_id": installation_id,
                "user_id": request.env.user.id,
                "login": request.env.user.login,
                "database": request.env.cr.dbname,
                "origin": origin,
                "protocol_version": 1,
                "odoo_version": odoo_version,
            }
            provider_key = (params.get_param("odoo_tutor.llm_api_key", "") or "").strip()
            if provider_key:
                provider = params.get_param("odoo_tutor.llm_provider", "openai") or "openai"
                if provider not in {"openai", "anthropic", "google"}:
                    return {"error": "Configured AI provider is invalid"}
                ticket_payload["provider_config"] = {
                    "provider": provider,
                    "api_key": provider_key,
                }
            user_lang, _odoo_lang = self._get_user_lang_info()
            response = requests.post(
                api_base + "/odoo/ws-ticket",
                json=ticket_payload,
                headers={
                    "Authorization": "Bearer " + credential,
                    "X-Odoo-Version": odoo_version,
                    "X-Odoo-Lang": user_lang,
                },
                timeout=(3, 8),
                allow_redirects=False,
            )
            if response.status_code == 401:
                fresh_credential = self._refresh_credential_after_401(
                    params, credential, api_base
                )
                if fresh_credential:
                    credential = fresh_credential
                    response = requests.post(
                        api_base + "/odoo/ws-ticket",
                        json=ticket_payload,
                        headers={
                            "Authorization": "Bearer " + credential,
                            "X-Odoo-Version": odoo_version,
                            "X-Odoo-Lang": user_lang,
                        },
                        timeout=(3, 8),
                        allow_redirects=False,
                    )
            if response.status_code != 200:
                if response.status_code == 403:
                    params.set_param("odoo_tutor.activation_status", "revoked")
                    params.set_param("odoo_tutor.installation_credential", "")
                    return {"error": "Tutor service installation was revoked; activate it again"}
                detail_text = (response.text or "")[:400]
                _logger.warning(
                    "Tutor ws-ticket rejected (status=%s, origin=%s): %s",
                    response.status_code,
                    origin,
                    detail_text,
                )
                if response.status_code == 401:
                    return {
                        "error": (
                            "Tutor service authentication failed; retry or check "
                            "installation credentials"
                        )
                    }
                if (
                    response.status_code == 422
                    and origin.startswith("http://")
                    and "https" in detail_text.lower()
                ):
                    return {
                        "error": (
                            "Tutor ticket service requires an HTTPS origin "
                            "(set APP_ENV=dev on the local backend to allow loopback HTTP)"
                        )
                    }
                return {"error": "Tutor ticket service rejected the request"}
            try:
                ticket, expires_at = parse_ticket_response(response.json(), time.time())
            except (TypeError, ValueError):
                return {"error": "Tutor ticket service returned an invalid response"}
            if not credential_api_base:
                params.set_param("odoo_tutor.installation_api_base", api_base)
            return {"ticket": ticket, "expires_at": expires_at}
        except (requests.RequestException, ValueError, TypeError, UnicodeError):
            return {"error": "Tutor ticket service is unavailable"}

    @http.route("/ai_chat/session/<string:session_id>/messages", type="jsonrpc", auth="user")
    def session_messages(self, session_id, **kwargs):
        """Fetch a transcript for the authenticated Odoo user."""
        ws_url = self._get_ws_base_url()
        parsed = urlsplit(ws_url)
        host = parsed.hostname or "localhost"
        if host in {"localhost", "127.0.0.1"}:
            host = "host.docker.internal"
        scheme = "https" if parsed.scheme == "wss" else "http"
        port = parsed.port
        base_url = urlunsplit((scheme, f"{host}:{port}" if port else host, "", "", ""))
        try:
            response = requests.get(
                f"{base_url}/session/{session_id}/messages",
                params={"user_login": request.env.user.login, "db": request.env.cr.dbname},
                timeout=10,
            )
            response.raise_for_status()
            return response.json()
        except requests.RequestException as exc:
            return {"error": str(exc), "session_id": session_id, "messages": []}

    @http.route("/ai_chat/record_snapshot", type="jsonrpc", auth="user", methods=["POST"])
    def ai_chat_record_snapshot(
        self,
        model=None,
        res_id=None,
        include_lines=True,
        include_chatter=True,
        **kwargs,
    ):
        """Read-only snapshot of the open Odoo record under the authenticated user's ACLs (never .sudo())."""
        import re as _re

        from ..services.record_snapshot import build_open_record_snapshot

        env = request.env
        raw_cids = ""
        try:
            raw_cids = request.httprequest.cookies.get("cids", "") or ""
        except Exception:
            raw_cids = ""
        if raw_cids:
            try:
                allowed_user_cids = set(env.user.company_ids.ids)
                valid_cids = [
                    int(tok)
                    for tok in _re.split(r"[-,]", raw_cids)
                    if tok.isdigit() and int(tok) in allowed_user_cids
                ]
                if valid_cids:
                    env = env(context={**env.context, "allowed_company_ids": valid_cids})
            except Exception:
                pass

        return build_open_record_snapshot(
            env,
            model,
            res_id,
            include_lines=bool(include_lines),
            include_chatter=bool(include_chatter),
        )

    @http.route("/ai_chat/chat", type="jsonrpc", auth="user", methods=["POST"])
    def get_quickboard_item(self, **kwargs):
        """Main endpoint for the AI chatbot."""
        data = json.loads(request.httprequest.data or "{}")
        ws_session_id = data.get("ws_session_id")

        bot = AiBot(request.env, ws_session_id=ws_session_id)

        try:
            # Parse JSON payload from the request body.
            if request.httprequest.data:
                data = json.loads(request.httprequest.data)
            else:
                raise ValueError("Body is empty")

            message = data.get("message")
            context = data.get("context", {})
            history = data.get("history", [])

            # Validate required message text.
            if not message or not isinstance(message, str):
                raise ValueError("El parámetro 'message' es requerido y debe ser texto")

            return bot._chat(
                message=message, context=context
            )

        except Exception as e:
            return f"Error: {e}"

    @http.route('/ai_chat/validate_exercise', type='jsonrpc', auth='user')
    def validate_exercise(self, exercise_id=None, **kwargs):

        if not exercise_id:
            return {"error": "Missing exercise_id"}

        config_params = request.env['ir.config_parameter'].sudo()

        session_token = (
            config_params.get_param("odoo_tutor.chatbot_session_token", "0") or "0"
        )

        base_url = (
            config_params.get_param("odoo_tutor.chatbot_base_url", "http://0.0.0.0:8001")
            or "http://0.0.0.0:8001"
        )

        url = base_url + "/validate_exercise"

        params = {
            'exercise_id': exercise_id,
            'session_token': session_token,
            'user_login': 'admin',
            'db': http.request.env.cr.dbname
        }

        try:
            response = requests.get(url, params=params, timeout=10)
            return {"result": response.text}
        except Exception as e:
            return {"error": str(e)}

    @http.route("/ai_chat/feedback", type="jsonrpc", auth="user")
    def ai_chat_feedback(self, message_uid, vote=None, comment=None, context=None, message_body_html=None,
                         message_body_text=None, **kw):
        env = request.env
        vals = {
            "user_id": env.user.id,
            "message_uid": message_uid,
            "vote": vote,
            "comment": comment,
            "context_model": (context or {}).get("model"),
            "context_res_id": (context or {}).get("res_id"),
            "context_json": context or {},
            "message_body_html": message_body_html,
            "message_body_text": message_body_text,
        }
        rec = env["ai.chat.feedback"].sudo().create(vals)
        return {"id": rec.id}

    def _recording_proxy_context(self, required_group):
        if not request.env.user.has_group(required_group):
            return {"error": "You do not have permission for this recording action", "status": 403}, None
        params = request.env["ir.config_parameter"].sudo()
        activation_status = params.get_param("odoo_tutor.activation_status", "inactive") or "inactive"
        if activation_status == "revoked":
            return {"error": "Tutor service installation was revoked", "status": 403}, None
        raw_installation_id = params.get_param("odoo_tutor.installation_id", "") or ""
        credential = params.get_param("odoo_tutor.installation_credential", "") or ""
        try:
            installation_id = str(uuid.UUID(raw_installation_id))
            api_base = _server_api_base_for_request(
                backend_api_base_from_ws_url(self._get_ws_base_url())
            )
        except (TypeError, ValueError, UnicodeError):
            return {"error": "Tutor installation is not configured", "status": 503}, None
        if (
            not isinstance(credential, str)
            or not 32 <= len(credential) <= 4096
            or any(ord(char) < 32 for char in credential)
        ):
            return {"error": "Tutor service installation is not active", "status": 401}, None
        roles = []
        if request.env.user.has_group("base.group_system"):
            roles.append("admin")
        if request.env.user.has_group("odoo_mentor.group_odoo_tutor_reviewer"):
            roles.append("reviewer")
        if request.env.user.has_group("odoo_mentor.group_odoo_tutor_expert"):
            roles.append("creator")
        if not roles:
            roles.append("learner")
        headers = {
            "Authorization": "Bearer " + credential,
            "X-Odoo-Database": request.env.cr.dbname,
            "X-Odoo-User-Id": str(request.env.user.id),
            "X-Odoo-User-Login": self._safe_header_value(request.env.user.login),
            "X-Odoo-User-Name": self._safe_header_value(request.env.user.name),
            "X-Odoo-User-Roles": ",".join(roles),
            "X-Odoo-Version": current_odoo_major_version(),
            "X-Odoo-Lang": self._get_user_lang_info()[0],
        }
        base_path = f"{api_base}/odoo/installations/{installation_id}/recording-drafts"
        return None, (base_path, headers)

    @staticmethod
    def _safe_header_value(value, max_len=160):
        cleaned = " ".join(str(value or "").replace("\r", " ").replace("\n", " ").split())[:max_len]
        if not cleaned:
            return ""
        try:
            cleaned.encode("ascii")
            return cleaned
        except UnicodeEncodeError:
            return quote(cleaned, safe=" @._-+/,:;()[]'")

    @staticmethod
    def _parse_positive_int_id(raw_value):
        if isinstance(raw_value, bool) or raw_value is None:
            return None
        if isinstance(raw_value, int):
            return raw_value if raw_value > 0 else None
        text = str(raw_value).strip()
        if text.isdigit():
            parsed = int(text)
            return parsed if parsed > 0 else None
        return None

    def _enrich_author_metadata(self, payload):
        """Resolve numeric Odoo author_id values in batch to author_name/author_login."""
        if not payload:
            return payload

        targets = []
        user_ids = set()

        def _collect(node):
            if isinstance(node, list):
                for item in node:
                    _collect(item)
                return
            if not isinstance(node, dict):
                return
            if "author_id" in node:
                targets.append(node)
                parsed_id = self._parse_positive_int_id(node.get("author_id"))
                if parsed_id:
                    user_ids.add(parsed_id)
            for key in ("draft", "items", "exercises", "data"):
                child = node.get(key)
                if isinstance(child, (dict, list)):
                    _collect(child)

        _collect(payload)
        if not user_ids:
            return payload

        users = request.env["res.users"].sudo().browse(sorted(user_ids)).exists()
        user_map = {
            user.id: {
                "name": user.name or "",
                "login": user.login or "",
            }
            for user in users
        }
        for node in targets:
            parsed_id = self._parse_positive_int_id(node.get("author_id"))
            info = user_map.get(parsed_id)
            if not info:
                continue
            if not str(node.get("author_name") or "").strip() and info["name"]:
                node["author_name"] = info["name"]
            if not str(node.get("author_login") or "").strip() and info["login"]:
                node["author_login"] = info["login"]
        return payload

    def _exercises_proxy_context(self, required_group="odoo_mentor.group_odoo_tutor_expert"):
        err, ctx = self._recording_proxy_context(required_group)
        if err:
            return err, None
        base_path, headers = ctx
        exercises_base = base_path.rsplit("/recording-drafts", 1)[0] + "/exercises"
        return None, (exercises_base, headers)

    @staticmethod
    def _sanitize_exercise_id(raw_id):
        value = str(raw_id or "").strip()
        if not value or len(value) > 128:
            return None
        if not all(ch.isalnum() or ch in {"_", "-", ".", ":"} for ch in value):
            return None
        return value

    @staticmethod
    def _proxy_backend_response(response):
        try:
            body = response.json() if response.content else {}
        except ValueError:
            body = {}
        if not (200 <= response.status_code < 300):
            detail = body.get("detail") if isinstance(body, dict) else None
            return {
                "error": detail or f"Recording service returned status {response.status_code}",
                "status": response.status_code,
            }
        return {"ok": True, "data": body}

    @http.route("/ai_chat/recording_drafts/publish_path", type="jsonrpc", auth="user", methods=["POST"])
    def publish_recording_path_proxy(self, path_title=None, missions=None, auto_approve=False, **kwargs):
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        want_auto_approve = auto_approve is True
        if want_auto_approve and not request.env.user.has_group(
            "odoo_mentor.group_odoo_tutor_reviewer"
        ):
            return {
                "error": "Reviewer permission is required to auto-approve missions",
                "status": 403,
            }
        title = str(path_title or "").strip()[:240]
        if not title:
            return {"error": "Path title is required", "status": 422}
        if not isinstance(missions, list) or len(missions) < 2 or len(missions) > 10:
            return {"error": "Between 2 and 10 missions are required", "status": 422}
        for idx, m in enumerate(missions, start=1):
            if not isinstance(m, dict) or not isinstance(m.get("steps"), list) or not m["steps"]:
                return {"error": f"Mission {idx} must include at least one step", "status": 422}
            if len(m["steps"]) > 20:
                return {"error": f"Mission {idx} exceeds the maximum of 20 steps", "status": 422}
        base_path, headers = ctx
        try:
            response = requests.post(
                f"{base_path}/publish-path",
                json={
                    "path_title": title,
                    "missions": missions,
                    "auto_approve": want_auto_approve,
                },
                headers=headers,
                timeout=(3, 30),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "Could not reach AI backend to publish mission path", "status": 503}

    @http.route("/ai_chat/recording_drafts/polish", type="jsonrpc", auth="user", methods=["POST"])
    def polish_recording_draft_proxy(self, draft=None, **kwargs):
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        if not isinstance(draft, dict):
            return {"error": "Recording draft payload is required", "status": 422}

        raw_steps = draft.get("steps")
        if not isinstance(raw_steps, list) or not raw_steps:
            return {"error": "At least one step is required to polish", "status": 422}

        clean_steps = []
        for item in raw_steps[:200]:
            if not isinstance(item, dict):
                continue
            step_id = str(item.get("id") or "").strip()[:128]
            instruction = str(item.get("instruction") or "").strip()[:2000]
            if not step_id or not instruction:
                continue
            raw_target = item.get("target") if isinstance(item.get("target"), dict) else {}
            action = "change" if raw_target.get("action") == "change" else "click"
            clean_target = {
                "action": action,
                "model": (str(raw_target.get("model") or "").strip()[:240] or None),
                "field": (str(raw_target.get("field") or "").strip()[:240] or None),
                "target_key": (str(raw_target.get("target_key") or "").strip()[:240] or None),
            }
            raw_target_screen = raw_target.get("target_screen")
            if isinstance(raw_target_screen, dict):
                clean_screen = {
                    "model": (str(raw_target_screen.get("model") or "").strip()[:240] or None),
                    "view_type": (str(raw_target_screen.get("view_type") or "").strip()[:60] or None),
                    "action_xml_id": (
                        str(raw_target_screen.get("action_xml_id") or "").strip()[:240] or None
                    ),
                    "menu_xml_id": (
                        str(raw_target_screen.get("menu_xml_id") or "").strip()[:240] or None
                    ),
                }
                if any(clean_screen.values()):
                    clean_target["target_screen"] = clean_screen
            clean_step = {
                "id": step_id,
                "instruction": instruction,
                "target": clean_target,
            }
            label = str(item.get("label") or "").strip()[:120]
            if label:
                clean_step["label"] = label
            breadcrumb = str(item.get("breadcrumb") or "").strip()[:240]
            if breadcrumb:
                clean_step["breadcrumb"] = breadcrumb
            app_name = str(item.get("app_name") or "").strip()[:120]
            if app_name:
                clean_step["app_name"] = app_name
            if item.get("is_optional") is True:
                clean_step["is_optional"] = True
            clean_steps.append(clean_step)

        if not clean_steps:
            return {"error": "At least one valid step is required to polish", "status": 422}

        payload = {
            "title": str(draft.get("title") or "").strip()[:240],
            "module": str(draft.get("module") or "").strip()[:240],
            "steps": clean_steps,
            "include_suspect_review": True,
        }

        params = request.env["ir.config_parameter"].sudo()
        provider_key = (params.get_param("odoo_tutor.llm_api_key", "") or "").strip()
        if provider_key:
            provider = params.get_param("odoo_tutor.llm_provider", "openai") or "openai"
            if provider not in {"openai", "anthropic", "google"}:
                return {"error": "Configured AI provider is invalid", "status": 400}
            payload["provider_config"] = {
                "provider": provider,
                "api_key": provider_key,
            }

        base_path, headers = ctx
        try:
            response = requests.post(
                f"{base_path}/polish",
                json=payload,
                headers=headers,
                timeout=(3, 25),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "AI polish service is unavailable", "status": 503}

    @staticmethod
    def _strip_rejected_draft_step_fields(draft, error_text):
        steps = draft.get("steps")
        if not isinstance(steps, list):
            return None, []
        lower = (error_text or "").lower()
        drop_keys = set()
        for field in (
            "label",
            "is_optional",
            "hint",
            "visual_checkpoint",
            "visual_criteria",
            "reference_screenshot",
        ):
            if field in lower:
                drop_keys.add(field)
        if not drop_keys:
            drop_keys = {
                "label",
                "is_optional",
                "hint",
                "visual_checkpoint",
                "visual_criteria",
                "reference_screenshot",
            }
        stripped_steps = []
        changed = False
        for step in steps:
            if isinstance(step, dict) and any(k in step for k in drop_keys):
                changed = True
                stripped_steps.append({k: v for k, v in step.items() if k not in drop_keys})
            else:
                stripped_steps.append(step)
        if not changed:
            return None, []
        return {**draft, "steps": stripped_steps}, sorted(drop_keys)

    @http.route("/ai_chat/recording_drafts/visual_check", type="jsonrpc", auth="user", methods=["POST"])
    def recording_draft_visual_check_proxy(
        self,
        actual_screenshot=None,
        reference_screenshot=None,
        instruction="",
        visual_criteria=None,
        goal=None,
        model=None,
        lang=None,
        **kwargs,
    ):
        """Proxy Dry-Run semantic visual check requests for expert/reviewer users."""
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        if (
            not isinstance(actual_screenshot, str)
            or not actual_screenshot.strip().startswith("data:image/")
            or len(actual_screenshot.strip()) > 477891
        ):
            return {"error": "Valid actual_screenshot data URI (<= 350 KB) is required", "status": 422}
        clean_ref = None
        if isinstance(reference_screenshot, str) and reference_screenshot.strip():
            stripped_ref = reference_screenshot.strip()
            if not stripped_ref.startswith("data:image/") or len(stripped_ref) > 477891:
                return {"error": "Invalid reference_screenshot data URI", "status": 422}
            clean_ref = stripped_ref
        base_path, headers = ctx
        payload = {
            "actual_screenshot": actual_screenshot.strip(),
            "reference_screenshot": clean_ref,
            "instruction": str(instruction or "")[:1000],
            "visual_criteria": (
                str(visual_criteria)[:500]
                if isinstance(visual_criteria, str) and visual_criteria.strip()
                else None
            ),
            "goal": str(goal)[:300] if isinstance(goal, str) and goal.strip() else None,
            "model": str(model)[:120] if isinstance(model, str) and model.strip() else None,
            "lang": str(lang)[:16] if isinstance(lang, str) and lang.strip() else None,
        }
        try:
            response = requests.post(
                f"{base_path}/visual-check",
                json=payload,
                headers=headers,
                timeout=(2, 6),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {
                "ok": False,
                "data": {"verdict": "uncertain", "confidence": 0.0, "degraded": True},
                "degraded": True,
            }

    @http.route(
        "/ai_chat/recording_drafts/ai_creator/plan",
        type="jsonrpc",
        auth="user",
        methods=["POST"],
    )
    def ai_creator_plan_proxy(
        self, prompt="", module="", max_steps=10, mission_mode="auto", **kwargs
    ):
        """Proxy AI Exercise Creator Stage 1 planning with auto-detected Odoo version & lang."""
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        if not isinstance(prompt, str):
            return {"error": "Prompt must be at least 4 characters", "status": 422}
        clean_prompt = prompt.strip()[:600]
        if len(clean_prompt) < 4:
            return {"error": "Prompt must be at least 4 characters", "status": 422}
        clean_module = (
            module.strip()[:80] if isinstance(module, str) else ""
        ) or "general"
        if isinstance(max_steps, bool):
            resolved_max_steps = 10
        else:
            try:
                resolved_max_steps = max(2, min(int(max_steps or 10), 12))
            except (TypeError, ValueError):
                resolved_max_steps = 10
        raw_mission_mode = (
            mission_mode.strip().lower() if isinstance(mission_mode, str) else ""
        )
        clean_mission_mode = (
            raw_mission_mode if raw_mission_mode in {"auto", "single", "multi"} else "auto"
        )
        lang_short, _ = self._get_user_lang_info()
        detected_version = current_odoo_major_version()

        base_path, headers = ctx
        payload = {
            "prompt": clean_prompt,
            "module": clean_module,
            "odoo_version": detected_version,
            "lang": lang_short,
            "max_steps": resolved_max_steps,
            "include_golden_examples": True,
            "mission_mode": clean_mission_mode,
        }
        try:
            response = requests.post(
                f"{base_path}/ai-creator/plan",
                json=payload,
                headers=headers,
                timeout=(3, 25),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {
                "ok": False,
                "error": "AI Exercise Creator service unavailable",
                "status": 502,
            }

    _RASTER_DATA_URI_RE = re.compile(
        r"^data:image/(?:jpeg|jpg|png|webp);base64,", re.IGNORECASE
    )

    @classmethod
    def _sanitize_raster_data_uri(cls, raw):
        if not isinstance(raw, str):
            return None
        stripped = raw.strip()
        if not stripped or len(stripped) > 477891 or not cls._RASTER_DATA_URI_RE.match(stripped):
            return None
        return stripped

    def _ai_creator_json_proxy(self, suffix, payload, timeout=(3, 25), ctx=None):
        """Shared authenticated proxy helper for AI Exercise Creator tenant routes."""
        if suffix not in {"decide-action", "compile", "heal-step"}:
            return {"ok": False, "error": "Invalid AI Creator endpoint", "status": 400}
        if ctx is None:
            err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")
            if err:
                return err
        if not isinstance(payload, dict):
            return {"ok": False, "error": "JSON object payload is required", "status": 422}
        base_path, headers = ctx
        try:
            response = requests.post(
                f"{base_path}/ai-creator/{suffix}",
                json=payload,
                headers=headers,
                timeout=timeout,
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {
                "ok": False,
                "error": "AI Exercise Creator service unavailable",
                "status": 502,
            }

    @classmethod
    def _sanitize_creator_observation(cls, obs):
        if not isinstance(obs, dict):
            return {"url": "", "elements": []}
        sanitized = dict(obs)
        if isinstance(sanitized.get("elements"), list):
            sanitized["elements"] = sanitized["elements"][:65]
        if "screenshot_data_uri" in sanitized:
            sanitized["screenshot_data_uri"] = cls._sanitize_raster_data_uri(
                sanitized.get("screenshot_data_uri")
            )
        return sanitized

    @http.route(
        "/ai_chat/recording_drafts/ai_creator/decide_action",
        type="jsonrpc",
        auth="user",
        methods=["POST"],
    )
    def ai_creator_decide_action_proxy(
        self, blueprint=None, observation=None, history=None, remaining_steps=8, **kwargs
    ):
        """Proxy Stage 2 next-action decision for the in-browser AI Creator."""
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        if isinstance(remaining_steps, bool):
            safe_remaining = 8
        else:
            try:
                safe_remaining = max(0, min(int(remaining_steps), 30))
            except (TypeError, ValueError):
                safe_remaining = 8
        return self._ai_creator_json_proxy(
            "decide-action",
            {
                "blueprint": blueprint if isinstance(blueprint, dict) else {},
                "observation": self._sanitize_creator_observation(observation),
                "history": history[:40] if isinstance(history, list) else [],
                "remaining_steps": safe_remaining,
            },
            timeout=(3, 25),
            ctx=ctx,
        )

    @http.route(
        "/ai_chat/recording_drafts/ai_creator/compile",
        type="jsonrpc",
        auth="user",
        methods=["POST"],
    )
    def ai_creator_compile_proxy(
        self,
        blueprint=None,
        raw_steps=None,
        final_screenshot=None,
        orm_oracle_passed=None,
        orm_oracle_detail=None,
        run_visual_oracle=True,
        distill_exploration=None,
        **kwargs,
    ):
        """Proxy Stage 3 trace compilation + Business Visual Oracle for in-browser AI Creator."""
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        if not isinstance(raw_steps, list) or not raw_steps:
            return {"ok": False, "error": "At least one explored step is required", "status": 422}
        clean_steps = []
        screenshot_count = 0
        for step in raw_steps[:60]:
            if not isinstance(step, dict):
                continue
            item = dict(step)
            if item.get("reference_screenshot"):
                valid_uri = self._sanitize_raster_data_uri(item.get("reference_screenshot"))
                if valid_uri and screenshot_count < 12:
                    item["reference_screenshot"] = valid_uri
                    screenshot_count += 1
                else:
                    item["reference_screenshot"] = None
            clean_steps.append(item)
        if not clean_steps:
            return {"ok": False, "error": "At least one valid explored step is required", "status": 422}
        clean_final_ss = None
        if isinstance(final_screenshot, str) and final_screenshot.strip():
            clean_final_ss = self._sanitize_raster_data_uri(final_screenshot)
            if not clean_final_ss:
                return {"ok": False, "error": "Invalid final_screenshot data URI", "status": 422}
        payload = {
            "blueprint": blueprint if isinstance(blueprint, dict) else {},
            "raw_steps": clean_steps,
            "final_screenshot": clean_final_ss,
            "run_visual_oracle": bool(run_visual_oracle),
        }
        if isinstance(orm_oracle_passed, bool):
            payload["orm_oracle_passed"] = orm_oracle_passed
        if isinstance(orm_oracle_detail, str) and orm_oracle_detail.strip():
            payload["orm_oracle_detail"] = orm_oracle_detail.strip()[:400]
        if isinstance(distill_exploration, bool):
            payload["distill_exploration"] = distill_exploration
        res = self._ai_creator_json_proxy("compile", payload, timeout=(3, 60), ctx=ctx)
        if (
            isinstance(distill_exploration, bool)
            and isinstance(res, dict)
            and res.get("status") == 422
            and "distill_exploration" in str(res.get("error") or res.get("detail") or "")
        ):
            fallback_payload = dict(payload)
            fallback_payload.pop("distill_exploration", None)
            return self._ai_creator_json_proxy("compile", fallback_payload, timeout=(3, 60), ctx=ctx)
        return res

    @http.route(
        "/ai_chat/recording_drafts/ai_creator/heal_step",
        type="jsonrpc",
        auth="user",
        methods=["POST"],
    )
    def ai_creator_heal_step_proxy(
        self,
        blueprint=None,
        failed_step_index=0,
        failed_step=None,
        failure_reason="",
        observation=None,
        **kwargs,
    ):
        """Proxy Stage 4 self-heal decision for in-browser AI Creator verification."""
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        if isinstance(failed_step_index, int) and not isinstance(failed_step_index, bool):
            safe_idx = max(0, min(failed_step_index, 20))
        else:
            safe_idx = 0
        clean_reason = str(failure_reason or "").strip()[:400] or "Step verification failed"
        return self._ai_creator_json_proxy(
            "heal-step",
            {
                "blueprint": blueprint if isinstance(blueprint, dict) else {},
                "failed_step_index": safe_idx,
                "failed_step": failed_step if isinstance(failed_step, dict) else {},
                "failure_reason": clean_reason,
                "observation": self._sanitize_creator_observation(observation),
            },
            timeout=(3, 25),
            ctx=ctx,
        )

    @http.route("/ai_chat/recording_drafts/save", type="jsonrpc", auth="user", methods=["POST"])
    def save_recording_draft_proxy(self, draft=None, **kwargs):
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        if not isinstance(draft, dict):
            return {"error": "Recording draft payload is required", "status": 422}
        base_path, headers = ctx
        try:
            response = requests.put(
                base_path,
                json=draft,
                headers=headers,
                timeout=(3, 10),
                allow_redirects=False,
            )
            stripped_fields = []
            if response.status_code == 422 and "extra" in (response.text or "").lower():
                fallback_draft, stripped_fields = self._strip_rejected_draft_step_fields(draft, response.text)
                if fallback_draft is not None:
                    response = requests.put(
                        base_path,
                        json=fallback_draft,
                        headers=headers,
                        timeout=(3, 10),
                        allow_redirects=False,
                    )
            proxied = self._proxy_backend_response(response)
            if proxied.get("ok") and stripped_fields:
                proxied["stripped_fields"] = stripped_fields
            return proxied
        except requests.RequestException:
            return {"error": "Recording service is unavailable", "status": 503}

    @http.route("/ai_chat/recording_drafts/list", type="jsonrpc", auth="user", methods=["POST"])
    def list_recording_drafts_proxy(self, offset=0, **kwargs):
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        base_path, headers = ctx
        try:
            safe_offset = max(0, int(offset or 0))
            response = requests.get(
                base_path,
                params={"offset": safe_offset},
                headers=headers,
                timeout=(3, 10),
                allow_redirects=False,
            )
            proxied = self._proxy_backend_response(response)
            if proxied.get("ok"):
                self._enrich_author_metadata(proxied.get("data"))
            return proxied
        except (requests.RequestException, TypeError, ValueError):
            return {"error": "Recording service is unavailable", "status": 503}

    @http.route("/ai_chat/recording_drafts/review_list", type="jsonrpc", auth="user", methods=["POST"])
    def list_review_drafts_proxy(self, review_status=None, offset=0, **kwargs):
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_reviewer")
        if err:
            return err
        base_path, headers = ctx
        params = {"offset": max(0, int(offset or 0))}
        if review_status in {"pending_review", "approved", "rejected"}:
            params["review_status"] = review_status
        try:
            response = requests.get(
                f"{base_path}/review",
                params=params,
                headers=headers,
                timeout=(3, 10),
                allow_redirects=False,
            )
            proxied = self._proxy_backend_response(response)
            if proxied.get("ok"):
                self._enrich_author_metadata(proxied.get("data"))
            return proxied
        except requests.RequestException:
            return {"error": "Recording service is unavailable", "status": 503}

    @http.route("/ai_chat/recording_drafts/review_detail", type="jsonrpc", auth="user", methods=["POST"])
    def review_draft_detail_proxy(self, recording_id=None, author_id=None, **kwargs):
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_reviewer")
        if err:
            return err
        try:
            safe_id = str(uuid.UUID(str(recording_id)))
        except (TypeError, ValueError):
            return {"error": "Invalid recording ID", "status": 422}
        base_path, headers = ctx
        params = {"author_id": str(author_id)} if author_id else {}
        try:
            response = requests.get(
                f"{base_path}/review/{safe_id}",
                params=params,
                headers=headers,
                timeout=(3, 10),
                allow_redirects=False,
            )
            proxied = self._proxy_backend_response(response)
            if proxied.get("ok"):
                self._enrich_author_metadata(proxied.get("data"))
            return proxied
        except requests.RequestException:
            return {"error": "Recording service is unavailable", "status": 503}

    @http.route("/ai_chat/recording_drafts/review_decision", type="jsonrpc", auth="user", methods=["POST"])
    def review_draft_decision_proxy(
        self, recording_id=None, decision=None, comment=None, author_id=None, **kwargs
    ):
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_reviewer")
        if err:
            return err
        try:
            safe_id = str(uuid.UUID(str(recording_id)))
        except (TypeError, ValueError):
            return {"error": "Invalid recording ID", "status": 422}
        if decision not in {"approved", "rejected"}:
            return {"error": "Invalid review decision", "status": 422}
        payload = {"decision": decision}
        if isinstance(comment, str) and comment.strip():
            payload["comment"] = comment.strip()[:240]
        if author_id is not None and str(author_id).strip():
            payload["author_id"] = str(author_id).strip()[:240]
        base_path, headers = ctx
        try:
            response = requests.post(
                f"{base_path}/review/{safe_id}",
                json=payload,
                headers=headers,
                timeout=(3, 25),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "Recording service is unavailable", "status": 503}

    @http.route("/ai_chat/recording_drafts/review_publish", type="jsonrpc", auth="user", methods=["POST"])
    def review_draft_publish_proxy(self, recording_id=None, author_id=None, **kwargs):
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_reviewer")
        if err:
            return err
        try:
            safe_id = str(uuid.UUID(str(recording_id)))
        except (TypeError, ValueError):
            return {"error": "Invalid recording ID", "status": 422}
        payload = {}
        if author_id is not None and str(author_id).strip():
            payload["author_id"] = str(author_id).strip()[:240]
        base_path, headers = ctx
        try:
            response = requests.post(
                f"{base_path}/review/{safe_id}/publish",
                json=payload,
                headers=headers,
                timeout=(3, 25),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "Recording service is unavailable", "status": 503}

    @http.route("/ai_chat/exercises/list", type="jsonrpc", auth="user", methods=["POST"])
    def list_exercises_proxy(
        self, q=None, module=None, status=None, version=None, scope=None, offset=0, **kwargs
    ):
        err, ctx = self._exercises_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        base_path, headers = ctx
        params = {"offset": max(0, int(offset or 0))}
        if isinstance(q, str) and q.strip():
            params["q"] = q.strip()[:120]
        if isinstance(module, str) and module.strip():
            params["module"] = module.strip()[:120]
        if status in {"all", "published", "pending_review", "draft", "rejected"}:
            params["status"] = status
        if scope in {"tenant", "global", "all"}:
            params["scope"] = scope
        if isinstance(version, str) and version.strip():
            params["version"] = version.strip()[:32]
        try:
            response = requests.get(
                base_path,
                params=params,
                headers=headers,
                timeout=(3, 10),
                allow_redirects=False,
            )
            proxied = self._proxy_backend_response(response)
            if proxied.get("ok"):
                self._enrich_author_metadata(proxied.get("data"))
            return proxied
        except (requests.RequestException, TypeError, ValueError):
            return {"error": "Exercise service is unavailable", "status": 503}

    @http.route("/ai_chat/exercises/detail", type="jsonrpc", auth="user", methods=["POST"])
    def exercise_detail_proxy(self, exercise_id=None, **kwargs):
        err, ctx = self._exercises_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        safe_id = self._sanitize_exercise_id(exercise_id)
        if not safe_id:
            return {"error": "Invalid exercise ID", "status": 422}
        base_path, headers = ctx
        try:
            response = requests.get(
                f"{base_path}/{safe_id}",
                headers=headers,
                timeout=(3, 10),
                allow_redirects=False,
            )
            proxied = self._proxy_backend_response(response)
            if proxied.get("ok"):
                self._enrich_author_metadata(proxied.get("data"))
            return proxied
        except requests.RequestException:
            return {"error": "Exercise service is unavailable", "status": 503}

    @http.route("/ai_chat/exercises/update", type="jsonrpc", auth="user", methods=["POST"])
    def update_exercise_proxy(self, exercise_id=None, draft=None, **kwargs):
        err, ctx = self._exercises_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        safe_id = self._sanitize_exercise_id(exercise_id)
        if not safe_id:
            return {"error": "Invalid exercise ID", "status": 422}
        if not isinstance(draft, dict):
            return {"error": "Exercise payload is required", "status": 422}
        base_path, headers = ctx
        try:
            response = requests.put(
                f"{base_path}/{safe_id}",
                json=draft,
                headers=headers,
                timeout=(3, 15),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "Exercise service is unavailable", "status": 503}

    @http.route("/ai_chat/exercises/delete", type="jsonrpc", auth="user", methods=["POST"])
    def delete_exercise_proxy(self, exercise_id=None, **kwargs):
        err, ctx = self._exercises_proxy_context("odoo_mentor.group_odoo_tutor_expert")
        if err:
            return err
        safe_id = self._sanitize_exercise_id(exercise_id)
        if not safe_id:
            return {"error": "Invalid exercise ID", "status": 422}
        base_path, headers = ctx
        try:
            response = requests.delete(
                f"{base_path}/{safe_id}",
                headers=headers,
                timeout=(3, 15),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "Exercise service is unavailable", "status": 503}

    def _onboarding_proxy_context(self):
        """Resolve authenticated backend URL and server-trusted headers for onboarding."""
        params = request.env["ir.config_parameter"].sudo()
        activation_status = params.get_param("odoo_tutor.activation_status", "inactive") or "inactive"
        raw_installation_id = params.get_param("odoo_tutor.installation_id", "") or ""
        credential = params.get_param("odoo_tutor.installation_credential", "") or ""
        odoo_version = current_odoo_major_version()
        try:
            installation_id = str(uuid.UUID(raw_installation_id))
            origin = canonical_https_origin(
                request.httprequest.headers.get("Origin")
                or request.httprequest.url_root
                or params.get_param("web.base.url", "")
                or ""
            )
            api_base = _server_api_base_for_request(
                backend_api_base_from_ws_url(self._get_ws_base_url())
            )
        except (TypeError, ValueError, UnicodeError):
            return {"error": "Tutor installation is not configured", "status": 503}, None

        credential_api_base = (params.get_param("odoo_tutor.installation_api_base", "") or "").strip()
        backend_changed = bool(credential_api_base and credential_api_base != api_base)
        if activation_status == "revoked" and not backend_changed:
            return {"error": "Tutor service installation was revoked", "status": 403}, None

        if not credential or backend_changed:
            err_status, err_msg, credential, _ = self._ensure_installation_credential(
                params, installation_id, origin, api_base, odoo_version
            )
            if err_msg:
                return {"error": err_msg, "status": err_status or 503}, None

        if not self._is_valid_installation_credential(credential):
            return {"error": "Tutor service installation is not active", "status": 401}, None

        user_lang, _odoo_lang = self._get_user_lang_info()
        headers = {
            "Authorization": "Bearer " + credential,
            "X-Odoo-Database": request.env.cr.dbname,
            "X-Odoo-User-Id": str(request.env.user.id),
            "X-Odoo-User-Login": self._safe_header_value(request.env.user.login),
            "X-Odoo-Origin": origin,
            "X-Odoo-Version": odoo_version,
            "X-Odoo-Lang": user_lang,
        }
        base_path = f"{api_base}/odoo/installations/{installation_id}/onboarding"
        return None, (base_path, headers, origin)

    @staticmethod
    def _sanitize_visitor_id(raw_visitor_id):
        value = str(raw_visitor_id or "").strip()
        if not value or not (8 <= len(value) <= 64):
            return None
        if not all(ch.isalnum() or ch in {"_", "-"} for ch in value):
            return None
        return value

    @staticmethod
    def _sanitize_onboarding_profile(profile):
        if not isinstance(profile, dict):
            return {"error": "Profile payload is required", "status": 422}, None

        email = str(profile.get("email") or "").strip().lower()[:254]
        if not email or "@" not in email or "." not in email.split("@", 1)[-1] or " " in email:
            return {"error": "Please enter a valid work email.", "status": 422}, None

        raw_topics = profile.get("topics")
        if not isinstance(raw_topics, list):
            return {"error": "Select at least one focus area to continue.", "status": 422}, None

        allowed_topics = {
            "Sales",
            "CRM",
            "Inventory",
            "Purchase",
            "Accounting",
            "Project",
            "Manufacturing",
            "Team Onboarding",
        }
        topics = []
        for item in raw_topics[:16]:
            cleaned = str(item or "").strip()[:80]
            if cleaned in allowed_topics and cleaned not in topics:
                topics.append(cleaned)
        if not topics:
            return {"error": "Select at least one focus area to continue.", "status": 422}, None

        payload = {
            "email": email,
            "topics": topics,
            "database": request.env.cr.dbname,
            "user_id": request.env.user.id,
            "login": request.env.user.login,
        }

        full_name = str(profile.get("full_name") or profile.get("fullName") or "").strip()[:160]
        if full_name:
            payload["full_name"] = full_name

        phone = str(profile.get("phone") or "").strip()[:40]
        if phone:
            payload["phone"] = phone

        company = str(profile.get("company") or "").strip()[:160]
        if company:
            payload["company"] = company

        role = str(profile.get("role") or "").strip().lower()[:64]
        if role in {"operations", "sales", "finance", "inventory", "consultant", "founder", "other"}:
            payload["role"] = role

        odoo_version = str(
            profile.get("odoo_version") or profile.get("odooVersion") or ""
        ).strip().lower()[:32]
        if odoo_version in {
            "20",
            "19",
            "18",
            "17",
            "16",
            "older",
            "not_using_yet",
            "not_sure",
        }:
            payload["odoo_version"] = odoo_version

        return None, payload

    @http.route("/ai_chat/onboarding/status", type="jsonrpc", auth="user", methods=["POST"])
    def onboarding_status_proxy(self, visitor_id=None, force_onboarding=False, **kwargs):
        force_dev = self._should_force_dev_onboarding(force_onboarding)
        err, ctx = self._onboarding_proxy_context()
        if err:
            if force_dev:
                return {
                    "ok": True,
                    "needs_profile": True,
                    "can_skip": True,
                    "auto_open": True,
                    "profile": None,
                    "available_exercises": None,
                    "dev_forced": True,
                }
            return err
        base_path, headers, _origin = ctx
        safe_visitor_id = self._sanitize_visitor_id(visitor_id)
        if safe_visitor_id:
            headers = {**headers, "X-Odoo-Visitor-Id": safe_visitor_id}
        try:
            user_lang, _odoo_lang = self._get_user_lang_info()
            response = requests.get(
                f"{base_path}/status",
                params={"lang": user_lang},
                headers=headers,
                timeout=(3, 6),
                allow_redirects=False,
            )
            if response.status_code in (404, 405, 501):
                if force_dev:
                    return {
                        "ok": True,
                        "needs_profile": True,
                        "can_skip": True,
                        "auto_open": True,
                        "profile": None,
                        "available_exercises": None,
                        "dev_forced": True,
                    }
                return {
                    "ok": True,
                    "needs_profile": False,
                    "can_skip": False,
                    "auto_open": False,
                    "unsupported": True,
                }
            if not (200 <= response.status_code < 300):
                if force_dev:
                    return {
                        "ok": True,
                        "needs_profile": True,
                        "can_skip": True,
                        "auto_open": True,
                        "profile": None,
                        "available_exercises": None,
                        "dev_forced": True,
                    }
                return self._proxy_backend_response(response)
            body = response.json() if response.content else {}
            if not isinstance(body, dict):
                body = {}
            available_exercises = body.get("available_exercises")
            if not isinstance(available_exercises, list):
                available_exercises = None
            result = {
                "ok": True,
                "needs_profile": bool(body.get("needs_profile", False)),
                "can_skip": bool(body.get("can_skip", False)),
                "auto_open": bool(body.get("auto_open", False)),
                "profile": body.get("profile") if isinstance(body.get("profile"), dict) else None,
                "available_exercises": available_exercises,
                "creator_reward_claimed": body.get("creator_reward_claimed"),
                "creator_reward_enabled": body.get("creator_reward_enabled"),
                "creator_reward_days": body.get("creator_reward_days"),
                "exercise_creation_enabled": body.get("exercise_creation_enabled"),
                "trial_expires_at": body.get("trial_expires_at"),
                "is_demo": body.get("is_demo", body.get("demo_mode")),
            }
            if force_dev:
                result.update(
                    {
                        "needs_profile": True,
                        "can_skip": True,
                        "auto_open": True,
                        "dev_forced": True,
                    }
                )
            return result
        except (requests.RequestException, ValueError, TypeError):
            if force_dev:
                return {
                    "ok": True,
                    "needs_profile": True,
                    "can_skip": True,
                    "auto_open": True,
                    "profile": None,
                    "available_exercises": None,
                    "dev_forced": True,
                }
            return {"error": "Onboarding service is unavailable", "status": 503}

    @http.route("/ai_chat/proactive/suggestion", type="jsonrpc", auth="user", methods=["POST"])
    def proactive_suggestion_proxy(
        self,
        friction_type=None,
        model=None,
        route=None,
        view_type=None,
        action_xml_id=None,
        menu_xml_id=None,
        error_message=None,
        recent_labels=None,
        dismissed_exercise_ids=None,
        lang=None,
        **kwargs,
    ):
        """Proxy zero-LLM proactive friction suggestion requests; fail silently on backend errors."""
        if not request.env.user.has_group("base.group_user"):
            return {"ok": True, "suggestion": None}

        allowed_friction_types = {
            "error_dialog",
            "nav_thrashing",
            "form_abandonment",
            "form_hesitation",
            "empty_search",
            "screen_visit",
        }
        if not isinstance(friction_type, str) or friction_type not in allowed_friction_types:
            return {"ok": True, "suggestion": None}

        err, ctx = self._onboarding_proxy_context()
        if err:
            return {"ok": True, "suggestion": None}
        base_path, headers, _origin = ctx
        proactive_url = base_path.removesuffix("/onboarding") + "/proactive-suggestion"
        user_lang, _odoo_lang = self._get_user_lang_info()
        resolved_lang = user_lang if user_lang in {"en", "es"} else (
            lang if isinstance(lang, str) and lang in {"en", "es"} else "en"
        )

        def _clamp_str(val, max_len):
            if not isinstance(val, str):
                return None
            cleaned = "".join(ch for ch in val if ord(ch) >= 32 or ch in "\t\n\r").strip()
            return cleaned[:max_len] if cleaned else None

        def _clamp_list(val, max_items, max_item_len):
            if not isinstance(val, list):
                return []
            out = []
            for item in val[:max_items]:
                cleaned = _clamp_str(item, max_item_len)
                if cleaned:
                    out.append(cleaned)
            return out

        installed_modules = None
        try:
            mods = self._run_in_savepoint(
                lambda: request.env["ir.module.module"]
                .sudo()
                .search_read([("state", "=", "installed")], ["name"])
            )
            installed_modules = [m["name"] for m in mods if m.get("name")]
        except Exception:
            installed_modules = None

        payload = {
            "friction_type": friction_type,
            "model": _clamp_str(model, 128),
            "route": _clamp_str(route, 240),
            "view_type": _clamp_str(view_type, 32),
            "action_xml_id": _clamp_str(action_xml_id, 128),
            "menu_xml_id": _clamp_str(menu_xml_id, 128),
            "error_message": _clamp_str(error_message, 240),
            "recent_labels": _clamp_list(recent_labels, 8, 80),
            "dismissed_exercise_ids": _clamp_list(dismissed_exercise_ids, 100, 160),
            "installed_modules": installed_modules,
            "lang": resolved_lang,
        }
        try:
            response = requests.post(
                proactive_url,
                json=payload,
                params={"lang": resolved_lang},
                headers=headers,
                timeout=(2, 4),
                allow_redirects=False,
            )
            if response.status_code != 200:
                return {"ok": True, "suggestion": None}
            body = response.json() if response.content else {}
            raw_suggestion = body.get("suggestion") if isinstance(body, dict) else None
            suggestion = raw_suggestion if isinstance(raw_suggestion, dict) else None
            return {"ok": True, "suggestion": suggestion}
        except (requests.RequestException, ValueError, TypeError):
            return {"ok": True, "suggestion": None}

    @http.route("/ai_chat/exercises/progress", type="jsonrpc", auth="user", methods=["POST"])
    def exercise_progress_proxy(self, **kwargs):
        err, ctx = self._onboarding_proxy_context()
        if err:
            return err
        base_path, headers, _origin = ctx
        try:
            response = requests.get(
                base_path.rsplit("/onboarding", 1)[0] + "/progress",
                headers=headers, timeout=(3, 6), allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "Exercise progress is unavailable", "status": 503}

    @http.route("/ai_chat/progress/me", type="jsonrpc", auth="user", methods=["POST"])
    def track_progress_me_proxy(self, **kwargs):
        """Return the authenticated internal student's Track Progress summary."""
        if not request.env.user.has_group("base.group_user"):
            return {"error": "Internal user access required", "status": 403}
        err, ctx = self._onboarding_proxy_context()
        if err:
            return err
        base_path, headers, _origin = ctx
        lang_short, _ = self._get_user_lang_info()
        installed_modules_csv = None
        try:
            mods = self._run_in_savepoint(
                lambda: request.env["ir.module.module"]
                .sudo()
                .search_read([("state", "=", "installed")], ["name", "application"])
            )
            ordered = sorted(
                (m for m in mods if m.get("name")),
                key=lambda m: (0 if m.get("application") else 1, str(m["name"])),
            )
            parts = []
            budget = 3500
            used = 0
            for m in ordered:
                name = str(m["name"]).strip()
                if not name:
                    continue
                add_len = len(name) + (3 if parts else 0)
                if used + add_len > budget:
                    break
                parts.append(name)
                used += add_len
            if parts:
                installed_modules_csv = ",".join(parts)
        except Exception:
            installed_modules_csv = None

        query_params = {"lang": lang_short}
        if installed_modules_csv:
            query_params["installed_modules"] = installed_modules_csv
        try:
            response = requests.get(
                base_path.rsplit("/onboarding", 1)[0] + "/progress/me",
                params=query_params,
                headers=headers,
                timeout=(3, 10),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "Progress service unavailable", "status": 503}

    @staticmethod
    def _parse_team_progress_filters(days=30, role=""):
        if isinstance(days, bool):
            safe_days = 30
        else:
            try:
                safe_days = max(1, min(int(days or 30), 365))
            except (TypeError, ValueError, OverflowError):
                safe_days = 30
        clean_role = (
            "".join(ch for ch in role if ord(ch) >= 32).strip()[:64]
            if isinstance(role, str)
            else ""
        )
        return safe_days, clean_role

    @http.route("/ai_chat/progress/team", type="jsonrpc", auth="user", methods=["POST"])
    def track_progress_team_proxy(self, days=30, role="", **kwargs):
        """Return installation-scoped Team Adoption Dashboard (admin/reviewer only)."""
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_reviewer")
        if err:
            return err
        base_path, headers = ctx
        lang_short, _ = self._get_user_lang_info()
        safe_days, clean_role = self._parse_team_progress_filters(days=days, role=role)
        query_params = {"days": safe_days, "lang": lang_short}
        if clean_role:
            query_params["role"] = clean_role
        progress_url = base_path.rsplit("/recording-drafts", 1)[0] + "/progress/team"
        try:
            response = requests.get(
                progress_url,
                params=query_params,
                headers=headers,
                timeout=(3, 12),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "Team adoption service unavailable", "status": 503}

    _TEAM_EXPORT_MAX_BYTES = 5 * 1024 * 1024

    @http.route("/ai_chat/progress/team/export", type="http", auth="user", methods=["GET"])
    def track_progress_team_export_proxy(self, days=30, role="", **kwargs):
        """Stream Go-Live Team Adoption CSV report (admin/reviewer only)."""
        sec_headers = [
            ("Cache-Control", "no-store"),
            ("X-Content-Type-Options", "nosniff"),
            ("Cross-Origin-Resource-Policy", "same-origin"),
        ]
        err, ctx = self._recording_proxy_context("odoo_mentor.group_odoo_tutor_reviewer")
        if err:
            return request.make_response(
                err.get("error", "Forbidden"),
                headers=[("Content-Type", "text/plain; charset=utf-8")] + sec_headers,
                status=err.get("status", 403),
            )
        base_path, headers = ctx
        lang_short, _ = self._get_user_lang_info()
        safe_days, clean_role = self._parse_team_progress_filters(days=days, role=role)
        query_params = {"days": safe_days, "lang": lang_short}
        if clean_role:
            query_params["role"] = clean_role
        export_url = base_path.rsplit("/recording-drafts", 1)[0] + "/progress/team/export"
        try:
            with requests.get(
                export_url,
                params=query_params,
                headers=headers,
                timeout=(3, 15),
                allow_redirects=False,
                stream=True,
            ) as response:
                if response.status_code != 200:
                    return request.make_response(
                        "Could not export team adoption report",
                        headers=[("Content-Type", "text/plain; charset=utf-8")] + sec_headers,
                        status=response.status_code if 400 <= response.status_code < 600 else 502,
                    )
                content_type = str(response.headers.get("Content-Type") or "").lower()
                if "text/csv" not in content_type:
                    return request.make_response(
                        "Unexpected export content type",
                        headers=[("Content-Type", "text/plain; charset=utf-8")] + sec_headers,
                        status=502,
                    )
                chunks = []
                total_bytes = 0
                for chunk in response.iter_content(chunk_size=65536):
                    if not chunk:
                        continue
                    total_bytes += len(chunk)
                    if total_bytes > self._TEAM_EXPORT_MAX_BYTES:
                        return request.make_response(
                            "Team adoption export exceeds maximum size",
                            headers=[("Content-Type", "text/plain; charset=utf-8")] + sec_headers,
                            status=502,
                        )
                    chunks.append(chunk)
                csv_bytes = b"".join(chunks)
        except requests.RequestException:
            return request.make_response(
                "Team adoption export unavailable",
                headers=[("Content-Type", "text/plain; charset=utf-8")] + sec_headers,
                status=503,
            )
        return request.make_response(
            csv_bytes,
            headers=[
                ("Content-Type", "text/csv; charset=utf-8"),
                ("Content-Disposition", 'attachment; filename="odoo-tutor-team-adoption.csv"'),
            ]
            + sec_headers,
            status=200,
        )

    @http.route("/ai_chat/onboarding/profile", type="jsonrpc", auth="user", methods=["POST"])
    def onboarding_profile_proxy(self, profile=None, visitor_id=None, **kwargs):
        err, ctx = self._onboarding_proxy_context()
        if err:
            return err
        validation_err, clean_payload = self._sanitize_onboarding_profile(profile)
        if validation_err:
            return validation_err
        base_path, headers, origin = ctx
        clean_payload["origin"] = origin
        safe_visitor_id = self._sanitize_visitor_id(visitor_id)
        if safe_visitor_id:
            headers = {**headers, "X-Odoo-Visitor-Id": safe_visitor_id}
            clean_payload["visitor_id"] = safe_visitor_id
        try:
            response = requests.post(
                f"{base_path}/profile",
                json=clean_payload,
                headers=headers,
                timeout=(3, 10),
                allow_redirects=False,
            )
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "Onboarding service is unavailable", "status": 503}

    @http.route("/ai_chat/onboarding/skip", type="jsonrpc", auth="user", methods=["POST"])
    def onboarding_skip_proxy(self, visitor_id=None, **kwargs):
        err, ctx = self._onboarding_proxy_context()
        if err:
            return err
        base_path, headers, origin = ctx
        skip_payload = {
            "database": request.env.cr.dbname,
            "user_id": request.env.user.id,
            "login": request.env.user.login,
            "origin": origin,
        }
        safe_visitor_id = self._sanitize_visitor_id(visitor_id)
        if safe_visitor_id:
            headers = {**headers, "X-Odoo-Visitor-Id": safe_visitor_id}
            skip_payload["visitor_id"] = safe_visitor_id
        try:
            response = requests.post(
                f"{base_path}/skip",
                json=skip_payload,
                headers=headers,
                timeout=(3, 8),
                allow_redirects=False,
            )
            if response.status_code in (404, 405, 501):
                return {"ok": True, "skipped": True, "unsupported": True}
            return self._proxy_backend_response(response)
        except requests.RequestException:
            return {"error": "Onboarding service is unavailable", "status": 503}

    @http.route("/ai_chat/exercise_completion", type="jsonrpc", auth="user", methods=["POST"])
    def record_exercise_completion(
        self,
        exercise_id=None,
        exercise_title=None,
        module=None,
        duration_seconds=None,
        **kwargs,
    ):
        """Persist an exercise completion in Odoo and best-effort forward to the Tutor backend."""
        clean_exercise_id = self._sanitize_exercise_id(exercise_id)
        if not clean_exercise_id:
            return {"error": "Valid exercise_id is required", "status": 422}

        clean_title = str(exercise_title or "").strip()[:240] or clean_exercise_id
        clean_module = str(module or "").strip()[:120] or False

        safe_duration = False
        if duration_seconds is not None and not isinstance(duration_seconds, bool):
            try:
                parsed_duration = int(round(float(duration_seconds)))
                if parsed_duration >= 0:
                    safe_duration = parsed_duration
            except (TypeError, ValueError):
                safe_duration = False

        rec = request.env["ai.exercise.completion"].sudo().create(
            {
                "user_id": request.env.user.id,
                "exercise_id": clean_exercise_id,
                "exercise_title": clean_title,
                "module": clean_module,
                "duration_seconds": safe_duration or 0,
            }
        )

        backend_synced = False
        err, ctx = self._onboarding_proxy_context()
        if not err and ctx:
            onboarding_base, headers, _origin = ctx
            completions_url = onboarding_base.rsplit("/onboarding", 1)[0] + "/exercise-completions"
            forward_headers = {
                **headers,
                "X-Odoo-User-Name": self._safe_header_value(request.env.user.name),
            }
            payload = {
                "exercise_id": clean_exercise_id,
                "exercise_title": clean_title,
                "module": clean_module or None,
                "duration_seconds": safe_duration if safe_duration is not False else None,
                "user_id": request.env.user.id,
                "user_login": request.env.user.login or "",
                "user_name": request.env.user.name or "",
                "database": request.env.cr.dbname,
                "completed_at": rec.completed_at.isoformat() if rec.completed_at else None,
            }
            try:
                response = requests.post(
                    completions_url,
                    json=payload,
                    headers=forward_headers,
                    timeout=(2, 5),
                    allow_redirects=False,
                )
                backend_synced = response.status_code < 400
            except requests.RequestException:
                backend_synced = False

        return {
            "ok": True,
            "id": rec.id,
            "backend_synced": backend_synced,
        }
