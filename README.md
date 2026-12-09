# 🏖️ Planificateur de vacances

**Planifie tes vacances scolaires avec une IA qui pose les bonnes questions, respecte tes règles… et le prouve.**

Tu choisis tes vacances (zone, période, ou tes propres dates), tu dis ce que tu veux en faire. L'IA ([Codex CLI](https://github.com/openai/codex)) te pose quelques questions, te montre la liste exacte des règles qu'elle va respecter, puis construit un planning. Un **vérificateur déterministe** contrôle chaque règle — chevauchements, horaires, jours fériés, volumes, échéances… — et renvoie l'IA corriger tant que ce n'est pas parfait. Tu obtiens un agenda façon Google Agenda, que tu exportes en `.ics`.

![Le planning d'un étudiant pour Noël 2026, avec le bilan des règles vérifiées](docs/captures/planning.png)

> Projet de cours. En production pour 4 personnes : https://vacances.51-68-44-88.sslip.io (sur invitation).

## Ce qu'il sait faire

- 🗓️ **Calendrier scolaire officiel** (zones A, B, C — B par défaut) et **jours fériés**, avec cache et secours hors ligne ; ou des dates personnalisées.
- ✍️ **Tes envies** en texte libre + objectifs (réviser, cadeaux, sport, voir la famille…) et contraintes (« pas avant 9h », « une journée off par semaine »…) en un clic, sauvegardées automatiquement.
- 💬 **Des questions utiles**, jamais redondantes (2 tours maximum), avec des réponses rapides.
- ✅ **Tes règles, lisibles et vérifiables** : 15 types de règles fermés ; le texte affiché est généré par le code, donc ce que tu lis est exactement ce qui est vérifié. Tu peux en retirer, en ajuster, en ajouter en français.
- 🔁 **Boucle de vérification** : Codex vérifie lui-même avec `scripts/verify`, puis le serveur revérifie tout et relance l'IA jusqu'à 3 fois si besoin. Si c'est impossible, l'IA l'explique et propose des assouplissements en un clic.
- 📅 **Vue agenda** semaine / jour / mois / liste, bilan des objectifs, glisser-déposer avec revérification immédiate, historique des versions.
- 🧠 **Tes retours deviennent des leçons** : « Pas convaincu » → une leçon Markdown que l'IA relit à chaque fois.
- 🛠️ **Skill & retours** : la méthode de l'IA (verrouillée), ses **outils** (le vérificateur : commandes, codes de sortie, les 36 contrôles, son code), des corrections partagées modifiables à la main ou par l'IA (avec diff), tes leçons.
- 📐 **Skill conforme à la spécification [Agent Skills](https://agentskills.io/specification)** (celle d'[openskills](https://github.com/numman-ali/openskills)) : en-tête `name`/`description`/`license`/`compatibility`/`metadata`, divulgation progressive, outils documentés ; un test le vérifie à chaque commit.
- 📥 **Export `.ics`** (Google Agenda, Apple Calendrier, Outlook) : UID stables, fuseau Europe/Paris, changement d'heure géré.
- 🔐 **Comptes sur invitation**, espace admin (invitations, comptes, journal des appels IA avec tokens, quotas), mode sombre, mobile, PWA installable.

<p>
  <img src="docs/captures/periode.png" alt="Choix de la période en cartes de saison" width="49%">
  <img src="docs/captures/questions.png" alt="Questions de l'IA" width="49%">
</p>

## Architecture

```mermaid
flowchart LR
    U([Navigateur]) -- HTTPS --> C[Caddy]
    C --> APP[app : API Fastify + front React<br/>SQLite]
    APP -- réseau interne --> RUN[runner : Codex CLI<br/>+ vérificateur]
    RUN -- proxy liste blanche --> O([OpenAI])
```

- **TypeScript de bout en bout**, monorepo pnpm : `apps/web`, `apps/api`, `apps/runner`, `packages/schemas`, `packages/verificateur`, `packages/factice`, `skill/`.
- **Codex est isolé** dans un conteneur sans Internet (sauf OpenAI via un proxy filtrant), en lecture seule, sans base ni secrets de l'appli. Le texte des utilisateurs est traité comme une donnée, jamais comme une instruction.
- Détails : [architecture](docs/architecture.md) · [dialogue et machine à états](docs/modele-dialogue.md) · [données](docs/modele-donnees.md) · [formats](docs/formats.md) · [vérification](docs/verification.md) · [sécurité](docs/securite.md) · [déploiement](docs/deploiement.md) · [décisions](docs/decisions.md).

## Lancer en local (sans consommer de quota)

Prérequis : Node 24, pnpm (via corepack), Docker (pour les tests E2E).

```bash
pnpm install
pnpm dev        # → http://127.0.0.1:5173  (admin / Admin-Local-2026, Codex factice)
```

`pnpm dev` démarre le runner en mode **factice** (`CODEX_FAKE=1`) : des réponses réalistes, un planificateur glouton validé par le vrai vérificateur, et même les cas « impossible » ou « relance » (tape `#impossible` ou `#relance` dans tes envies).

```bash
pnpm test       # 169 tests unitaires et d'API (vérificateur couvert à 99 %)
pnpm e2e        # parcours complet Playwright : invitation → planning → refus → nouvelle version → .ics
pnpm captures   # captures bureau/mobile, clair/sombre
```

## Déployer

```bash
sudo bash deploy/installer-root.sh   # une fois : /srv/planificateur-vacances + bloc Caddy
bash deploy/deploy.sh                # pull, build, up, healthcheck, sauvegarde nocturne
```

Tout est expliqué dans [docs/deploiement.md](docs/deploiement.md), y compris la connexion de Codex à un abonnement ChatGPT.

<p align="center"><img src="docs/captures/mobile-sombre.png" alt="Le planning sur mobile en mode sombre" width="300"></p>

## Licence

[MIT](LICENSE)
