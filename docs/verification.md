# Vérification des plannings

Le vérificateur ([`packages/verificateur`](../packages/verificateur)) est un **module pur** (aucune entrée/sortie, aucun accès à l'horloge) écrit une seule fois et utilisé à deux endroits :

1. **par Codex** pendant la génération, via `scripts/verify` du skill (le même code, empaqueté en un fichier `verify.mjs` sans dépendance) ;
2. **par le backend**, qui revérifie systématiquement le résultat final.

```
verify --planning planning.json --contraintes contraintes.json   # rapport JSON sur stdout ; exit 0 si ok, 1 sinon
verify --contraintes contraintes.json                             # valide seulement les règles (formalisation)
```

## Principes

- **Ensemble fermé** de types de règles ; un type inconnu ou des paramètres invalides sont des erreurs.
- Les calculs se font en heure de Paris avec Luxon, indépendamment du fuseau de la machine. Le passage à l'heure d'été est géré (une nuit de 23 h, une de 25 h).
- Les intervalles sont **semi-ouverts** `[début, fin[` : deux événements bout à bout (11h00 → 11h00) ne se chevauchent pas ; un événement qui finit à l'échéance pile la respecte.
- Un événement qui **traverse minuit** est découpé en morceaux par jour : il compte sur les deux jours (fenêtres horaires, maximum par jour, jours fériés).
- Les fenêtres horaires utilisent l'heure « horloge » (9h00 reste 9h00 le jour du changement d'heure) ; les durées utilisent le temps réel.
- Un événement `fixed: true` **déclaré** par une règle `evenement_fixe` (mêmes horaires) est exempté des règles de rythme (fenêtres, durée de bloc, jours fériés, pauses, repas, indisponibilités). Un `fixed: true` non déclaré est une erreur : l'IA ne peut pas s'en servir pour esquiver les règles.
- Une règle `severity: "conseil"` ne produit que des **avertissements**.
- Les messages sont en français, précis (dates, heures, titres) et **actionnables** : ils disent quoi faire. Ils servent à la fois à l'IA (pour corriger) et à l'utilisateur (dans le Bilan).

## Contrôles de structure (toujours actifs, `ruleId: "structure"`)

| Code | Quand |
|---|---|
| `SCHEMA_INVALIDE` | `planning.json` ne respecte pas son schéma (champ manquant, catégorie inconnue…) |
| `CONTRAINTES_INVALIDES` | `contraintes.json` ne respecte pas son schéma |
| `TYPE_INCONNU` / `PARAMS_INVALIDES` | Règle d'un type hors liste / paramètres faux |
| `ID_DUPLIQUE` | Deux événements (ou deux règles) avec le même id |
| `HORAIRE_INVALIDE` | Date illisible |
| `FIN_AVANT_DEBUT` | `end` ≤ `start` |
| `DECALAGE_HORAIRE` | Le décalage écrit n'est pas celui de Paris à cette date (ex. `+01:00` en avril) |
| `PERIODE_DIFFERENTE` | `planning.period` ≠ `contraintes.period` |
| `FIXE_NON_DECLARE` | `fixed: true` sans règle `evenement_fixe` correspondante |
| `OBJECTIF_INCONNU` | (avertissement) `goalId` absent de la liste des objectifs |

## Ce que vérifie chaque type

| Type | Vérifie | Codes |
|---|---|---|
| `periode` | Chaque événement est dans `[premier jour 00h00, lendemain du dernier jour 00h00[` | `HORS_PERIODE` |
| `pas_de_chevauchement` | Aucune paire d'événements ne se recouvre | `CHEVAUCHEMENT` |
| `fenetre_journaliere` | Chaque morceau journalier tient dans `[debut, fin]` (filtrable par catégories) | `HORS_FENETRE` |
| `fenetre_categorie` | Idem pour une catégorie, plus les jours de la semaine interdits | `HORS_FENETRE_CATEGORIE`, `JOUR_INTERDIT` |
| `duree_bloc` | Durée de chaque événement de la catégorie dans `[min, max]` | `BLOC_TROP_COURT`, `BLOC_TROP_LONG` |
| `jours_feries` | Si `travailAutorise: false`, aucun événement « travail » ne touche un jour férié | `TRAVAIL_JOUR_FERIE` |
| `volume_objectif` | Somme des durées (ou nombre d'événements) rattachés au `goalId` ≥ cible ; au-delà de 125 % : avertissement | `VOLUME_INSUFFISANT`, `OCCURRENCES_INSUFFISANTES`, `VOLUME_EXCESSIF` (avert.) |
| `max_par_jour` | Somme par jour des catégories listées ≤ `minutes` | `MAX_JOUR_DEPASSE` |
| `echeance` | Au moins un événement rattaché, et tous finissent avant `avant` | `ECHEANCE_DEPASSEE`, `ECHEANCE_SANS_EVENEMENT` |
| `evenement_fixe` | Un événement de même titre (comparaison souple) aux horaires exacts | `EVENEMENT_FIXE_MANQUANT`, `EVENEMENT_FIXE_MODIFIE` |
| `indisponibilite` | Aucun événement ne recouvre `[start, end[` (sauf catégories autorisées) | `PENDANT_INDISPONIBILITE` |
| `pause_apres_travail` | Les blocs de travail séparés de moins de `pauseMinutes` forment une chaîne ; une chaîne ne dépasse pas `maxContinuMinutes` | `PAUSE_MANQUANTE` |
| `repas_proteges` | Chaque jour, dans chaque créneau, il reste au moins `minutesLibres` minutes **d'affilée** sans activité (famille, amis, repas et voyage ne gênent pas) | `REPAS_NON_PROTEGE` |
| `jours_off` | Chaque semaine (lundi → dimanche) comptant au moins 4 jours de vacances a `minParSemaine` jours sans aucun bloc de travail | `JOURS_OFF_INSUFFISANTS` |
| `trajet_entre_lieux` | Entre deux événements consécutifs de lieux différents (tous deux renseignés), au moins `minutes` d'écart | `TRAJET_INSUFFISANT` |

Avertissements généraux (`ruleId: "general"`) : `JOURNEE_CHARGEE` (plus de 8 h d'activités prenantes dans une journée), `OBJECTIF_NON_PLANIFIE` (un objectif sans aucun événement).

### Exemples de messages

```
« Révisions » et « Cinéma » se chevauchent le 22/12 de 14h00 à 14h30. Décale l'un des deux ou raccourcis-le.
« Révisions maths » tombe le vendredi 25/12, jour férié (Jour de Noël) : pas de travail ce jour-là. Déplace-le sur un autre jour.
Objectif « Révisions » : 18 h prévues sur 20 h demandées. Il manque 2 h (rattache les événements avec goalId « goal-revisions »).
Le lundi 21/12, 5 h de révisions + projet : c'est plus que le maximum de 4 h par jour. Retire 1 h ou déplace-les sur un jour plus léger.
« Révisions » : le décalage horaire de l'heure de début (2027-03-29T09:00:00+01:00) est faux pour Paris à cette date ; il faut +02:00 (attention au changement d'heure).
```

## La boucle de correction

Deux boucles imbriquées : celle de Codex (interne, rapide) et celle du backend (au plus 3 relances).

```mermaid
sequenceDiagram
    autonumber
    participant U as Utilisateur
    participant API as API (app)
    participant R as Runner
    participant C as Codex
    participant V as scripts/verify

    U->>API: Valide les règles
    API->>R: POST /run (generation, contraintes.json, skill, leçons)
    R->>C: codex exec --json --output-schema …
    loop Tant que verify signale des erreurs
        C->>C: écrit planning.json
        C->>V: scripts/verify --planning planning.json --contraintes contraintes.json
        V-->>C: rapport (erreurs précises)
    end
    C-->>R: message final {statut: ok}
    R-->>API: planning.json + session_id + tokens
    API->>API: validation JSON Schema + revérification (même vérificateur)
    alt rapport ok
        API-->>U: planning proposé (badge « ✓ N règles vérifiées »)
    else erreurs (relance ≤ 3)
        API->>R: codex exec resume SESSION_ID « voici le rapport, corrige »
        R->>C: reprise de la session
    else 3 relances échouées
        API-->>U: état « erreur » + bouton Réessayer
    end
```

Aucun planning n'est montré comme valide sans un rapport `ok: true` produit **par le backend**.
