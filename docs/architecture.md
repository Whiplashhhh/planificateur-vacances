# Architecture

## Vue d'ensemble

```mermaid
flowchart LR
    U([Navigateur<br/>PWA React]) -- HTTPS --> C[Caddy partagé<br/>80/443, Let's Encrypt]
    C -- 127.0.0.1:8192 --> APP

    subgraph VPS["VPS — docker compose « planificateur-vacances »"]
        subgraph sortie["réseau « sortie »"]
            APP[app<br/>API Fastify + front<br/>SQLite]
            PX[proxy<br/>tinyproxy<br/>liste blanche OpenAI]
        end
        subgraph interne["réseau « interne » (internal: true, sans Internet)"]
            RUN[runner<br/>Codex CLI + verify.mjs<br/>skill principal en lecture seule]
        end
        APP -- "HTTP NDJSON<br/>jeton Bearer" --> RUN
        RUN -- HTTPS_PROXY --> PX
        APP --- D[(data/<br/>planificateur.db)]
        RUN --- J[(jobs/<br/>1 dossier par tâche)]
        RUN --- H[(codex-home/<br/>auth.json)]
    end

    PX -- "*.openai.com<br/>*.chatgpt.com" --> O([OpenAI / ChatGPT])
    APP -- calendrier & jours fériés --> G([API publiques<br/>data.education.gouv.fr<br/>calendrier.api.gouv.fr])
```

| Conteneur | Contient | Voit | Ne voit pas |
|---|---|---|---|
| `app` | API Fastify, front compilé, SQLite, vérificateur (revérification) | `data/` | Codex, `auth.json`, `jobs/` |
| `runner` | Codex CLI 0.174, Node, `verify.mjs`, skill principal (image) | `jobs/`, `codex-home/` | base, `.env` de l'appli, code de l'API, Internet (sauf via le proxy) |
| `proxy` | tinyproxy | Internet, uniquement les domaines OpenAI/ChatGPT | tout le reste |

Tous les conteneurs : utilisateur non root, `read_only`, `cap_drop: ALL`, `no-new-privileges`, limites mémoire/CPU/processus, journaux limités en taille. Un seul port publié : `127.0.0.1:8192` (app), derrière le Caddy partagé.

## Monorepo

```
apps/
  api/        API Fastify (TypeScript), Kysely + better-sqlite3, orchestrateur IA, export .ics
  web/        Front React + Vite, FullCalendar, PWA ; tests E2E Playwright
  runner/     API interne qui exécute Codex CLI dans un dossier de travail isolé
packages/
  schemas/    JSON Schemas (planning, contraintes, rapport, sorties Codex) + types + validateurs Ajv
  verificateur/  Vérificateur pur + CLI verify (empaqueté en un seul verify.mjs)
  factice/    Faux Codex (CODEX_FAKE=1) : réponses réalistes, planificateur glouton
skill/planificateur-vacances/  Skill Codex (SKILL.md, references/, scripts/verify)
deploy/       Scripts d'installation, de déploiement et de sauvegarde, bloc Caddy, proxy
docs/         Cette documentation
```

Le vérificateur et les schémas sont **écrits une fois** et partagés : le front affiche les règles avec `decrireRegle` (le même code que le backend), l'API revérifie avec `verifier`, et le runner fournit `verify.mjs` au skill.

## Flux d'une génération

```mermaid
sequenceDiagram
    autonumber
    participant F as Front
    participant A as API (app)
    participant Q as File d'attente + quotas
    participant R as Runner
    participant C as Codex CLI
    F->>A: POST /api/plans/:id/generer
    A->>A: transition recap_regles → generation (machine à états)
    A-->>F: 200 (la tâche continue en arrière-plan)
    F->>A: GET /api/plans/:id/flux (SSE)
    A->>Q: acquérir un créneau (2 au total, 1 par compte)
    Q->>Q: vérifier les quotas (20/compte, 50/jour)
    A->>R: POST /executions {demande.json, contraintes.json, corrections, leçons}
    R->>R: dossier neuf : skill (image) + entrées, git init
    R->>C: codex exec --json --output-schema … (environnement minimal)
    loop flux JSONL
        C-->>R: événements (commandes, fichiers, turn.completed)
        R-->>A: NDJSON {t: evenement}
        A-->>F: SSE « Vérification : 2 chevauchements… »
    end
    R-->>A: {t: fin, sortie, planning.json, sessionId, tokens}
    A->>A: JSON Schema + verifier() ; relance (resume) si besoin, ≤ 3
    A->>A: ai_calls (durée, tokens, statut), plan_versions
    A-->>F: SSE état « propose »
    A->>R: DELETE /espaces/:id
```

## Choix structurants

Voir [decisions.md](decisions.md) : TypeScript de bout en bout (ADR-001), Fastify/Kysely/SQLite (ADR-002), FullCalendar MIT (ADR-003), isolation de Codex (ADR-004 et ADR-013), fichiers plutôt que grosses sorties structurées (ADR-005), skill principal verrouillé et corrections à côté (ADR-012).

## Ressources

Mesurées en production le 7/12/2026 : mémoire app ≈ 95 Mio, runner ≈ 40 Mio au repos et ≈ 290 Mio après une exécution de Codex (limite 1 Gio), proxy ≈ 2 Mio. Images : app ≈ 390 Mo, runner ≈ 1 Go (l'essentiel vient du paquet npm de Codex CLI et de ses binaires ; piste d'amélioration : n'installer que le binaire Linux).
