# Déploiement

Production : **https://vacances.51-68-44-88.sslip.io** (VPS OVH, Caddy partagé, docker compose).

## Arborescence sur le VPS

```
/srv/planificateur-vacances/
├── .env            (600) configuration et secrets — hors du dépôt
├── src/            clone du dépôt GitHub (déployé par deploy.sh)
├── data/           base SQLite (planificateur.db + WAL)
├── jobs/           (700) dossiers de travail éphémères de Codex
├── codex-home/     (700) auth.json de Codex — monté uniquement dans le runner
└── backups/        sauvegardes nocturnes (14 jours) + sauvegarde.log
```

## Première installation

```bash
# 1. Une seule fois, avec sudo : dossiers /srv et bloc dans le Caddy partagé
#    (sauvegarde du Caddyfile, caddy validate, rechargement à chaud sans coupure)
sudo bash deploy/installer-root.sh

# 2. Configuration
cp .env.example /srv/planificateur-vacances/.env && chmod 600 /srv/planificateur-vacances/.env
#    → APP_URL, SESSION_SECRET et RUNNER_TOKEN (openssl rand -base64 48), PV_UID/PV_GID (id -u / id -g),
#      ADMIN_USERNAME + ADMIN_PASSWORD pour le premier démarrage

# 3. Connexion de Codex (voir plus bas), puis :
bash deploy/deploy.sh

# 4. Une fois l'admin créé : retirer ADMIN_PASSWORD du .env, puis
docker compose -p planificateur-vacances -f /srv/planificateur-vacances/src/compose.yml \
  --env-file /srv/planificateur-vacances/.env up -d app
```

## Mise à jour

```bash
bash /srv/planificateur-vacances/src/deploy/deploy.sh
```

Le script est idempotent : `git pull --ff-only`, construction des images (étiquetées avec le commit), `up -d`, puis vérification de `/api/health`. Les **migrations** de base s'appliquent automatiquement au démarrage de l'API (Kysely `Migrator`) ; les tâches IA interrompues par le redémarrage passent en « erreur, réessayer ». Il (ré)installe aussi la sauvegarde nocturne dans la crontab.

## Commandes utiles

```bash
cd /srv/planificateur-vacances/src
alias pv='docker compose -p planificateur-vacances -f compose.yml --env-file ../.env'

pv ps                          # état et santé des conteneurs
pv logs -f app                 # journaux de l'API (JSON)
pv logs -f runner              # exécutions Codex (sans contenu)
pv logs proxy | grep -i denied # tentatives de sortie refusées par le proxy
pv restart app

# Admin et invitations (le code s'affiche UNIQUEMENT dans le terminal)
pv exec app node cli.js creer-invitation "membre 1" "prof"
echo 'Nouveau-Mot-De-Passe-2026' | pv exec -T app node cli.js creer-admin willem   # (ré)initialise un admin
```

## Sauvegarde et restauration

- **Automatique** chaque nuit à 3 h 15 (crontab de `willem`) : `deploy/sauvegarde.sh` fait une copie cohérente avec l'API de sauvegarde de SQLite (sans arrêter l'appli), la compresse dans `backups/planificateur-AAAA-MM-JJ_HHMM.db.gz` (600) et supprime celles de plus de 14 jours.
- **À la main** : `bash /srv/planificateur-vacances/src/deploy/sauvegarde.sh`.
- **Restauration** :

```bash
pv stop app
cd /srv/planificateur-vacances/data
mv planificateur.db planificateur.db.avant-restauration
rm -f planificateur.db-wal planificateur.db-shm
gunzip -c ../backups/planificateur-2026-12-24_0315.db.gz > planificateur.db
pv start app && curl -s http://127.0.0.1:8192/api/health
```

## Codex : connexion et reconnexion

Avec un abonnement ChatGPT, Codex s'authentifie par `auth.json` (dans `CODEX_HOME`), qu'il rafraîchit lui-même.

```bash
# Connexion par code d'appareil, directement dans le dossier monté dans le runner
docker run --rm -it -u "$(id -u):$(id -g)" -e HOME=/tmp -e CODEX_HOME=/codex-home \
  -v /srv/planificateur-vacances/codex-home:/codex-home planificateur-vacances-runner:latest \
  codex login --device-auth
# → ouvrir le lien affiché, saisir le code, valider dans le navigateur.

# Vérifier
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -e CODEX_HOME=/codex-home \
  -v /srv/planificateur-vacances/codex-home:/codex-home planificateur-vacances-runner:latest codex login status
```

Si la connexion par code échoue : se connecter sur son PC (`codex login`), puis copier `~/.codex/auth.json` vers le VPS : `scp ~/.codex/auth.json vps:/srv/planificateur-vacances/codex-home/auth.json` et `chmod 600`.

Symptômes d'une session expirée : appels en échec avec le code `NON_AUTHENTIFIE` dans l'admin (Journal IA). Il suffit de se reconnecter ; aucun redémarrage n'est nécessaire.

## Caddy

Le bloc ajouté au Caddyfile partagé (`/opt/gg-pocket/edge/Caddyfile`) est dans [`deploy/caddy/vacances.caddy`](../deploy/caddy/vacances.caddy). `flush_interval -1` désactive la mise en tampon pour la progression en direct (SSE). Pour le retirer : restaurer la sauvegarde `Caddyfile.bak-vacances-*`, puis `docker exec gg-pocket-edge-caddy-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile`.

## Développement local

```bash
pnpm install
pnpm dev          # runner factice (3100), API (3000), front (5173) — tout sur 127.0.0.1, sans appel à Codex
pnpm test         # tests unitaires et d'API
pnpm e2e          # tests Playwright (dans l'image officielle Playwright)
pnpm captures     # captures 1440×900 et 390×844, clair et sombre → apps/web/screenshots/
```
