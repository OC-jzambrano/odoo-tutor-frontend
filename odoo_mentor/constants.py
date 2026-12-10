import os
import re
from urllib.parse import urlsplit

ADDON_VERSION = "19.0.1.0.0"
DEFAULT_ODOO_MAJOR_VERSION = "19"
DEFAULT_CHATBOT_WS_BASE_URL = "wss://tutor-backend.iapps.bond/ws"
DEV_CHATBOT_WS_BASE_URL = "ws://localhost:8001/ws"
DEFAULT_TUTOR_PLANS_URL = "https://odoo-tutor.odoo.com/pricing"
_DEV_ENV_VALUES = {"dev", "development", "local"}
_MAJOR_VERSION_RE = re.compile(r"^(?:saas~)?(\d{1,3})\b")


def current_odoo_major_version():
    """Return the running Odoo major version string (e.g. '19'), defaulting to '19'."""
    try:
        from odoo import release
    except ImportError:
        return DEFAULT_ODOO_MAJOR_VERSION

    version_info = getattr(release, "version_info", None)
    if isinstance(version_info, (tuple, list)) and version_info:
        major = str(version_info[0]).strip()
        if major.isdigit():
            return major
    major_version = str(getattr(release, "major_version", "") or "").strip()
    match = _MAJOR_VERSION_RE.match(major_version)
    if match:
        return match.group(1)
    return DEFAULT_ODOO_MAJOR_VERSION


def is_dev_environment():
    """Return True only when APP_ENV explicitly selects local development mode."""
    return os.getenv("APP_ENV", "prod").strip().lower() in _DEV_ENV_VALUES


def default_chatbot_ws_base_url():
    """Return the default WebSocket URL for the active APP_ENV (prod by default)."""
    return DEV_CHATBOT_WS_BASE_URL if is_dev_environment() else DEFAULT_CHATBOT_WS_BASE_URL


def default_tutor_plans_url():
    """Return the configured external pricing URL, falling back to the default."""
    raw = (os.getenv("ODOO_TUTOR_PLANS_URL") or "").strip()
    if not raw:
        return DEFAULT_TUTOR_PLANS_URL
    try:
        parsed = urlsplit(raw)
    except ValueError:
        return DEFAULT_TUTOR_PLANS_URL
    if parsed.scheme in ("https", "http") and parsed.netloc:
        return raw
    return DEFAULT_TUTOR_PLANS_URL
