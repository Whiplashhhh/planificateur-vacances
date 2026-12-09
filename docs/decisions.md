# Décisions d'architecture (ADR)

Format court : contexte, décision, alternatives écartées. Les décisions sont prises sans attendre de validation quand elles sont réversibles ; elles sont listées ici pour être discutables.

---

## ADR-001 — TypeScript de bout en bout, monorepo pnpm

- **Contexte** : le vérificateur et les JSON Schemas doivent être partagés entre le front (affichage des règles), l'API (revérification) et le runner (script du skill).
- **Décision** : monorepo pnpm (`apps/web`, `apps/api`, `apps/runner`, `packages/schemas`, `packages/verificateur`, `skill/`, `docs/`), TypeScript strict partout, Node 24 LTS.
- **Alternatives** : Python (FastAPI) pour l'API → deux langages, vérificateur dupliqué ; Nx/Turborepo → outillage inutile pour 5 paquets.

## ADR-002 — API : Fastify + Kysely + better-sqlite3

- **Contexte** : 4 utilisateurs, VPS partagé, sauvegardes simples.
- **Décision** : Fastify 5 (rapide, validation intégrée, SSE simple), SQLite en mode WAL via `better-sqlite3`, **Kysely** comme query builder typé avec son `Migrator` (migrations en TypeScript, versionnées dans le dépôt, appliquées au démarrage).
- **Alternatives** : Prisma (moteur lourd en RAM), Drizzle (bien, mais génération de migrations par un outil externe), PostgreSQL (surdimensionné, sauvegarde plus lourde).

## ADR-003 — Front : React + Vite, CSS maison, FullCalendar

- **Décision** : React 19 + Vite + React Router ; CSS écrit à la main avec des variables (thème clair/sombre suivant le système), pas de framework CSS lourd.
- **Calendrier : FullCalendar 6** (paquets `core`, `daygrid`, `timegrid`, `list`, `interaction`, tous sous **licence MIT**). Raisons : vues semaine/jour/mois/liste prêtes, très mûr (10+ ans), localisation française, glisser-déposer et redimensionnement inclus (bonus §2.6), accessible au clavier. Seules les vues « premium » (resource/timeline) sont sous licence commerciale, et on ne les utilise pas.
- **Alternatives** : Schedule-X (plus jeune, certaines fonctions payantes), react-big-calendar (moins soigné visuellement), calendrier maison (trop long).

## ADR-004 — Isolation de Codex dans un conteneur `runner`

- **Contexte** : le texte libre des utilisateurs finit dans les prompts ⇒ injection possible.
- **Décision** : conteneur `runner` séparé (Codex CLI + Node + vérificateur), non root, `cap_drop: ALL`, `no-new-privileges`, système de fichiers racine en **lecture seule**, `tmpfs` pour `/tmp`, limites CPU/RAM, timeouts. Il ne voit que `jobs/` et `codex-home/`. Il expose une petite API HTTP sur un réseau Docker **interne** (`internal: true`) partagé uniquement avec `app` ; il a un second réseau pour sortir vers OpenAI. Aucun port publié.
- L'API appelle le runner par HTTP et reçoit un flux NDJSON (événements Codex puis résultat). Une file d'attente simple vit dans l'API (SQLite + mémoire) : c'est plus simple qu'un broker et suffisant pour 2 exécutions simultanées.
- **Alternatives** : Codex dans le conteneur `app` (inacceptable : accès à la base et au `.env`) ; file Redis (un service de plus pour rien).

## ADR-005 — Fichiers plutôt que gros JSON dans la réponse finale

- **Contexte** : `--output-schema` impose un schéma « strict » (toutes les propriétés requises, pas de propriétés libres) mal adapté à des paramètres de règles polymorphes.
- **Décision** : pour la formalisation et la génération, Codex **écrit des fichiers** (`contraintes.json`, `planning.json`) qu'il valide lui-même avec `scripts/verify`, et renvoie un **petit message final structuré** (statut, résumé, assouplissements). Le runner renvoie le contenu des fichiers ; l'API les valide par JSON Schema puis les revérifie. Pour les appels légers (questions, leçon, édition du skill), la sortie structurée suffit.
- **Alternatives** : tout dans le message final (schémas strict-compatibles très verbeux, paramètres encodés en chaînes JSON).

## ADR-006 — Modèles Codex par défaut

- Modèles listés avec l'abonnement (`codex debug models`, 7/12/2026) : `gpt-6.2-sol` (rapide, « go-to »), `gpt-6.2-astra` (le plus capable), `gpt-6-luna` (rapide et économique), etc.
- **Décision** : `CODEX_MODEL_LEGER=gpt-6.2-sol` avec effort `low` (questions, leçons, édition du skill) ; `CODEX_MODEL_PLANNING=gpt-6.2-sol` avec effort `medium` (formalisation, génération). Astra est possible via `.env` mais consomme davantage le quota de l'abonnement, ce qui compte avec 50 exécutions par jour.
- Codex est lancé avec `-c approval_policy="never"` (sinon `codex exec` rejette toute demande d'approbation) et `--ignore-user-config`.

## ADR-007 — Calendrier scolaire : règle de conversion des dates

- Le jeu de données `fr-en-calendrier-scolaire` donne `start_date` = minuit (heure de Paris) du **premier jour de vacances** (le samedi) et `end_date` = minuit du **jour de reprise**. Exemple Noël 2026 zone B : `2026-12-18T23:00:00+00:00` → samedi 19/12 ; `2027-01-03T23:00:00+00:00` → lundi 04/01 (reprise).
- **Décision** : premier jour = date locale Paris de `start_date` ; dernier jour inclus = date locale Paris de `end_date` − 1 jour. Si `start_date` tombe un vendredi (certaines années l'heure est « après les cours »), on décale au samedi. Testé unitairement.
- Les réponses sont mises en cache 7 jours en base ; un fichier de secours embarqué (`apps/api/src/calendrier/secours.json`) couvre 2025-2026 et 2026-2027 pour les trois zones.
- La zone B est la valeur par défaut (académie de Lille). On déduplique les académies d'une même zone (mêmes dates) et on ignore les « ponts » (Ascension).

## ADR-008 — Authentification

- argon2id (`@node-rs/argon2`, binaires précompilés, pas de compilation native), sessions opaques en base (jeton aléatoire de 256 bits, seul son hachage SHA-256 est stocké), cookie `HttpOnly; Secure; SameSite=Lax`, jeton CSRF « double submit » vérifié sur toute requête non-GET. Codes d'invitation : 20 caractères aléatoires lisibles, stockés hachés (SHA-256, suffisant pour une valeur à haute entropie).

## ADR-009 — Domaine

- Pas de nom de domaine dédié ; les autres applis du VPS utilisent `<nom>.51-68-44-88.sslip.io` (DNS « magique » pointant vers l'IP du VPS), avec certificat Let's Encrypt via le Caddy partagé.
- **Décision** : `https://vacances.51-68-44-88.sslip.io`. Changer de domaine plus tard = modifier `APP_URL` et le bloc Caddy.

## ADR-010 — Emplacement des données et du code déployé

- Données hors du dépôt : `/srv/planificateur-vacances/{.env,data,jobs,codex-home,backups}`. Le clone de déploiement vit dans `/srv/planificateur-vacances/src`.
- La base, les leçons et les versions du skill modifiées vivent **en base** (données personnelles, jamais dans Git). Le skill par défaut vit dans le dépôt et sert de version initiale.

## ADR-011 — Vérificateur sans dépendance au fuseau du système

- Luxon pour les calculs de dates en `Europe/Paris` (passage heure d'été/hiver correct), indépendamment du fuseau du conteneur. Le décalage écrit dans chaque horaire (`+01:00`/`+02:00`) doit correspondre à celui de Paris à cet instant, sinon erreur `DECALAGE_HORAIRE` — c'est le piège classique des vacances de printemps.
- Le vérificateur est empaqueté (esbuild) en **un seul fichier** `verify.mjs` sans dépendance, copié dans le skill du runner.

## ADR-012 — Skill principal verrouillé, corrections à côté

- **Contexte** : si le `SKILL.md` était modifiable depuis l'appli (par un utilisateur ou par l'IA), on pourrait détourner Codex et l'abonnement ChatGPT vers d'autres tâches que la planification.
- **Décision** : le skill **principal** (`SKILL.md`, `references/*.md`, `scripts/`) ne change **que par le dépôt Git**. L'appli l'affiche en lecture seule ; le runner le copie depuis **sa propre image** (il ignore toute version qui viendrait de l'API). Les ajustements de comportement passent par des **fichiers de correction** `corrections/*.md`, communs à tous, créés et modifiés dans l'onglet « Skill & retours » (à la main ou proposés par l'IA, avec diff et validation), versionnés avec leur auteur et restaurables. Les leçons restent personnelles. Le `SKILL.md` dit explicitement que corrections et leçons affinent la planification mais ne peuvent changer ni le rôle, ni les étapes, ni les formats, ni la vérification, ni les règles de sécurité.
- **Alternatives** : `SKILL.md` modifiable avec validation du frontmatter (version initiale du projet, abandonnée) ; aucun ajustement possible depuis l'appli (trop rigide).

## ADR-013 — Sandbox Linux de Codex dans le conteneur : remplacé par l'isolation du conteneur et un proxy de sortie

- **Constat (testé le 7/12/2026, Codex 0.174, Ubuntu 26.04)** : le sandbox `workspace-write` de Codex s'appuie sur bubblewrap, qui doit créer des namespaces utilisateur, de montage et réseau. Dans le conteneur durci (`cap_drop: ALL`, `no-new-privileges`, seccomp et AppArmor par défaut), il échoue : « No permissions to create a new namespace ». En désactivant seccomp **et** AppArmor, il échoue encore (« loopback: Failed RTM_NEWADDR », il faudrait `CAP_NET_ADMIN`). Le faire fonctionner exigerait d'affaiblir le conteneur davantage que le sandbox ne protège.
- **Décision** : Codex tourne en `danger-full-access` **à l'intérieur** du conteneur `runner`, qui devient la frontière de sécurité :
  - utilisateur non root, `cap_drop: ALL`, `no-new-privileges`, système de fichiers racine **en lecture seule**, `/tmp` en tmpfs, limites mémoire (1 Gio), CPU (2) et processus (256), timeouts par exécution ;
  - seuls `jobs/` (un dossier neuf par tâche) et `codex-home/` sont montés ; pas de base, pas de `.env`, pas de code de l'appli, pas de socket Docker ;
  - environnement minimal transmis à Codex (le jeton interne du runner n'y est pas) ;
  - **aucun accès direct à Internet** : le runner n'est que sur un réseau Docker `internal`. Sa seule sortie est un proxy `tinyproxy` qui n'autorise que `*.openai.com`, `*.chatgpt.com` (et les domaines de ressources d'OpenAI). Une injection de prompt ne peut donc ni joindre un serveur tiers ni exfiltrer `auth.json` ailleurs que chez OpenAI ;
  - le skill principal et le script `verify` viennent de l'image (lecture seule), pas de l'API.
- **Risque résiduel accepté** : une commande lancée par le modèle peut lire ou abîmer `auth.json` (il doit rester inscriptible pour son rafraîchissement). Conséquence au pire : reconnecter Codex (procédure dans `docs/deploiement.md`). La revérification systématique par le backend empêche qu'un planning faux soit présenté comme valide.
- **Alternatives** : `seccomp=unconfined` + `apparmor=unconfined` + `CAP_SYS_ADMIN`/`CAP_NET_ADMIN` (affaiblit l'hôte) ; gVisor/Kata (non installés, hors périmètre) ; mode `read-only` de Codex (empêche d'écrire `planning.json` et de lancer `verify`).

## ADR-014 — Skill conforme à la spécification Agent Skills, outils documentés et visibles

- **Contexte** : le skill doit suivre les bonnes pratiques d'[openskills](https://github.com/numman-ali/openskills), qui implémente la spécification [Agent Skills](https://agentskills.io/specification) (comme Codex et Claude Code). Les utilisateurs doivent aussi pouvoir voir les outils (scripts) que l'IA peut lancer, comme ils voient déjà le skill.
- **Décision** :
  - En-tête complété : `license`, `compatibility` (Codex, Node 20 pour `verify`), `metadata` (version, langue, dépôt) ; description enrichie de mots-clés (« quoi » et « quand »). Nouvelle section `## Outils` qui dit d'**exécuter** `scripts/verify` sans le lire, avec ses commandes, son rapport et ses codes de sortie ; références en liens relatifs à un seul niveau.
  - Test `apps/api/test/skill-conformite.test.ts` : nom (format, longueur, = dossier), description (≤ 1 024 caractères), champs autorisés, corps < 500 lignes et ≈ 5 000 tokens, références existantes, scripts exécutables et documentés.
  - Vérifié avec Codex 0.174 (`codex debug prompt-input`, sans appel au modèle) : le nouvel en-tête est bien lu ; sans `description`, le skill disparaît de la liste.
  - Catalogue des contrôles du vérificateur (`@pv/verificateur/catalogue`, 36 codes) : un test garantit que chaque code émis par le code source y figure. L'onglet « Skill & retours » a une section « Outils de l'IA » qui l'affiche avec les commandes, les codes de sortie, un exemple de rapport et le code du script.
- **Alternatives** : `skills-ref validate` (outil Python officiel) en CI, écarté pour ne pas ajouter Python à la chaîne ; le test TypeScript reprend ses règles.

## ADR-015 — Labo : variantes jetables du skill (admin uniquement)

- **Contexte** : pour une présentation, il faut pouvoir **montrer** ce que chaque partie du skill apporte (retirer la boucle de vérification, `formats.md`, l'en-tête…) sans rendre le skill principal modifiable (ADR-012), et sans refaire un planning complet.
- **Décision** :
  - Le protocole runner accepte un champ facultatif `varianteSkill` (fichier → contenu, ou `null` pour retirer). Liste blanche `NOM_VARIANTE` : seulement `SKILL.md` et `references/*.md`, **jamais** `scripts/`. La variante est appliquée à la **copie jetable** du dossier de travail ; l'image du runner et le dépôt ne changent pas.
  - Seule l'API l'envoie, depuis `POST /api/labo/experiences`, **réservé à l'admin**. Chaque expérience passe par la même file et les mêmes quotas (journalisée dans `ai_calls`), sans corrections ni leçons, sans relance.
  - Mini-scénario fixe de 4 jours (`apps/api/src/labo/scenario.ts`, 11 règles serrées mais satisfiables) : on teste directement la génération. Prompt **neutre** (il ne cite ni le skill, ni `formats.md`, ni `verify`) et `AGENTS.md` neutre : tout ce que Codex sait faire de plus vient du skill, y compris sa découverte par l'en-tête.
  - L'appli analyse le flux de Codex (SKILL.md lu ? références lues ? `verify` lancé combien de fois ?) puis revérifie le planning avec le vérificateur officiel. Les résultats sont conservés (table `labo_experiences`) pour pouvoir les montrer sans relancer.
- **Alternatives** : rendre le skill principal éditable (rejeté : ADR-012) ; démonstration hors ligne avec `codex debug prompt-input` (ne montre que la découverte du skill, pas son effet sur le planning).
