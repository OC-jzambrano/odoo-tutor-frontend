import json
import logging
from odoo.http import request

from ...constants import DEFAULT_CHATBOT_WS_BASE_URL

_logger = logging.getLogger(__name__)

try:
    from websocket import create_connection
except Exception:
    create_connection = None


class AiBot:
    def __init__(self, env, ws_session_id=None):
        self.env = env
        self.ws_session_id = ws_session_id
        self.ws_base_url = (
            (
                self.env["ir.config_parameter"]
                .sudo()
                .get_param("odoo_tutor.chatbot_ws_base_url", DEFAULT_CHATBOT_WS_BASE_URL)
                or DEFAULT_CHATBOT_WS_BASE_URL
            ).strip()
            or DEFAULT_CHATBOT_WS_BASE_URL
        )

    def _ws_url(self, *, user_login: str, db: str, session_id: str | None):
        # Match query parameters used by the JS client.
        parts = [f"user_login={user_login}", f"db={db}"]
        if session_id:
            parts.append(f"session_id={session_id}")
        return self.ws_base_url + "?" + "&".join(parts)

    def _chat(self, message: str, context: dict):
        if not create_connection:
            return {"response": "Missing dependency: websocket-client"}

        user_login = request.env.user.login
        db = request.env.cr.dbname
        # Reuse the frontend WebSocket session ID when provided.
        session_id = self.ws_session_id

        url = self._ws_url(user_login=user_login, db=db, session_id=session_id)

        ws = None
        try:
            ws = create_connection(url, timeout=20)

            payload = {
                "type": "chat",
                "message": message,
                "context": context or {},
            }
            ws.send(json.dumps(payload))

            raw = ws.recv()  # Expect final JSON response from backend.
            data = json.loads(raw) if raw else {}

            return {
                "response": data.get("response"),
                "exercise_id": data.get("exercise_id"),
            }
        except Exception as e:
            _logger.exception("WS chat failed: %s", e)
            return {"response": "WS communication error", "error": str(e)}
        finally:
            try:
                if ws:
                    ws.close()
            except Exception:
                pass
