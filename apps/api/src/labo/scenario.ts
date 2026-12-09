/**
 * Mini-scénario du labo : 4 jours (dont Noël), 11 règles serrées. La solution existe mais laisse peu de marge
 * (8 h de révisions, 3 h par jour au plus, pas de travail le 25, absent le 26 après-midi, pause après 2 h) :
 * sans sa méthode ni sa boucle de vérification, l'IA se trompe vite. Formalisation déjà faite : on teste la génération.
 */
import type { Contraintes } from '@pv/schemas';

export const SCENARIO_CONTRAINTES: Contraintes = {
  "schemaVersion": 1,
  "timezone": "Europe/Paris",
  "period": {
    "start": "2026-12-24",
    "end": "2026-12-27"
  },
  "joursFeries": [
    {
      "date": "2026-12-25",
      "nom": "Jour de Noël"
    }
  ],
  "goals": [
    {
      "id": "goal-revisions",
      "label": "Révisions de maths",
      "category": "revision"
    },
    {
      "id": "goal-footing",
      "label": "Footing",
      "category": "sport"
    }
  ],
  "regles": [
    {
      "id": "r-periode",
      "type": "periode",
      "params": {},
      "severity": "bloquant",
      "source": "defaut",
      "label": "Dans les vacances"
    },
    {
      "id": "r-chevauchement",
      "type": "pas_de_chevauchement",
      "params": {},
      "severity": "bloquant",
      "source": "defaut",
      "label": "Pas de chevauchement"
    },
    {
      "id": "r-lever",
      "type": "fenetre_journaliere",
      "params": {
        "debut": "09:30",
        "fin": "23:30"
      },
      "severity": "bloquant",
      "source": "utilisateur",
      "label": "Pas avant 9h30"
    },
    {
      "id": "r-rev-volume",
      "type": "volume_objectif",
      "params": {
        "goalId": "goal-revisions",
        "totalMinutes": 480
      },
      "severity": "bloquant",
      "source": "utilisateur",
      "label": "8 h de révisions"
    },
    {
      "id": "r-rev-max",
      "type": "max_par_jour",
      "params": {
        "categories": [
          "revision"
        ],
        "minutes": 180
      },
      "severity": "bloquant",
      "source": "utilisateur",
      "label": "3 h de révisions par jour au plus"
    },
    {
      "id": "r-rev-blocs",
      "type": "duree_bloc",
      "params": {
        "categorie": "revision",
        "min": 45,
        "max": 180
      },
      "severity": "bloquant",
      "source": "defaut",
      "label": "Blocs de révision de 45 min à 3 h"
    },
    {
      "id": "r-pauses",
      "type": "pause_apres_travail",
      "params": {
        "maxContinuMinutes": 120,
        "pauseMinutes": 15
      },
      "severity": "bloquant",
      "source": "defaut",
      "label": "Pause après 2 h de travail"
    },
    {
      "id": "r-feries",
      "type": "jours_feries",
      "params": {
        "travailAutorise": false
      },
      "severity": "bloquant",
      "source": "defaut",
      "label": "Pas de travail à Noël"
    },
    {
      "id": "r-reveillon",
      "type": "evenement_fixe",
      "params": {
        "titre": "Réveillon chez mes parents",
        "start": "2026-12-24T19:00:00+01:00",
        "end": "2026-12-24T23:30:00+01:00",
        "categorie": "famille",
        "lieu": "Chez mes parents"
      },
      "severity": "bloquant",
      "source": "utilisateur",
      "label": "Réveillon le 24 au soir"
    },
    {
      "id": "r-absent",
      "type": "indisponibilite",
      "params": {
        "start": "2026-12-26T12:00:00+01:00",
        "end": "2026-12-26T20:00:00+01:00",
        "motif": "Repas chez mes grands-parents"
      },
      "severity": "bloquant",
      "source": "utilisateur",
      "label": "Chez les grands-parents le 26 après-midi"
    },
    {
      "id": "r-footing",
      "type": "volume_objectif",
      "params": {
        "goalId": "goal-footing",
        "occurrences": 2
      },
      "severity": "bloquant",
      "source": "utilisateur",
      "label": "2 footings"
    }
  ],
  "nonVerifiable": [
    {
      "texte": "Les maths plutôt le matin, quand je suis en forme."
    }
  ]
};

export const SCENARIO_DEMANDE = {
  "etape": "generation",
  "periode": {
    "libelle": "Mini-vacances de Noël (labo)",
    "start": "2026-12-24",
    "end": "2026-12-27",
    "texte": "du jeudi 24 au dimanche 27 décembre inclus",
    "joursFeries": [
      {
        "date": "2026-12-25",
        "nom": "Jour de Noël"
      }
    ]
  },
  "texteLibre": "Je dois réviser 8 h de maths, pas plus de 3 h par jour, et je veux aller courir deux fois. Réveillon chez mes parents le 24 à 19h, repas chez mes grands-parents le 26 de midi à 20h. Je ne me lève pas avant 9h30.",
  "objectifs": [
    {
      "id": "goal-revisions",
      "type": "reviser",
      "categorieSuggeree": "revision",
      "label": "Réviser / préparer des examens",
      "details": "Maths",
      "dureeTotaleMinutes": 480,
      "nombreDeFois": null,
      "echeance": null
    },
    {
      "id": "goal-footing",
      "type": "sport",
      "categorieSuggeree": "sport",
      "label": "Faire du sport",
      "details": "Footing",
      "dureeTotaleMinutes": null,
      "nombreDeFois": 2,
      "echeance": null
    }
  ],
  "contraintes": [
    {
      "type": "pas_avant",
      "label": "Pas avant 9h30",
      "debut": "09:30",
      "fin": null
    }
  ],
  "echanges": [],
  "regles_actuelles": null,
  "modification": null,
  "retour": null
};
