# État des lieux du VPS (avant installation)

Relevé fait le 7 décembre 2026, **avant toute modification**. Aucun secret n'est reproduit ici (les fichiers `.env` des autres projets n'ont pas été lus).

## Machine

| Élément | Constat |
|---|---|
| Système | Ubuntu 26.04.1 LTS, 4 vCPU, 7,6 Gio de RAM (≈ 5,8 Gio disponibles), 2 Gio de swap |
| Disque | 72 Go, 17 Go utilisés, 55 Go libres |
| Docker | Engine 29.9.3, Compose v5.7.0 ; l'utilisateur `willem` est dans le groupe `docker` |
| sudo | Disponible mais avec mot de passe (pas de sudo non interactif) |
| Outils absents à l'origine | Node.js, `gh`, `gitleaks`, Codex CLI → installés **dans `~/.local`** (sans sudo, sans toucher au système) |
| Accès GitHub | Clé SSH de `willem` reconnue par GitHub (compte `Whiplashhhh`) ; `gh` connecté par code d'appareil |

## Conteneurs en place (à ne pas casser)

| Conteneur | Rôle | Port publié | Mémoire utilisée / limite |
|---|---|---|---|
| `gg-pocket-edge-caddy-1` | **Reverse proxy partagé** (Caddy 2.11, `network_mode: host`, seul sur 80/443, certificats Let's Encrypt) | 80, 443 (hôte) | 51 Mio / 128 Mio |
| `gg-pocket-dev-web-1` | Front d'un autre projet | 127.0.0.1:8181 | 16 Mio / 64 Mio |
| `gg-pocket-dev-api-1` | API Java d'un autre projet | — | 454 Mio / 640 Mio |
| `gg-pocket-dev-db-1` | PostgreSQL 18 | — | 45 Mio / 384 Mio |
| `pilepoil-app-1` | Appli « PilePoil » | 127.0.0.1:8190 | 41 Mio / 256 Mio |
| `affiche-patisseries-app-1` | Appli « Affiches pâtisserie » | 127.0.0.1:8191 | 33 Mio / 256 Mio |

Réseaux Docker : `bridge`, `host`, `none`, `gg-pocket-dev_{app,data,edge}`, `pilepoil_default`, `affiche-patisseries_default`.

## Ports en écoute sur l'hôte

| Port | Adresse | Qui |
|---|---|---|
| 22 | toutes | SSH |
| 80, 443 | toutes | Caddy partagé |
| 8079 | 127.0.0.1 | Healthcheck de Caddy |
| 8181, 8190, 8191 | 127.0.0.1 | Applis derrière Caddy |
| 53 | 127.0.0.53/54 | systemd-resolved |
| (divers) | interface `tailscale0` | Tailscale |

**Port retenu pour notre appli : `127.0.0.1:8192`** (libre, dans la suite logique, jamais exposé publiquement).

## Reverse proxy

- Fichier : `/opt/gg-pocket/edge/Caddyfile` (propriétaire `deploy`, monté en lecture seule dans le conteneur), projet compose `/opt/gg-pocket/edge/compose.yml`.
- L'API d'administration de Caddy écoute sur un socket Unix (`/config/caddy-admin.sock`) : le rechargement se fait par `docker exec … caddy reload`, sans coupure.
- Des sauvegardes `Caddyfile.bak-*` existent déjà : l'habitude est de sauvegarder avant modification.
- Domaines servis : deux domaines du projet GG Pocket (via variables d'environnement), `pilepoil.51-68-44-88.sslip.io` et `affiches.51-68-44-88.sslip.io`.

**Conséquence** : le domaine de l'appli est déductible de la convention existante → `vacances.51-68-44-88.sslip.io` (voir ADR-009). On ajoute un bloc au Caddyfile partagé, on ne déploie **pas** de second reverse proxy.

## Tâches planifiées

Pas de crontab pour `willem` ; uniquement les timers systemd standards d'Ubuntu.

## Ce que l'installation ajoute

- `~/.local/` : Node 24 LTS, pnpm, `gh`, `gitleaks`, Codex CLI (pour les tests et la connexion).
- `/srv/planificateur-vacances/` : `.env` (600), `data/`, `jobs/`, `codex-home/` (700), `backups/`.
- Deux conteneurs `planificateur-vacances-app-1` et `planificateur-vacances-runner-1`, avec des limites mémoire (384 Mio et 1 Gio).
- Un bloc dans le Caddyfile partagé et un timer systemd de sauvegarde.
