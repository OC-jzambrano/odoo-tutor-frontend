from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
COMPOSE_PATH = ROOT / "docker-compose.documents.yml"


def _service_block(compose_text: str, service_name: str) -> str:
    match = re.search(
        rf"^  {re.escape(service_name)}:\n(.*?)(?=^  [a-zA-Z0-9_-]+:|\nvolumes:|\Z)",
        compose_text,
        flags=re.MULTILINE | re.DOTALL,
    )
    assert match is not None, f"Missing '{service_name}' service in {COMPOSE_PATH.name}"
    return match.group(1)


def test_docker_compose_defines_mandatory_dual_language_odoo20_stack():
    compose = COMPOSE_PATH.read_text(encoding="utf-8")

    assert re.search(r"^name:\s*odoo-tutor-frontend-20\s*$", compose, flags=re.MULTILINE)
    assert not re.search(r"^  odoo:\s*$", compose, flags=re.MULTILINE), (
        "Legacy single-container 'odoo' service must not exist; use 'en' and 'es'."
    )

    db_block = _service_block(compose, "db")
    en_block = _service_block(compose, "en")
    es_block = _service_block(compose, "es")

    assert "container_name: odoo-tutor-frontend-20-db" in db_block

    assert "image: odoo-mentor:20-local" in en_block
    assert "container_name: odoo-tutor-frontend-20-en" in en_block
    assert '"127.0.0.1:8071:8069"' in en_block
    assert "--database=odoo20_local" in en_block
    assert "--db-filter=^odoo20_local$" in en_block
    assert "host.docker.internal:host-gateway" in en_block

    assert "image: odoo-mentor:20-local" in es_block
    assert "container_name: odoo-tutor-frontend-20-es" in es_block
    assert '"127.0.0.1:8072:8069"' in es_block
    assert "--database=odoo20_es" in es_block
    assert "--db-filter=^odoo20_es$" in es_block
    assert "host.docker.internal:host-gateway" in es_block
