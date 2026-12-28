"""Unit tests for localized, ACL-safe _get_sample_records in ai_chat.py."""

import contextlib
import importlib.util
import sys
import types
from pathlib import Path
from unittest.mock import MagicMock

ROOT = Path(__file__).parents[1]


def _load_ai_chat():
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

    saved = {}
    for name in (
        "odoo",
        "odoo.http",
        "requests",
        "odoo_mentor",
        "odoo_mentor.controllers",
        "odoo_mentor.controllers.ai",
        "odoo_mentor.controllers.ai_chat",
        "odoo_mentor.services",
    ):
        saved[name] = sys.modules.get(name)

    sys.modules["odoo"] = odoo_mod
    sys.modules["odoo.http"] = http_mod
    sys.modules["requests"] = requests_mod

    pkg_odoo_mentor = types.ModuleType("odoo_mentor")
    pkg_odoo_mentor.__path__ = [str(ROOT / "odoo_mentor")]
    pkg_controllers = types.ModuleType("odoo_mentor.controllers")
    pkg_controllers.__path__ = [str(ROOT / "odoo_mentor/controllers")]
    pkg_ai = types.ModuleType("odoo_mentor.controllers.ai")
    pkg_ai.__path__ = [str(ROOT / "odoo_mentor/controllers/ai")]
    pkg_services = types.ModuleType("odoo_mentor.services")
    pkg_services.__path__ = [str(ROOT / "odoo_mentor/services")]

    sys.modules["odoo_mentor"] = pkg_odoo_mentor
    sys.modules["odoo_mentor.controllers"] = pkg_controllers
    sys.modules["odoo_mentor.controllers.ai"] = pkg_ai
    sys.modules["odoo_mentor.services"] = pkg_services

    for rel in (
        "odoo_mentor/services/runtime_config.py",
        "odoo_mentor/services/ws_ticket.py",
        "odoo_mentor/controllers/ai/http_utils.py",
        "odoo_mentor/controllers/ai_chat.py",
    ):
        path = ROOT / rel
        if not path.exists():
            continue
        mod_name = rel[:-3].replace("/", ".")
        spec = importlib.util.spec_from_file_location(mod_name, path)
        mod = importlib.util.module_from_spec(spec)
        sys.modules[mod_name] = mod
        spec.loader.exec_module(mod)

    return sys.modules["odoo_mentor.controllers.ai_chat"], http_mod, saved


def _restore_modules(saved):
    for name, mod in saved.items():
        if mod is None:
            sys.modules.pop(name, None)
        else:
            sys.modules[name] = mod


class _FakeEnv(dict):
    def __init__(self, models, *, is_internal=True, lang="en_US", company_partner_id=1, cr=None):
        super().__init__(models)
        self.user = MagicMock()
        self.user.has_group.return_value = is_internal
        self.lang = lang
        self.company = types.SimpleNamespace(partner_id=types.SimpleNamespace(id=company_partner_id))
        self.cr = cr


def test_get_sample_records_uses_installed_odoo_lang_without_sudo():
    ai_chat, http_mod, saved = _load_ai_chat()
    try:
        partner_model = MagicMock()
        partner_ctx = MagicMock()
        partner_model.with_context.return_value = partner_ctx
        partner_ctx.search.return_value = types.SimpleNamespace(name="Cliente Demo S.L.")

        product_model = MagicMock()
        product_ctx = MagicMock()
        product_model.with_context.return_value = product_ctx
        product_ctx.search.return_value = [
            types.SimpleNamespace(name="Armario con puertas"),
            types.SimpleNamespace(name="Caja de almacenamiento"),
        ]

        lang_model = MagicMock()
        lang_model.sudo.return_value.get_installed.return_value = [("es_ES", "Spanish"), ("en_US", "English")]

        savepoint_calls = []

        class FakeCr:
            @contextlib.contextmanager
            def savepoint(self):
                savepoint_calls.append("enter")
                yield

        env = _FakeEnv(
            {
                "res.partner": partner_model,
                "product.template": product_model,
                "res.lang": lang_model,
            },
            is_internal=True,
            lang="en_US",
            company_partner_id=99,
            cr=FakeCr(),
        )
        http_mod.request = types.SimpleNamespace(env=env)
        ai_chat.request = http_mod.request

        ctrl = ai_chat.AiChatController()
        result = ctrl._get_sample_records(odoo_lang="es-ES")

        assert result == {
            "customer": "Cliente Demo S.L.",
            "product_1": "Armario con puertas",
            "product_2": "Caja de almacenamiento",
        }
        partner_model.sudo.assert_not_called()
        product_model.sudo.assert_not_called()
        partner_model.with_context.assert_called_once_with(lang="es_ES")
        product_model.with_context.assert_called_once_with(lang="es_ES")
        assert len(savepoint_calls) == 2
    finally:
        _restore_modules(saved)


def test_get_sample_records_blocks_portal_users():
    ai_chat, http_mod, saved = _load_ai_chat()
    try:
        partner_model = MagicMock()
        env = _FakeEnv({"res.partner": partner_model}, is_internal=False)
        http_mod.request = types.SimpleNamespace(env=env)
        ai_chat.request = http_mod.request

        ctrl = ai_chat.AiChatController()
        assert ctrl._get_sample_records(odoo_lang="es_ES") == {}
        partner_model.search.assert_not_called()
    finally:
        _restore_modules(saved)


def test_get_sample_records_falls_back_on_uninstalled_lang_and_isolates_sql_error():
    ai_chat, http_mod, saved = _load_ai_chat()
    try:
        partner_model = MagicMock()
        partner_model.with_context.return_value.search.side_effect = RuntimeError("SQL error")

        product_model = MagicMock()
        product_ctx = MagicMock()
        product_model.with_context.return_value = product_ctx
        product_ctx.search.return_value = [types.SimpleNamespace(name="Escritorio grande")]

        lang_model = MagicMock()
        lang_model.sudo.return_value.get_installed.return_value = [("es_ES", "Spanish")]

        class FakeCr:
            @contextlib.contextmanager
            def savepoint(self):
                yield

        env = _FakeEnv(
            {
                "res.partner": partner_model,
                "product.template": product_model,
                "res.lang": lang_model,
            },
            is_internal=True,
            lang="es_ES",
            cr=FakeCr(),
        )
        http_mod.request = types.SimpleNamespace(env=env)
        ai_chat.request = http_mod.request

        ctrl = ai_chat.AiChatController()
        result = ctrl._get_sample_records(odoo_lang="fr_FR")

        assert result == {"product_1": "Escritorio grande"}
        product_model.with_context.assert_called_once_with(lang="es_ES")
    finally:
        _restore_modules(saved)


def test_fetch_sample_products_prefers_purchasable_goods_and_company_scope():
    ai_chat, http_mod, saved = _load_ai_chat()
    try:
        product_model = MagicMock()
        # Odoo 19/20 exposes Model._fields as types.MappingProxyType (not dict).
        product_model._fields = types.MappingProxyType(
            {"sale_ok": True, "purchase_ok": True, "company_id": True}
        )
        product_ctx = MagicMock()
        product_ctx._fields = product_model._fields
        product_model.with_context.return_value = product_ctx
        product_ctx.search.side_effect = [
            [types.SimpleNamespace(id=11, name="Caja de almacenamiento")],
            [types.SimpleNamespace(id=22, name="Armario con puertas")],
        ]

        env = _FakeEnv({"product.template": product_model}, is_internal=True, lang="es_ES")
        env.company = types.SimpleNamespace(id=7, partner_id=types.SimpleNamespace(id=1))
        http_mod.request = types.SimpleNamespace(env=env)
        ai_chat.request = http_mod.request

        ctrl = ai_chat.AiChatController()
        names = ctrl._fetch_sample_products({"lang": "es_ES"})

        assert names == ["Caja de almacenamiento", "Armario con puertas"]
        assert product_ctx.search.call_count == 2
        first_domain = product_ctx.search.call_args_list[0].args[0]
        second_domain = product_ctx.search.call_args_list[1].args[0]
        assert ("company_id", "in", [False, 7]) in first_domain
        assert ("purchase_ok", "=", True) in first_domain
        assert ("type", "=", "consu") in first_domain
        assert ("id", "not in", [11]) in second_domain
        assert product_ctx.search.call_args_list[1].kwargs["limit"] == 1

        # Empty company recordset (id=False) must NOT inject ("company_id", "in", [False, False]).
        product_ctx.search.reset_mock()
        product_ctx.search.side_effect = [[types.SimpleNamespace(id=11, name="A"), types.SimpleNamespace(id=12, name="B")]]
        env.company = types.SimpleNamespace(id=False, partner_id=types.SimpleNamespace(id=False))
        ctrl._fetch_sample_products({"lang": "es_ES"})
        domain_no_company = product_ctx.search.call_args_list[0].args[0]
        assert not any(clause[0] == "company_id" for clause in domain_no_company)
    finally:
        _restore_modules(saved)
