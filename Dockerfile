# The CRO dashboard with its capture scripts, headless browser and Claude Code, in one container.
# Build from the repository root: the app reads ../skills and ../agents.
FROM node:22-bookworm-slim

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright NEXT_TELEMETRY_DISABLED=1 PYTHONDONTWRITEBYTECODE=1
ARG CLAUDE_CODE_VERSION=2.1.332

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates tini libatomic1 \
 && rm -rf /var/lib/apt/lists/*
RUN npm install -g @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} && npm cache clean --force

WORKDIR /app
COPY requirements.txt ./
RUN python3 -m venv skills/cro/.venv \
 && skills/cro/.venv/bin/pip install --no-cache-dir -r requirements.txt \
 && skills/cro/.venv/bin/python -m playwright install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/*

COPY dashboard/package.json dashboard/package-lock.json dashboard/
RUN cd dashboard && npm ci --no-audit --no-fund && npm cache clean --force

COPY docker docker
COPY agents agents
COPY skills skills
COPY dashboard dashboard
RUN cd dashboard && npm run build && mkdir -p data/audits && chown -R node:node data .next

# Sample reports on a server come from the made-up one, never from a saved audit.
ENV NODE_ENV=production CRO_SAMPLE=bundled
EXPOSE 3000
WORKDIR /app/dashboard
ENTRYPOINT ["/usr/bin/tini", "--", "/app/docker/start.sh"]
