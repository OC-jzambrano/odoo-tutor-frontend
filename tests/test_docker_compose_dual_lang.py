import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COMPOSE_PATH = ROOT / "docker-compose.documents.yml"


def _strip_yaml_comments(text: str) -> str:
    cleaned_lines = []
    for raw_line in text.splitlines():
        in_single = False
        in_double = False
        out = []
        for idx, ch in enumerate(raw_line):
            if ch == "'" and not in_double:
                in_single = not in_single
            elif ch == '"' and not in_single:
                in_double = not in_double
            elif (
                ch == "#"
                and not in_single
                and not in_double
                and (idx == 0 or raw_line[idx - 1].isspace())
            ):
                break
            out.append(ch)
        cleaned_lines.append("".join(out).rstrip())
    return "\n".join(cleaned_lines)


def _services_section(compose_text: str) -> str:
    match = re.search(
        r"^services:[ \t]*\n(.*?)(?=^[a-zA-Z0-9_-]+:[ \t]*|\Z)",
        compose_text,
        flags=re.MULTILINE | re.DOTALL,
    )
    assert match is not None, f"Missing 'services:' section in {COMPOSE_PATH.name}"
    return match.group(1)


def _service_names(services_text: str) -> set[str]:
    return set(
        re.findall(r"^  ([a-zA-Z0-9_-]+):[ \t]*$", services_text, flags=re.MULTILINE)
    )


def _service_block(services_text: str, service_name: str) -> str:
    match = re.search(
        rf"^  {re.escape(service_name)}:[ \t]*\n(.*?)(?=^  [a-zA-Z0-9_-]+:[ \t]*|\Z)",
        services_text,
        flags=re.MULTILINE | re.DOTALL,
    )
    assert match is not None, f"Missing '{service_name}' service in {COMPOSE_PATH.name}"
    return match.group(1)


def _env_keys(service_block: str) -> set[str]:
    match = re.search(
        r"^    environment:[ \t]*\n(.*?)(?=^    [a-zA-Z0-9_-]+:[ \t]*|\Z)",
        service_block,
        flags=re.MULTILINE | re.DOTALL,
    )
    assert match is not None, "Missing 'environment:' block in service"
    return set(re.findall(r"^      ([A-Z0-9_]+):", match.group(1), flags=re.MULTILINE))


def test_docker_compose_defines_mandatory_dual_language_odoo20_stack():
    compose = _strip_yaml_comments(COMPOSE_PATH.read_text(encoding="utf-8"))
    services = _services_section(compose)

    assert re.search(
        r"^name:\s*odoo-tutor-frontend-20\s*$", compose, flags=re.MULTILINE
    )
    assert _service_names(services) == {"db", "en", "es"}

    db_block = _service_block(services, "db")
    en_block = _service_block(services, "en")
    es_block = _service_block(services, "es")

    assert "container_name: odoo-tutor-frontend-20-db" in db_block
    assert "healthcheck:" in db_block
    assert "pg_isready" in db_block
    assert "odoo20_db_data:/var/lib/postgresql/data" in db_block

    # Single-build guard: en builds once; es reuses with pull_policy: never.
    assert "image: odoo-mentor:20-local" in en_block
    assert "build:" in en_block
    assert "container_name: odoo-tutor-frontend-20-en" in en_block
    assert '"127.0.0.1:8071:8069"' in en_block
    assert "--database=odoo20_local" in en_block
    assert "--db-filter=^odoo20_local$" in en_block
    assert "host.docker.internal:host-gateway" in en_block
    assert "condition: service_healthy" in en_block
    assert "odoo20_data:/var/lib/odoo" in en_block

    assert "image: odoo-mentor:20-local" in es_block
    assert "pull_policy: never" in es_block
    assert "build:" not in es_block
    assert "container_name: odoo-tutor-frontend-20-es" in es_block
    assert '"127.0.0.1:8072:8069"' in es_block
    assert "--database=odoo20_es" in es_block
    assert "--db-filter=^odoo20_es$" in es_block
    assert "host.docker.internal:host-gateway" in es_block
    assert "condition: service_healthy" in es_block
    assert "odoo20_es_data:/var/lib/odoo" in es_block

    en_env = _env_keys(en_block)
    es_env = _env_keys(es_block)
    assert en_env == es_env
    expected_env = {
        "APP_ENV",
        "ODOO_TUTOR_FORCE_ONBOARDING",
        "ODOO_TUTOR_ENABLE_SKIP_STEP",
    }
    assert expected_env <= en_env

    assert "name: odoo-tutor-frontend_odoo20_db_data" in compose
    assert "name: odoo-tutor-frontend_odoo20_data" in compose
    assert "name: odoo-tutor-frontend_odoo20_es_data" in compose
