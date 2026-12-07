# syntax=docker/dockerfile:1.7
# Image multi-cibles : `--target app` (API + front) et `--target runner` (Codex CLI isolé).

ARG NODE_IMAGE=node:24-bookworm-slim

# ---------------------------------------------------------------- dépendances (toutes, pour le build)
FROM ${NODE_IMAGE} AS deps
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/runner/package.json apps/runner/
COPY packages/schemas/package.json packages/schemas/
COPY packages/verificateur/package.json packages/verificateur/
COPY packages/factice/package.json packages/factice/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile

# ---------------------------------------------------------------- build
FROM deps AS build
COPY . .
RUN pnpm --filter @pv/verificateur build \
 && pnpm --filter @pv/api build \
 && pnpm --filter @pv/runner build \
 && pnpm --filter @pv/web build

# ---------------------------------------------------------------- modules natifs de production de l'API
FROM ${NODE_IMAGE} AS natifs
WORKDIR /natifs
COPY --from=build /src/apps/api/package.json /tmp/api.json
RUN node -e "const p=require('/tmp/api.json');const d=p.dependencies;require('fs').writeFileSync('package.json',JSON.stringify({name:'natifs',private:true,dependencies:{'better-sqlite3':d['better-sqlite3'],'@node-rs/argon2':d['@node-rs/argon2']}}))" \
 && npm install --omit=dev --no-audit --no-fund && npm cache clean --force

# ---------------------------------------------------------------- cible app (API + front, sans Codex)
FROM ${NODE_IMAGE} AS app
ENV NODE_ENV=production TZ=Europe/Paris PORT=3000 DATA_DIR=/data WEB_DIST=/app/web SKILL_DIR=/app/skill
WORKDIR /app
COPY --from=natifs /natifs/node_modules ./node_modules
COPY --from=build /src/apps/api/dist ./
COPY --from=build /src/apps/web/dist ./web
COPY skill/planificateur-vacances ./skill
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "index.js"]

# ---------------------------------------------------------------- cible runner (Codex CLI + vérificateur)
FROM ${NODE_IMAGE} AS runner
ARG CODEX_VERSION=0.174.0
ENV NODE_ENV=production TZ=Europe/Paris PORT=3100 JOBS_DIR=/jobs CODEX_HOME=/codex-home HOME=/tmp \
    SCHEMAS_DIR=/opt/pv/schemas PV_VERIFY=/opt/pv/verify.mjs SKILL_SOURCE=/opt/pv/skill
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/* \
 && npm install -g --no-audit --no-fund @openai/codex@${CODEX_VERSION} && npm cache clean --force
WORKDIR /opt/pv
COPY --from=build /src/apps/runner/dist/index.js ./runner.js
COPY --from=build /src/packages/verificateur/dist/verify.mjs ./verify.mjs
COPY packages/schemas/schemas ./schemas
COPY skill/planificateur-vacances ./skill
RUN chmod -R a-w /opt/pv/skill && chmod 755 /opt/pv/verify.mjs /opt/pv/skill/scripts/verify && mkdir -p /jobs /codex-home && chown node:node /jobs /codex-home
USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3100/sante').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "/opt/pv/runner.js"]

# ---------------------------------------------------------------- cible proxy (sortie filtrée du runner)
FROM alpine:3.22 AS proxy
RUN apk add --no-cache tinyproxy
COPY deploy/proxy/tinyproxy.conf /etc/tinyproxy/tinyproxy.conf
COPY deploy/proxy/autorises.txt /etc/tinyproxy/autorises.txt
USER nobody
EXPOSE 8888
CMD ["tinyproxy", "-d", "-c", "/etc/tinyproxy/tinyproxy.conf"]
