# Formats JSON

Les fichiers sont validés par JSON Schema : respecte les noms de champs **exactement**, sans champ en plus.

## `demande.json` (fourni, lecture seule)

```json
{
  "etape": "generation",
  "periode": {
    "libelle": "Vacances de Noël 2026-2027, zone B",
    "start": "2026-12-19", "end": "2027-01-03",
    "texte": "du samedi 19 décembre au dimanche 3 janvier inclus",
    "joursFeries": [{ "date": "2026-12-25", "nom": "Jour de Noël" }, { "date": "2027-01-01", "nom": "1er janvier" }]
  },
  "texteLibre": "Je dois réviser mes partiels de janvier et acheter les cadeaux.",
  "objectifs": [
    { "id": "goal-revisions", "type": "reviser", "label": "Réviser / préparer des examens", "details": "Réseaux et maths", "dureeTotaleMinutes": 1200, "nombreDeFois": null, "echeance": null }
  ],
  "contraintes": [{ "type": "pas_avant_9h", "label": "Pas avant 9h", "valeur": null }],
  "echanges": [
    { "tour": 1, "question": "À quelle heure tu te lèves en vacances ?", "reponse": "vers 9h30" }
  ],
  "regles_actuelles": null,
  "modification": null
}
```

## `contraintes.json` (écrit à la formalisation, lu à la génération)

```json
{
  "schemaVersion": 1,
  "timezone": "Europe/Paris",
  "period": { "start": "2026-12-19", "end": "2027-01-03" },
  "joursFeries": [{ "date": "2026-12-25", "nom": "Jour de Noël" }, { "date": "2027-01-01", "nom": "1er janvier" }],
  "goals": [
    { "id": "goal-revisions", "label": "Révisions", "category": "revision" },
    { "id": "goal-cadeaux", "label": "Acheter les cadeaux", "category": "shopping" }
  ],
  "regles": [
    { "id": "r-periode", "type": "periode", "params": {}, "severity": "bloquant", "source": "defaut", "label": "Dans les vacances" },
    { "id": "r-chevauchement", "type": "pas_de_chevauchement", "params": {}, "severity": "bloquant", "source": "defaut", "label": "Pas de chevauchement" },
    { "id": "r-lever", "type": "fenetre_journaliere", "params": { "debut": "09:30", "fin": "23:00" }, "severity": "bloquant", "source": "utilisateur", "label": "Pas avant 9h30" },
    { "id": "r-rev-volume", "type": "volume_objectif", "params": { "goalId": "goal-revisions", "totalMinutes": 1200 }, "severity": "bloquant", "source": "utilisateur", "label": "20h de révisions" },
    { "id": "r-cadeaux", "type": "echeance", "params": { "goalId": "goal-cadeaux", "avant": "2026-12-23T19:00:00+01:00" }, "severity": "bloquant", "source": "utilisateur", "label": "Cadeaux avant le 23" }
  ],
  "nonVerifiable": [{ "texte": "Réviser les maths plutôt le matin." }]
}
```

- `period` et `joursFeries` : recopiés de `demande.json` (le backend les impose de toute façon).
- `goals[].category` : une catégorie de la liste fermée.

## `planning.json` (écrit à la génération)

```json
{
  "schemaVersion": 1,
  "timezone": "Europe/Paris",
  "period": { "start": "2026-12-19", "end": "2027-01-03" },
  "events": [
    { "id": "evt-001", "title": "Révisions : réseaux", "category": "revision", "goalId": "goal-revisions",
      "start": "2026-12-21T09:30:00+01:00", "end": "2026-12-21T11:30:00+01:00",
      "location": null, "fixed": false, "notes": "Chapitres 3 et 4" },
    { "id": "evt-002", "title": "Cadeaux en centre-ville", "category": "shopping", "goalId": "goal-cadeaux",
      "start": "2026-12-22T14:00:00+01:00", "end": "2026-12-22T16:30:00+01:00",
      "location": "Centre-ville", "fixed": false, "notes": null }
  ],
  "assumptions": ["Tu te lèves vers 9h, donc rien avant 9h30."],
  "summary": "Révisions le matin, après-midis libres, fêtes protégées."
}
```

- `period` : **identique** à celle de `contraintes.json`.
- `id` : uniques (`evt-001`, `evt-002`…).
- `goalId` : l'objectif servi (sinon `null`). C'est ce qui compte pour les volumes et échéances.
- `fixed: true` **uniquement** pour les événements d'une règle `evenement_fixe`.
- `location` : renseigne-le quand le lieu change (maison, centre-ville, chez les parents…) ; sinon `null`.
- Titres courts et parlants (« Révisions : réseaux », « Footing », « Ciné avec Léa »), 120 caractères maximum. `notes` facultatives.
- Horaires : décalage `+01:00` en hiver, `+02:00` en été.

## Rapport de `scripts/verify`

```json
{
  "ok": false,
  "checkedRules": 14,
  "errors": [{ "ruleId": "r-chevauchement", "code": "CHEVAUCHEMENT", "message": "…", "eventIds": ["evt-004", "evt-009"] }],
  "warnings": [],
  "coverage": [{ "goalId": "goal-revisions", "label": "Révisions", "planned": 1080, "target": 1200, "unit": "minutes", "echeance": null, "ok": false }]
}
```

Code de sortie : `0` si `ok`, `1` sinon. `coverage` te dit où tu en es pour chaque objectif.
