# Modèle de dialogue

Chaque planning suit une **machine à états explicite**, stockée en base (`plans.etat`) et contrôlée côté serveur ([`apps/api/src/plans/etats.ts`](../apps/api/src/plans/etats.ts)) : une action impossible à l'étape courante est refusée (HTTP 409).

## Machine à états

```mermaid
stateDiagram-v2
    [*] --> brouillon : Je choisis mes vacances
    brouillon --> questions : Valider mes envies
    questions --> questions : Réponses (2ᵉ tour, max 2)
    questions --> recap_regles : Réponses / « Passer » / IA prête
    questions --> brouillon : Modifier mes envies
    recap_regles --> recap_regles : Supprimer / modifier / ajouter une règle
    recap_regles --> generation : Valider les règles
    recap_regles --> brouillon : Modifier mes envies
    generation --> propose : rapport du backend ok
    generation --> impossible : règles contradictoires
    generation --> erreur : timeout, quota, 3 relances échouées
    impossible --> generation : Assouplissement (1 clic)
    impossible --> recap_regles : Modifier les règles
    propose --> accepte : « Ça me va »
    propose --> refuse : « Pas convaincu » + pourquoi
    refuse --> generation : Nouvelle version (avec la leçon)
    accepte --> generation : Régénérer
    propose --> propose : Restaurer une version
    erreur --> questions : Réessayer
    erreur --> recap_regles : Réessayer
    erreur --> generation : Réessayer
    accepte --> [*]
```

Pendant qu'une tâche IA tourne, `plans.tache` indique laquelle (`questions`, `formalisation`, `generation`, `lecon`). Une seule tâche à la fois par planning ; la tâche continue côté serveur si l'utilisateur ferme la page, et la progression est diffusée en **SSE** (`GET /api/plans/:id/flux`). Au redémarrage du serveur, une tâche interrompue passe en `erreur` avec un bouton « Réessayer ».

## Les échanges avec l'IA

Tous les appels passent par le skill `planificateur-vacances` et des fichiers JSON validés. **Le texte libre de l'utilisateur n'est jamais concaténé au prompt** : il est placé dans `demande.json`, que le skill traite explicitement comme une donnée.

| Étape | Type d'appel | Modèle | Entrées (dossier de travail) | Sortie | Validation backend |
|---|---|---|---|---|---|
| Questions | `questions` | léger | `demande.json`, `lecons/*.md`, skill | `sortie-questions.schema.json` (`ready`, `intro`, 3–6 `questions`) | JSON Schema ; 1 nouvel essai si invalide |
| Formalisation | `formalisation` | planning | `demande.json` (+ `regles_actuelles`, `modification`), leçons, skill | fichier `contraintes.json` + `sortie-formalisation` | Période et fériés **imposés**, règles de base ajoutées, `verifierContraintes` ; 1 relance (`resume`) si invalide |
| Génération | `generation` | planning | `demande.json`, `contraintes.json`, leçons, skill | fichier `planning.json` + `sortie-generation` (`ok` / `impossible`) | JSON Schema + **revérification complète** ; jusqu'à 3 relances |
| Relance | `relance` | planning | (session reprise) rapport d'erreurs dans le prompt | idem génération | idem |
| Leçon | `lecon` | léger | `demande.json` (champ `retour`), `planning.json` refusé | `sortie-lecon` (`titre`, `probleme`, `regle`, `markdown`) | JSON Schema ; texte d'origine réinjecté s'il manque |
| Correction du skill | `edition_skill` | léger | `fichier-actuel.md` (correction existante ou vide), `demande.json` | `sortie-edition-skill` (`contenu`, `resume`) | Seuls `corrections/*.md` sont acceptés ; rien n'est enregistré sans validation humaine (diff) |

### `demande.json` (extrait réel en mode factice)

```json
{
  "etape": "questions",
  "periode": { "libelle": "Vacances de Noël 2026-2027", "start": "2026-12-19", "end": "2027-01-03",
               "texte": "du samedi 19 décembre au dimanche 3 janvier inclus",
               "joursFeries": [{ "date": "2026-12-25", "nom": "Jour de Noël" }, { "date": "2027-01-01", "nom": "1er janvier" }] },
  "texteLibre": "Je veux réviser mes partiels et acheter les cadeaux.",
  "objectifs": [{ "id": "goal-revisions", "type": "reviser", "categorieSuggeree": "revision", "label": "Réviser",
                  "details": "maths", "dureeTotaleMinutes": 600, "nombreDeFois": null, "echeance": null }],
  "contraintes": [{ "type": "pas_avant_9h", "label": "Pas avant 9h", "debut": null, "fin": null }],
  "echanges": [], "regles_actuelles": null, "modification": null, "retour": null
}
```

### Exemple de questions (sortie de l'étape `questions`)

```json
{
  "ready": false,
  "intro": "Quelques questions pour bien caler ton planning :",
  "questions": [
    { "id": "q-feries", "texte": "Es-tu d'accord pour travailler les jours fériés (25/12, 01/01) ?",
      "raison": "Pour éviter de te placer des révisions un jour de fête.", "suggestions": ["Oui", "Non", "Peu importe"] },
    { "id": "q-cadeaux", "texte": "Les cadeaux doivent être achetés avant quelle date ?",
      "raison": "Pour caler les achats avec un peu de marge.", "suggestions": ["Avant le 23", "Avant le 24", "Peu importe"] },
    { "id": "q-fixes", "texte": "Tu as des rendez-vous ou des événements déjà fixés ? Quand ?",
      "raison": "Pour les placer en premier et organiser le reste autour.", "suggestions": ["Non, rien", "Oui"] }
  ]
}
```

Les réponses sont libres (« oui », « vers 10h », « le 24 au soir chez mes parents ») ; une question peut être passée. Au 2ᵉ tour, l'IA ne repose que l'essentiel ou répond `ready: true`. Les échanges sont stockés dans `plan_messages` et renvoyés à l'IA dans `demande.json` (`echanges`).

### Récapitulatif des règles

Après la formalisation, l'appli affiche chaque règle avec une phrase **générée par le code** (`decrireRegle`) — jamais par l'IA — et sa source :

| Phrase affichée | Règle |
|---|---|
| Rien avant 9h ni après 23h | `fenetre_journaliere { debut: "09:00", fin: "23:00" }` (toi) |
| Pas de révisions, projet… les jours fériés (25/12, 01/01) | `jours_feries { travailAutorise: false }` (défaut) |
| Réviser : 10 h au total | `volume_objectif { goalId, totalMinutes: 600 }` (toi) |
| Cadeaux : terminé avant le mercredi 23/12 à 19h00 | `echeance` (toi) |
| Chaque bloc de shopping dure au moins 1 h 30 | `duree_bloc` (défaut) |

L'utilisateur peut supprimer une règle, modifier les paramètres simples (heures, durées, nombres), ou **ajouter une règle en texte libre** (ce qui relance la formalisation avec `modification`). Les souhaits non vérifiables (`nonVerifiable`) sont listés à part : « À respecter au mieux, non vérifié automatiquement ».

## Cas `impossible`

Si les règles sont contradictoires (60 h de révisions en 5 jours avec 4 h maximum par jour), l'IA ne force pas : elle renvoie `statut: "impossible"`, une explication chiffrée et 1 à 3 assouplissements, chacun étant une liste d'opérations sur les règles :

```json
{ "label": "Passer à 20 h de révisions", "description": "Garde le maximum de 4 h par jour.",
  "operations": [{ "op": "modifier", "ruleId": "r-10", "paramsJson": "{\"goalId\":\"goal-revisions\",\"totalMinutes\":1200}" }] }
```

Le backend ne garde que les opérations **applicables** (règle existante, paramètres valides pour le type). Un clic applique l'assouplissement → nouvelle version des règles (`origine: assouplissement`) → nouvelle génération.

## Cas `erreur`

| Cause | Message affiché | Suite |
|---|---|---|
| Timeout (6 min génération, 90 s questions) | « Oups, l'IA n'a pas répondu à temps. On réessaie ? » | Bouton Réessayer (reprend l'étape en erreur) |
| Limite de l'abonnement ChatGPT | « L'IA a atteint sa limite d'utilisation, réessaie plus tard. » | Tracé à part (`limite_abonnement`) |
| Quota de l'appli (20/compte/jour, 50/jour) | « Tu as utilisé toutes tes actions IA d'aujourd'hui. Elles reviennent à minuit… » | Tracé (`quota`), ne compte pas dans le quota |
| 3 relances sans planning valide | « Après 3 essais, l'IA n'a pas réussi à respecter toutes tes règles (N problèmes restants)… » | Réessayer, ou assouplir une règle |
| Sortie invalide | « L'IA a répondu dans un format inattendu. On réessaie ? » | Un nouvel essai automatique d'abord |
| Redémarrage du serveur | « Le serveur a redémarré pendant que l'IA travaillait. On réessaie ? » | Réessayer |

Dans tous les cas, ce qui a été saisi est conservé.

## Refus et leçons

« Pas convaincu » ouvre un champ « Qu'est-ce qui ne va pas ? ». Un appel léger transforme le retour en **leçon Markdown** (titre, date, planning concerné, ce qui n'allait pas, règle à appliquer à l'avenir, texte d'origine mot pour mot). La leçon est active par défaut et sera copiée dans `lecons/` du dossier de travail de **toutes** les étapes suivantes (questions, formalisation, génération) de cet utilisateur. L'appli propose alors une nouvelle génération qui en tient compte.
