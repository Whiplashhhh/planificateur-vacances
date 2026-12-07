#!/usr/bin/env bash
# Lance l'appli complète en local, en mode factice (aucun appel à Codex) :
#   runner factice :3100, API :3000, front Vite :5173.
set -euo pipefail
cd "$(dirname "$0")/.."
export RUNNER_TOKEN=dev-runner-token CODEX_FAKE=1
# Mode factice : quotas larges pour les tests (aucun appel réel à Codex).
export QUOTA_USER_DAILY="${QUOTA_USER_DAILY:-500}" QUOTA_GLOBAL_DAILY="${QUOTA_GLOBAL_DAILY:-5000}"
export DATA_DIR="${DATA_DIR:-$PWD/data}" ADMIN_USERNAME="${ADMIN_USERNAME:-admin}" ADMIN_PASSWORD="${ADMIN_PASSWORD:-Admin-Local-2026}"
pnpm --filter @pv/verificateur build >/dev/null
trap 'kill 0' EXIT
(cd apps/runner && HOST=127.0.0.1 PORT=3100 JOBS_DIR=../../jobs npx tsx src/index.ts) &
(cd apps/api && HOST=127.0.0.1 PORT=3000 npx tsx src/index.ts) &
(cd apps/web && npx vite --host 127.0.0.1) &
wait
