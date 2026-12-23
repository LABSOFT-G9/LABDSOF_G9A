# Built from the repository root, because the event contracts
# (contracts/proto) sit outside the service:
#   docker build -f services/ai-triage/Dockerfile .
# Dockerfile.dockerignore next to this file limits the context to what it uses.

# Contracts stage: the payloads' Python types (generate_contracts.py). Its
# grpcio-tools stays out of the runtime image.
# python:3.14-slim, digest read 2026-11-15
FROM python:3.14-slim@sha256:9aaa474097d094040649f2162a627c0049b408f52138d980916788d80f04802f AS contracts
WORKDIR /src
COPY services/ai-triage/requirements-gen.txt services/ai-triage/
RUN pip install --no-cache-dir -r services/ai-triage/requirements-gen.txt
COPY contracts/proto contracts/proto
COPY services/ai-triage/generate_contracts.py services/ai-triage/
RUN python services/ai-triage/generate_contracts.py

# python:3.14-slim, digest read 2026-11-15
FROM python:3.14-slim@sha256:9aaa474097d094040649f2162a627c0049b408f52138d980916788d80f04802f
WORKDIR /app
COPY services/ai-triage/requirements.txt .
# Apply Debian security updates, install the app's dependencies, then remove
# pip: the app does not need it at runtime and its vendored libraries are
# scanned too.
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* \
 && pip install --no-cache-dir -r requirements.txt \
 && pip uninstall -y pip
COPY services/ai-triage/app.py .
COPY services/ai-triage/triage ./triage
COPY --from=contracts /src/services/ai-triage/bmc ./bmc
RUN useradd --system --no-create-home --uid 10001 app
USER 10001
EXPOSE 8080
CMD ["gunicorn", "--bind", "0.0.0.0:8080", "app:app"]
