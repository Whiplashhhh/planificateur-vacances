# Formats de données vérifiables

Tous les échanges avec l'IA passent par des **fichiers JSON validés par JSON Schema**. Les schémas vivent dans [`packages/schemas/schemas/`](../packages/schemas/schemas) et sont utilisés à trois endroits :

1. par **Codex** (`--output-schema` pour les sorties structurées, et via `scripts/verify` pour les fichiers qu'il écrit) ;
2. par le **backend**, qui revalide tout ce qui sort de Codex (jamais de confiance aveugle) ;
3. par le **front**, via les types TypeScript générés à la main dans `packages/schemas/src/index.ts`.

Conventions : heures en ISO 8601 **avec décalage explicite** (`2026-12-21T09:30:00+01:00`), fuseau `Europe/Paris`, le décalage doit être celui de Paris à cette date (`+01:00` l'hiver, `+02:00` l'été). Les dates seules sont au format `AAAA-MM-JJ`. Les durées sont en **minutes**. Les horaires de règles sont `HH:MM` (et `24:00` pour « minuit, fin de journée »).

| Fichier | Schéma | Rôle |
|---|---|---|
| `planning.json` | `planning.schema.json` | Le planning proposé |
| `contraintes.json` | `contraintes.schema.json` | Les règles typées à respecter |
| rapport | `rapport.schema.json` | La sortie du vérificateur |
| sortie questions | `sortie-questions.schema.json` | Questions de clarification (strict) |
| sortie formalisation | `sortie-formalisation.schema.json` | Statut de la formalisation (strict) |
| sortie génération | `sortie-generation.schema.json` | Statut + assouplissements si impossible (strict) |
| sortie leçon | `sortie-lecon.schema.json` | Retour utilisateur transformé en leçon (strict) |
| sortie édition skill | `sortie-edition-skill.schema.json` | Nouveau contenu d'un fichier du skill (strict) |

Les schémas « stricts » (sorties de Codex) respectent les contraintes des sorties structurées : toutes les propriétés sont requises et `additionalProperties: false` partout ; un champ facultatif s'exprime par un type nullable. Un test automatique le vérifie.

## `planning.json`

```json
{
  "schemaVersion": 1,
  "timezone": "Europe/Paris",
  "period": { "start": "2026-12-19", "end": "2027-01-03" },
  "events": [
    {
      "id": "evt-001",
      "title": "Révisions : réseaux",
      "category": "revision",
      "goalId": "goal-revisions",
      "start": "2026-12-21T09:30:00+01:00",
      "end": "2026-12-21T11:30:00+01:00",
      "location": null,
      "fixed": false,
      "notes": "Chapitres 3 et 4"
    }
  ],
  "assumptions": ["Tu dors chez tes parents du 24 au 26."],
  "summary": "Révisions le matin, après-midis libres, fêtes protégées."
}
```

| Champ | Contrainte |
|---|---|
| `period` | Doit être **exactement** celle de `contraintes.json` (`start` = premier jour, `end` = dernier jour inclus) |
| `events[].id` | Unique, `[A-Za-z0-9_.-]{1,64}` |
| `events[].category` | Ensemble fermé : `revision`, `projet`, `stage`, `famille`, `amis`, `shopping`, `sport`, `repos`, `voyage`, `administratif`, `job`, `loisir`, `repas`, `autre` |
| `events[].goalId` | Identifiant d'un objectif de `contraintes.goals`, ou `null` |
| `events[].fixed` | `true` seulement pour un événement imposé par une règle `evenement_fixe` (sinon erreur `FIXE_NON_DECLARE`) |
| `events` | 400 au maximum |

## `contraintes.json`

```json
{
  "schemaVersion": 1,
  "timezone": "Europe/Paris",
  "period": { "start": "2026-12-19", "end": "2027-01-03" },
  "joursFeries": [{ "date": "2026-12-25", "nom": "Jour de Noël" }],
  "goals": [{ "id": "goal-revisions", "label": "Révisions", "category": "revision" }],
  "regles": [
    { "id": "r-10", "type": "volume_objectif", "params": { "goalId": "goal-revisions", "totalMinutes": 1200 },
      "severity": "bloquant", "source": "utilisateur", "label": "20h de révisions" }
  ],
  "nonVerifiable": [{ "texte": "Plutôt réviser les maths le matin." }]
}
```

- `period` et `joursFeries` sont **imposés par le backend** (calendrier officiel) : ce que l'IA écrit à cet endroit est écrasé.
- `goals` : les objectifs de l'utilisateur (identifiants stables, repris par `events[].goalId`).
- `regles` : chaque règle a la forme `{ id, type, params, severity, source, label }`.
  - `severity` : `bloquant` (une violation empêche la validation) ou `conseil` (simple avertissement).
  - `source` : `defaut` (règle par défaut du skill), `utilisateur`, `retour` (issue d'une leçon).
  - `label` : nom court interne. **Le texte affiché à l'utilisateur est généré par le code** (`decrireRegle`) à partir de `type` et `params`.
- `nonVerifiable` : les souhaits impossibles à vérifier automatiquement, affichés à part, honnêtement.

### Les types de règles (ensemble fermé)

Un type inconnu est une erreur (`TYPE_INCONNU`) : l'IA ne peut pas inventer une règle invérifiable. Les paramètres de chaque type sont validés par un sous-schéma (`$defs/params_<type>`).

| Type | Paramètres | Exemple |
|---|---|---|
| `periode` | aucun | `{}` |
| `pas_de_chevauchement` | aucun | `{}` |
| `fenetre_journaliere` | `debut`, `fin`, `categories?`, `saufCategories?` | `{ "debut": "09:00", "fin": "22:00" }` |
| `fenetre_categorie` | `categorie`, `debut`, `fin`, `joursInterdits?` | `{ "categorie": "shopping", "debut": "10:00", "fin": "19:00", "joursInterdits": ["dimanche"] }` |
| `duree_bloc` | `categorie`, `min?`, `max?` (au moins un) | `{ "categorie": "revision", "min": 45, "max": 180 }` |
| `jours_feries` | `travailAutorise`, `categoriesTravail?` | `{ "travailAutorise": false, "categoriesTravail": ["revision", "projet", "stage", "job"] }` |
| `volume_objectif` | `goalId` + **soit** `totalMinutes` **soit** `occurrences` | `{ "goalId": "goal-revisions", "totalMinutes": 1200 }` |
| `max_par_jour` | `categories`, `minutes` | `{ "categories": ["revision", "projet"], "minutes": 240 }` |
| `echeance` | `goalId`, `avant` | `{ "goalId": "goal-cadeaux", "avant": "2026-12-23T19:00:00+01:00" }` |
| `evenement_fixe` | `titre`, `start`, `end`, `categorie?`, `lieu?` | `{ "titre": "Réveillon chez mes parents", "start": "…", "end": "…" }` |
| `indisponibilite` | `start`, `end`, `motif?`, `saufCategories?` | `{ "start": "…", "end": "…", "motif": "voyage" }` |
| `pause_apres_travail` | `maxContinuMinutes`, `pauseMinutes`, `categories?` | `{ "maxContinuMinutes": 120, "pauseMinutes": 15 }` |
| `repas_proteges` | `creneaux`, `saufCategories?`, `minutesLibres?` (30) | `{ "creneaux": [["12:00","13:30"],["19:00","20:30"]] }` |
| `jours_off` | `minParSemaine`, `categoriesTravail?` | `{ "minParSemaine": 1 }` |
| `trajet_entre_lieux` | `minutes` | `{ "minutes": 30 }` |

Les catégories « travail » par défaut sont `revision`, `projet`, `stage`, `job`, `administratif`. Le détail de ce que vérifie chaque type est dans [verification.md](verification.md). Un exemple complet : [`contraintes.exemple.json`](../packages/schemas/exemples/contraintes.exemple.json).

## Rapport de vérification

```json
{
  "ok": false,
  "checkedRules": 14,
  "errors": [
    { "ruleId": "r-07", "code": "CHEVAUCHEMENT",
      "message": "« Révisions » et « Cinéma » se chevauchent le 22/12 de 14h00 à 14h30. Décale l'un des deux ou raccourcis-le.",
      "eventIds": ["evt-004", "evt-009"] }
  ],
  "warnings": [ { "ruleId": "general", "code": "JOURNEE_CHARGEE", "message": "Le lundi 21/12 est chargé : 8 h 30 d'activités prenantes.", "eventIds": [] } ],
  "coverage": [
    { "goalId": "goal-revisions", "label": "Révisions", "planned": 1080, "target": 1200, "unit": "minutes", "echeance": null, "ok": false }
  ]
}
```

- `ok` est vrai si et seulement si `errors` est vide.
- `ruleId` vaut l'id de la règle, `structure` (forme du planning) ou `general` (avertissements globaux).
- `coverage` : une ligne par objectif ; `target` vient de la règle `volume_objectif` (ou `null`), `echeance` de la règle `echeance`.

## Sorties structurées de Codex

### Questions (`sortie-questions.schema.json`)

```json
{
  "ready": false,
  "intro": "Quelques questions pour bien caler ton planning :",
  "questions": [
    { "id": "q-feries", "texte": "Es-tu d'accord pour réviser les jours fériés ?",
      "raison": "Pour éviter de te placer des révisions le 25.", "suggestions": ["Oui", "Non", "Peu importe"] }
  ]
}
```

### Génération (`sortie-generation.schema.json`)

```json
{
  "statut": "impossible",
  "resume": "",
  "explication": "60 h de révisions en 5 jours avec 4 h par jour maximum, ça ne rentre pas : au mieux 20 h.",
  "assouplissements": [
    { "label": "Passer à 20 h de révisions", "description": "Garde le maximum de 4 h par jour.",
      "operations": [{ "op": "modifier", "ruleId": "r-10", "paramsJson": "{\"goalId\":\"goal-revisions\",\"totalMinutes\":1200}" }] }
  ]
}
```

`paramsJson` est une chaîne JSON (les paramètres sont polymorphes, ce que les sorties strictes gèrent mal) ; le backend la parse puis la valide avec le sous-schéma du type de la règle avant d'appliquer l'assouplissement.

### Leçon et édition du skill

```json
{ "titre": "Pas de révisions le soir", "probleme": "…", "regle": "Ne jamais placer de révisions après 18h.", "markdown": "# Pas de révisions le soir\n…" }
{ "contenu": "---\nname: planificateur-vacances\n…", "resume": "Ajout d'une section sur les révisions du soir." }
```
