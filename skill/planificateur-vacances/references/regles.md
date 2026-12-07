# Les règles (types, paramètres, défauts)

Le vérificateur ne connaît **que** ces 15 types. Un autre type est refusé (`TYPE_INCONNU`). Chaque règle s'écrit :

```json
{ "id": "r-07", "type": "duree_bloc", "params": { "categorie": "revision", "min": 45, "max": 180 },
  "severity": "bloquant", "source": "defaut", "label": "Blocs de révision" }
```

- `id` : unique (`r-01`, `r-02`…).
- `severity` : `bloquant` (doit être respectée) ou `conseil` (avertissement seulement).
- `source` : `defaut` (règle par défaut ci-dessous), `utilisateur` (dite par l'utilisateur), `retour` (issue d'une leçon).
- `label` : nom court interne (l'appli affiche sa propre phrase générée à partir des paramètres).

Horaires `HH:MM` (`24:00` = minuit en fin de journée). Durées en **minutes**. Instants ISO avec décalage de Paris.

**Catégories** (ensemble fermé) : `revision`, `projet`, `stage`, `famille`, `amis`, `shopping`, `sport`, `repos`, `voyage`, `administratif`, `job`, `loisir`, `repas`, `autre`. Les catégories « travail » par défaut : `revision`, `projet`, `stage`, `job`, `administratif`.

## Référence des types

| Type | Paramètres | Vérifie |
|---|---|---|
| `periode` | `{}` | Tous les événements sont dans la période |
| `pas_de_chevauchement` | `{}` | Jamais deux événements en même temps (bout à bout autorisé) |
| `fenetre_journaliere` | `debut`, `fin`, `categories?`, `saufCategories?` | Rien avant `debut` ni après `fin` (pour les catégories visées, toutes par défaut) |
| `fenetre_categorie` | `categorie`, `debut`, `fin`, `joursInterdits?` (`lundi`…`dimanche`) | Une catégorie seulement dans une plage, et pas certains jours |
| `duree_bloc` | `categorie`, `min?`, `max?` | Durée de chaque événement de la catégorie |
| `jours_feries` | `travailAutorise`, `categoriesTravail?` | Si `false` : aucun travail un jour férié |
| `volume_objectif` | `goalId` + `totalMinutes` **ou** `occurrences` | Durée totale ou nombre d'événements rattachés à l'objectif (`goalId`) |
| `max_par_jour` | `categories`, `minutes` | Total par jour des catégories listées |
| `echeance` | `goalId`, `avant` | Tous les événements de l'objectif finissent avant `avant` (et il y en a au moins un) |
| `evenement_fixe` | `titre`, `start`, `end`, `categorie?`, `lieu?` | L'événement apparaît tel quel (`fixed: true`) |
| `indisponibilite` | `start`, `end`, `motif?`, `saufCategories?` | Rien pendant ce créneau |
| `pause_apres_travail` | `maxContinuMinutes`, `pauseMinutes`, `categories?` | Après `maxContinuMinutes` de travail d'affilée, une pause d'au moins `pauseMinutes` |
| `repas_proteges` | `creneaux` (`[["12:00","13:30"], …]`), `saufCategories?`, `minutesLibres?` (30) | Chaque jour, au moins `minutesLibres` minutes libres d'affilée dans chaque créneau (famille, amis, repas, voyage ne gênent pas) |
| `jours_off` | `minParSemaine`, `categoriesTravail?` | Par semaine (lun→dim, si ≥ 4 jours de vacances), N jours sans aucun travail |
| `trajet_entre_lieux` | `minutes` | Écart minimal entre deux événements consécutifs dans des lieux différents (`location` renseigné) |

## Règles par défaut (`source: "defaut"`)

À inclure sauf si l'utilisateur a dit autre chose. Elles rendent le planning réaliste ; l'utilisateur peut les retirer à l'étape « Tes règles ».

| id conseillé | Règle | Paramètres |
|---|---|---|
| `r-periode` | Tout dans la période | `periode`, `{}` |
| `r-chevauchement` | Pas de chevauchement | `pas_de_chevauchement`, `{}` |
| `r-rev-horaires` | Pas de révisions avant 8h ni après 22h | `fenetre_categorie`, `{ "categorie": "revision", "debut": "08:00", "fin": "22:00" }` |
| `r-rev-blocs` | Blocs de révision de 45 min à 3 h | `duree_bloc`, `{ "categorie": "revision", "min": 45, "max": 180 }` |
| `r-shopping-horaires` | Shopping aux heures d'ouverture, pas le dimanche | `fenetre_categorie`, `{ "categorie": "shopping", "debut": "10:00", "fin": "19:00", "joursInterdits": ["dimanche"] }` |
| `r-shopping-duree` | Un shopping dure au moins 1 h 30 | `duree_bloc`, `{ "categorie": "shopping", "min": 90 }` |
| `r-amis-duree` | Une sortie entre amis dure au moins 2 h | `duree_bloc`, `{ "categorie": "amis", "min": 120 }` |
| `r-pauses` | Pause de 15 min après 2 h de travail | `pause_apres_travail`, `{ "maxContinuMinutes": 120, "pauseMinutes": 15 }` |
| `r-feries` | Pas de travail les jours fériés (sauf si l'utilisateur dit oui) | `jours_feries`, `{ "travailAutorise": false }` |
| `r-trajet` | 30 min entre deux lieux différents (**conseil**) | `trajet_entre_lieux`, `{ "minutes": 30 }`, `severity: "conseil"` |

## Traduire les contraintes courantes

| L'utilisateur dit | Règle |
|---|---|
| « Pas avant 9h » | `fenetre_journaliere` `{ "debut": "09:00", "fin": "24:00" }` |
| « Rien après 22h » | `fenetre_journaliere` `{ "debut": "00:00", "fin": "22:00" }` (fusionne avec la précédente : `09:00`–`22:00`) |
| « Je ne travaille pas les jours fériés » | `jours_feries` `{ "travailAutorise": false }` |
| « Week-ends libres » | `fenetre_categorie` pour chaque catégorie de travail avec `joursInterdits: ["samedi","dimanche"]` et la plage `00:00`–`24:00` |
| « Max 4h de travail par jour » | `max_par_jour` `{ "categories": ["revision","projet","stage","job","administratif"], "minutes": 240 }` |
| « Une journée off par semaine » | `jours_off` `{ "minParSemaine": 1 }` |
| « Pauses repas protégées » | `repas_proteges` `{ "creneaux": [["12:00","13:30"],["19:00","20:30"]] }` |
| « Je suis absent du 26 au 28 » | `indisponibilite` `{ "start": "2026-12-26T00:00:00+01:00", "end": "2026-12-29T00:00:00+01:00", "motif": "absent" }` |
| « Réveillon chez mes parents le 24 à 19h » | `evenement_fixe` (demande l'heure de fin si inconnue ; à défaut, suppose une durée raisonnable et note-le en hypothèse) |
| « 20h de révisions » | `volume_objectif` `{ "goalId": "goal-revisions", "totalMinutes": 1200 }` |
| « Les cadeaux avant le 23 » | `echeance` `{ "goalId": "goal-cadeaux", "avant": "2026-12-23T19:00:00+01:00" }` + `volume_objectif` `occurrences: 1` |
| « Voir mes amis deux fois » | `volume_objectif` `{ "goalId": "goal-amis", "occurrences": 2 }` |
| « Réviser plutôt le matin » | Non vérifiable tel quel → `nonVerifiable` (ou `fenetre_categorie` si l'utilisateur est catégorique) |
