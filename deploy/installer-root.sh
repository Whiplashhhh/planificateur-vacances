#!/usr/bin/env bash
# Installation initiale, à lancer UNE fois avec sudo :   sudo bash deploy/installer-root.sh
#  1. crée /srv/planificateur-vacances (propriétaire : l'utilisateur qui lance sudo) ;
#  2. ajoute le site au Caddy partagé (sauvegarde, validation, rechargement à chaud).
# Idempotent : relancer ne casse rien.
set -euo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"
PROPRIO="${SUDO_USER:?Lance ce script avec sudo depuis ton compte}"
BASE=/srv/planificateur-vacances
CADDYFILE=/opt/gg-pocket/edge/Caddyfile
CONTENEUR_CADDY=gg-pocket-edge-caddy-1
DOMAINE=vacances.51-68-44-88.sslip.io

echo "▶ Dossiers $BASE"
install -d -o "$PROPRIO" -g "$PROPRIO" -m 750 "$BASE" "$BASE/data" "$BASE/backups"
install -d -o "$PROPRIO" -g "$PROPRIO" -m 700 "$BASE/codex-home" "$BASE/jobs"

echo "▶ Caddy partagé"
if grep -q "$DOMAINE" "$CADDYFILE"; then
  echo "  déjà configuré"
else
  SAUVEGARDE="$CADDYFILE.bak-vacances-$(date +%Y%m%d%H%M%S)"
  cp -p "$CADDYFILE" "$SAUVEGARDE"
  echo "  sauvegarde : $SAUVEGARDE"
  # Ajout en fin de fichier (même inode : le montage dans le conteneur voit la modification).
  cat "$ICI/caddy/vacances.caddy" >> "$CADDYFILE"
  if ! docker exec "$CONTENEUR_CADDY" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
    echo "  ✗ configuration invalide : restauration de la sauvegarde" >&2
    cat "$SAUVEGARDE" > "$CADDYFILE"
    exit 1
  fi
  echo "  configuration valide"
fi
docker exec "$CONTENEUR_CADDY" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
echo "  rechargé sans coupure"
echo "✓ Terminé. Suite (sans sudo) : bash deploy/deploy.sh"
