# Modèle de données

Base **SQLite** (mode WAL) via `better-sqlite3` et le query builder **Kysely**. Les migrations sont versionnées dans [`apps/api/src/db/migrations.ts`](../apps/api/src/db/migrations.ts) et appliquées automatiquement au démarrage. Les types TypeScript des tables sont dans [`apps/api/src/db/types.ts`](../apps/api/src/db/types.ts).

## Diagramme entité-relation

```mermaid
erDiagram
    users ||--o{ sessions : "ouvre"
    users ||--o{ plans : "possède"
    users ||--o{ feedback_lessons : "écrit"
    users ||--o{ ai_calls : "déclenche"
    users ||--o{ invite_codes : "crée / utilise"
    users ||--o{ skill_versions : "rédige des corrections"
    plans ||--o{ plan_messages : "historique"
    plans ||--o{ plan_rules_versions : "règles versionnées"
    plans ||--o{ plan_versions : "plannings versionnés"
    plans ||--o{ feedback_lessons : "a inspiré"
    plans ||--o{ ai_calls : "concerne"

    users {
        int id PK
        text pseudo
        text identifiant UK "en minuscules"
        text password_hash "argon2id"
        text role "admin | user"
        int actif
        text cree_le
        text derniere_connexion
    }
    invite_codes {
        int id PK
        text code_hash UK "SHA-256 du code"
        text indice "4 derniers caractères"
        text note "ex. « prof »"
        int cree_par FK
        int utilise_par FK
        text utilise_le
        text revoque_le
    }
    sessions {
        text id_hash PK "SHA-256 du jeton"
        int user_id FK
        text csrf "jeton CSRF lié"
        text expire_le
    }
    plans {
        text id PK "UUID aléatoire"
        int user_id FK
        text titre
        text annee_scolaire
        text zone "A | B | C"
        text periode_code "noel, hiver… ou perso"
        text date_debut
        text date_fin
        text jours_feries "JSON"
        text etat "machine à états"
        text saisie "JSON : texte, objectifs, contraintes"
        int tour_questions
        text tache "tâche IA en cours"
        text erreur
        int version_courante
        int regles_courantes
    }
    plan_messages {
        int id PK
        text plan_id FK
        int tour
        text role "ia | utilisateur | systeme"
        text type "question, reponse, intro, hypotheses, retour, lecon, regle_ajoutee, depart"
        text contenu "JSON"
    }
    plan_rules_versions {
        int id PK
        text plan_id FK
        int numero
        text contraintes "contraintes.json"
        text origine "formalisation | edition | assouplissement | retour"
        text resume
    }
    plan_versions {
        int id PK
        text plan_id FK
        int numero
        int regles_numero
        text planning "planning.json"
        text rapport "rapport du backend"
        text statut "en_cours | valide | impossible | erreur"
        text session_codex
        int relances
        text impossible "explication + assouplissements"
        text decision "accepte | refuse"
    }
    feedback_lessons {
        int id PK
        int user_id FK
        text plan_id FK
        int plan_version
        text titre
        text texte_origine
        text markdown
        int actif
    }
    skill_versions {
        int id PK
        text fichier "corrections/*.md"
        text contenu
        int auteur_id FK "null = dépôt Git"
        text resume
        int active
    }
    ai_calls {
        int id PK
        int user_id FK
        text plan_id FK
        text type "questions, formalisation, generation, relance, lecon, edition_skill"
        text statut "en_cours, succes, echec, quota, timeout, limite_abonnement"
        text modele
        text jour "AAAA-MM-JJ, heure de Paris"
        int duree_ms
        int tokens_entree
        int tokens_cache
        int tokens_sortie
        int tokens_raisonnement
        int relance_num
        text code_erreur
    }
    settings {
        text cle PK
        text valeur
    }
    cache {
        text cle PK
        text valeur
        text expire_le
    }
```

## Rôle de chaque table

| Table | Rôle |
|---|---|
| `users` | Comptes. Identifiant unique en minuscules, mot de passe haché en argon2id, rôle `admin`/`user`, désactivation possible. |
| `invite_codes` | Codes d'invitation à usage unique. Seul le **hachage** est stocké (le code n'est affiché qu'une fois). L'`indice` (4 derniers caractères) permet à l'admin de reconnaître un code. Consommation atomique dans une transaction. |
| `sessions` | Sessions opaques : le cookie contient un jeton aléatoire, la base n'en garde que le hachage, avec le jeton CSRF associé et l'expiration (30 jours). |
| `plans` | Un planning de vacances : période (officielle ou personnalisée), état de la machine à états, saisie initiale, pointeurs vers les règles et la version de planning courantes, tâche IA en cours. L'id est un UUID (impossible à deviner), et **chaque requête filtre sur `user_id`**. |
| `plan_messages` | Historique complet du dialogue : questions de l'IA (avec raisons et suggestions), réponses (y compris « passée »), hypothèses, retours, leçons, règles ajoutées en texte libre. |
| `plan_rules_versions` | Chaque version de `contraintes.json` (formalisation, modification à la main, assouplissement). On sait toujours quelles règles ont servi à quelle version de planning. |
| `plan_versions` | Chaque génération : `planning.json`, rapport de vérification **du backend**, statut, id de session Codex (pour `resume`), nombre de relances, cas `impossible`, décision de l'utilisateur. |
| `feedback_lessons` | Leçons tirées des refus : texte d'origine conservé mot pour mot, Markdown généré, activable/désactivable. **Propres à chaque utilisateur.** |
| `skill_versions` | Versions des **fichiers de correction** du skill (`corrections/*.md`) : auteur, résumé, date ; au plus une version active par fichier (aucune si la correction a été retirée). Le skill principal n'est **pas** en base. |
| `ai_calls` | Journal de chaque exécution de Codex : type, statut, durée, tokens (lus dans `turn.completed`), numéro de relance, code d'erreur. Sert aussi au calcul des quotas (colonne `jour` en heure de Paris). |
| `settings` | Réglages modifiables depuis l'admin (quotas, concurrence) ; les valeurs par défaut viennent du `.env`. |
| `cache` | Cache des API publiques (calendrier scolaire, jours fériés), 7 jours. |

## Pourquoi les données vivent là où elles vivent

| Donnée | Où | Pourquoi |
|---|---|---|
| Code, schémas, vérificateur, **skill principal** (`SKILL.md`, références, scripts) | Dépôt Git (et image du runner) | Revus, testés, versionnés. Le skill principal définit le rôle de Codex : le rendre modifiable depuis l'appli permettrait de le détourner, et modifier les scripts serait de l'exécution de code arbitraire (ADR-012). |
| Corrections du skill | Base (`skill_versions`) | Ajustements partagés, modifiables depuis l'interface, historisés avec l'auteur, restaurables ; jamais poussés sur le dépôt public (l'admin peut exporter skill + corrections à la main). |
| Plannings, réponses, leçons | Base | Données **personnelles** : elles restent sur le VPS, hors du dépôt public. |
| Identifiants Codex (`auth.json`) | Fichier dans `/srv/planificateur-vacances/codex-home` (700), monté **uniquement** dans le runner | Codex le rafraîchit lui-même ; ni l'API, ni la base, ni une image Docker n'y ont accès. |
| Secrets (`SESSION_SECRET`, `RUNNER_TOKEN`, mot de passe admin initial) | `/srv/planificateur-vacances/.env` (600) | Hors du clone du dépôt. |
| Dossiers de travail de Codex | `/srv/planificateur-vacances/jobs/<espace>` | Éphémères : supprimés à la fin de chaque tâche (et purgés après 2 h au pire). |
| Sauvegardes | `/srv/planificateur-vacances/backups` | Copie cohérente nocturne de la base (API de sauvegarde SQLite), rotation 14 jours. |

SQLite suffit largement pour 4 utilisateurs : un seul fichier, sauvegarde triviale, pas de serveur à faire tourner (RAM économisée sur un VPS partagé).
