#!/usr/bin/env bash
# Déploiement / mise à jour idempotent :   bash deploy/deploy.sh
# pull → build → up (les migrations s'appliquent au démarrage de l'API) → healthcheck → tâche de sauvegarde.
set -euo pipefail
BASE=/srv/planificateur-vacances
SRC="$BASE/src"
ENV_FILE="$BASE/.env"
DEPOT=https://github.com/Whiplashhhh/planificateur-vacances.git

[ -f "$ENV_FILE" ] || { echo "✗ $ENV_FILE introuvable (voir .env.example)"; exit 1; }
[ "$(stat -c %a "$ENV_FILE")" = "600" ] || chmod 600 "$ENV_FILE"

if [ ! -d "$SRC/.git" ]; then
  echo "▶ Clonage du dépôt"
  git clone -q "$DEPOT" "$SRC"
else
  echo "▶ Mise à jour du dépôt"
  git -C "$SRC" pull -q --ff-only
fi
export PV_TAG="$(git -C "$SRC" rev-parse --short HEAD)"
export PV_ENV_FILE="$ENV_FILE"
COMPOSE=(docker compose -f "$SRC/compose.yml" --env-file "$ENV_FILE" -p planificateur-vacances)

echo "▶ Construction des images ($PV_TAG)"
"${COMPOSE[@]}" build -q
echo "▶ Démarrage"
"${COMPOSE[@]}" up -d --remove-orphans

PORT="$(grep -E '^PV_PORT=' "$ENV_FILE" | cut -d= -f2 | tr -d ' ' || true)"
echo "▶ Vérification de santé"
for i in $(seq 1 60); do
  if curl -sf "http://127.0.0.1:${PORT:-8192}/api/health" >/dev/null; then
    echo "✓ En ligne ($PV_TAG) : $(curl -s "http://127.0.0.1:${PORT:-8192}/api/health")"
    break
  fi
  [ "$i" = 60 ] && { echo "✗ L'appli ne répond pas"; "${COMPOSE[@]}" logs --tail 50 app; exit 1; }
  sleep 2
done

# « latest » suit la version en ligne (utilisé par les commandes ponctuelles, ex. reconnexion de Codex).
for img in app runner proxy; do docker tag "planificateur-vacances-$img:$PV_TAG" "planificateur-vacances-$img:latest"; done

# Sauvegarde nocturne (crontab de l'utilisateur, 3 h 15).
LIGNE="15 3 * * * bash $SRC/deploy/sauvegarde.sh >> $BASE/backups/sauvegarde.log 2>&1"
# (« || true » : grep -v renvoie 1 s'il ne reste aucune autre ligne ; sans lui, set -e viderait la crontab.)
{ crontab -l 2>/dev/null | grep -v 'deploy/sauvegarde.sh' || true; echo "$LIGNE"; } | crontab -
crontab -l | grep -q 'deploy/sauvegarde.sh' || { echo "✗ Impossible d'installer la sauvegarde nocturne"; exit 1; }
echo "✓ Sauvegarde nocturne planifiée"
docker image prune -f --filter "label=com.docker.compose.project=planificateur-vacances" >/dev/null 2>&1 || true
