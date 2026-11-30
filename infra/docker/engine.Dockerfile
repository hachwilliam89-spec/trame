FROM ghcr.io/astral-sh/uv:0.13.6@sha256:af22a52f5eafef3d78e551599d405c02df61919d18028f0cea8eda93bc9986d0 AS uv
FROM python:3.14.10-slim-bookworm@sha256:3fe1a0b6c2d6b2ebb572906cdabeca75aeb558c0c17db5ffefbcf8094871c32b AS builder
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_PYTHON_DOWNLOADS=never UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
COPY apps/engine/pyproject.toml apps/engine/uv.lock apps/engine/README.md ./
COPY apps/engine/src ./src
RUN uv sync --frozen --no-dev --no-editable --no-build-package ortools

FROM python:3.14.10-slim-bookworm@sha256:3fe1a0b6c2d6b2ebb572906cdabeca75aeb558c0c17db5ffefbcf8094871c32b AS engine
WORKDIR /app
ENV PATH=/app/.venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    DIAGNOSTIC_TOPOLOGY_FILE=/app/diagnostic-topology.json \
    SCHEDULE_TOPOLOGY_FILE=/app/schedule-topology.json ENGINE_HOST=0.0.0.0 ENGINE_LOG_JSON=true
# Le moteur s'exécute depuis son environnement virtuel : pip, fourni par l'image de base, ne sert
# pas à l'exécution et embarque ses propres dépendances (failles hautes relevées par Trivy, #44).
# L'analyse refuse toute faille haute déjà corrigée par Debian : les correctifs publiés avant un
# nouveau digest de la base sont appliqués ici (linux-pam, zstd et zlib, 2026-11-30).
RUN python -m pip uninstall --yes --root-user-action ignore pip \
    && rm -rf /usr/local/lib/python3.14/ensurepip \
    && apt-get update \
    && apt-get upgrade --yes --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/.venv ./.venv
COPY infra/rabbitmq/diagnostic-topology.json infra/rabbitmq/schedule-topology.json ./
USER 10001:10001
EXPOSE 8000
CMD ["python", "-m", "trame_engine"]

FROM engine AS worker
CMD ["python", "-m", "trame_engine.worker"]
