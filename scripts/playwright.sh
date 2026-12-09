#!/usr/bin/env bash
# Lance Playwright dans l'image officielle (navigateurs et dépendances système inclus), réseau de l'hôte.
# Usage : scripts/playwright.sh test [options]   (depuis n'importe où)
set -euo pipefail
RACINE="$(cd "$(dirname "$0")/.." && pwd)"
exec docker run --rm --network host --ipc host --user "$(id -u):$(id -g)" -e HOME=/tmp -e CI="${CI:-}" -e PW_BASE_URL="${PW_BASE_URL:-}" -e CAPTURES="${CAPTURES:-}" -e ADMIN_USERNAME="${ADMIN_USERNAME:-}" -e ADMIN_PASSWORD="${ADMIN_PASSWORD:-}" -e PV_MOT_SECRET="${PV_MOT_SECRET:-}" \
  -v "$RACINE:$RACINE" -w "$RACINE/apps/web" mcr.microsoft.com/playwright:v1.65.2-noble npx playwright "$@"
