#!/usr/bin/env bash
# Copie cohérente de la base SQLite (API de sauvegarde SQLite, sans arrêter l'appli), rotation 14 jours.
set -euo pipefail
BASE=/srv/planificateur-vacances
DEST="$BASE/backups"
HORODATAGE="$(date +%Y-%m-%d_%H%M)"
COMPOSE=(docker compose -f "$BASE/src/compose.yml" --env-file "$BASE/.env" -p planificateur-vacances)
PV_ENV_FILE="$BASE/.env" "${COMPOSE[@]}" exec -T app node cli.js sauvegarder /data/.sauvegarde-en-cours.db
mv "$BASE/data/.sauvegarde-en-cours.db" "$DEST/planificateur-$HORODATAGE.db"
gzip -9 "$DEST/planificateur-$HORODATAGE.db"
chmod 600 "$DEST/planificateur-$HORODATAGE.db.gz"
find "$DEST" -name 'planificateur-*.db.gz' -mtime +13 -delete
echo "$(date -Is) sauvegarde OK : planificateur-$HORODATAGE.db.gz ($(du -h "$DEST/planificateur-$HORODATAGE.db.gz" | cut -f1))"
