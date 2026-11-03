# Two images from one codebase:
#   app   — api, worker, scheduler, migrate (small: no audio/ML libraries)
#   agent — the LiveKit voice agent (adds LiveKit Agents, Sarvam, Silero, turn detector)

FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy TZ=Asia/Kolkata
COPY --from=ghcr.io/astral-sh/uv:0.5 /uv /usr/local/bin/uv
WORKDIR /srv
COPY pyproject.toml ./

FROM base AS app
RUN uv pip install --system -r pyproject.toml --extra livekit
COPY mandikhata ./mandikhata
COPY migrations ./migrations
COPY seed ./seed
RUN useradd --create-home app && chown -R app /srv
USER app

FROM base AS agent
RUN uv pip install --system -r pyproject.toml --extra agent
COPY mandikhata ./mandikhata
COPY seed ./seed
RUN useradd --create-home app && chown -R app /srv
USER app
# Download the turn-detector / VAD model files at build time, not on first call.
RUN python -m mandikhata.agent download-files || true
