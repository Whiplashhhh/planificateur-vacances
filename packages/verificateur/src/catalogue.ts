/**
 * Catalogue des contrôles faits par `scripts/verify` : chaque code qu'il peut renvoyer, d'où il vient
 * et ce qu'il signifie. Sert à la documentation des outils dans l'appli (onglet Skill & retours).
 * Module pur, sans Ajv : importable par le front (`@pv/verificateur/catalogue`).
 * Un test vérifie que tout code présent dans le code source du vérificateur figure ici.
 */
import type { TypeRegle } from '@pv/schemas/types';

export type FamilleControle = 'fichier' | 'structure' | 'regle' | 'conseil';

export interface Controle {
  code: string;
  famille: FamilleControle;
  /** Type de règle qui déclenche ce contrôle (pour la famille « regle »). */
  regle?: TypeRegle;
  /** Bloquant : fait échouer la vérification (`ok: false`). Sinon simple avertissement. */
  bloquant: boolean;
  explication: string;
}

export const FAMILLES: Record<FamilleControle, { titre: string; texte: string }> = {
  fichier: { titre: 'Lecture des fichiers', texte: 'Avant tout : les fichiers existent-ils et sont-ils du JSON valide ?' },
  structure: { titre: 'Structure', texte: 'Le planning et les règles respectent-ils leur format (JSON Schema), les identifiants sont-ils uniques, les horaires lisibles et au bon fuseau ?' },
  regle: { titre: 'Règles', texte: 'Un contrôle par type de règle de contraintes.json (liste fermée de 15 types).' },
  conseil: { titre: 'Conseils', texte: 'Avertissements non bloquants : ils signalent un planning moins agréable sans le rendre faux.' },
};

export const CONTROLES: Controle[] = [
  // Fichiers
  { code: 'VERIFICATEUR_ABSENT', famille: 'fichier', bloquant: true, explication: 'Le script ne trouve pas le vérificateur (verify.mjs). Problème d\'installation, pas de planning.' },
  { code: 'FICHIER_ILLISIBLE', famille: 'fichier', bloquant: true, explication: 'Un fichier passé en argument est introuvable ou n\'est pas du JSON valide.' },
  // Structure
  { code: 'SCHEMA_INVALIDE', famille: 'structure', bloquant: true, explication: 'planning.json ne respecte pas son JSON Schema (champ manquant, catégorie inconnue…).' },
  { code: 'CONTRAINTES_INVALIDES', famille: 'structure', bloquant: true, explication: 'contraintes.json ne respecte pas son JSON Schema.' },
  { code: 'TYPE_INCONNU', famille: 'structure', bloquant: true, explication: 'Une règle utilise un type hors de la liste fermée : l\'IA ne peut pas inventer de règle.' },
  { code: 'PARAMS_INVALIDES', famille: 'structure', bloquant: true, explication: 'Les paramètres d\'une règle ne correspondent pas à son type (heure illisible, durée négative…).' },
  { code: 'ID_DUPLIQUE', famille: 'structure', bloquant: true, explication: 'Deux règles ou deux événements portent le même identifiant.' },
  { code: 'OBJECTIF_INCONNU', famille: 'structure', bloquant: true, explication: 'Une règle vise un objectif absent de la liste goals (simple avertissement s\'il s\'agit d\'un événement).' },
  { code: 'PERIODE_DIFFERENTE', famille: 'structure', bloquant: true, explication: 'La période du planning n\'est pas celle des règles validées.' },
  { code: 'HORAIRE_INVALIDE', famille: 'structure', bloquant: true, explication: 'Un événement a un début ou une fin illisible.' },
  { code: 'FIN_AVANT_DEBUT', famille: 'structure', bloquant: true, explication: 'Un événement finit avant d\'avoir commencé.' },
  { code: 'DECALAGE_HORAIRE', famille: 'structure', bloquant: true, explication: 'Le décalage n\'est pas celui de Paris à cette date (+01:00 en hiver, +02:00 en été).' },
  { code: 'FIXE_NON_DECLARE', famille: 'structure', bloquant: true, explication: 'Un événement est marqué fixed: true sans correspondre à un événement fixe des règles.' },
  // Règles
  { code: 'HORS_PERIODE', famille: 'regle', regle: 'periode', bloquant: true, explication: 'Un événement déborde de la période de vacances.' },
  { code: 'CHEVAUCHEMENT', famille: 'regle', regle: 'pas_de_chevauchement', bloquant: true, explication: 'Deux événements se recouvrent.' },
  { code: 'HORS_FENETRE', famille: 'regle', regle: 'fenetre_journaliere', bloquant: true, explication: 'Un événement commence trop tôt ou finit trop tard dans la journée.' },
  { code: 'HORS_FENETRE_CATEGORIE', famille: 'regle', regle: 'fenetre_categorie', bloquant: true, explication: 'Une activité est hors de la plage horaire prévue pour sa catégorie (ex. révisions après 18h).' },
  { code: 'JOUR_INTERDIT', famille: 'regle', regle: 'fenetre_categorie', bloquant: true, explication: 'Une activité tombe un jour où sa catégorie est interdite.' },
  { code: 'BLOC_TROP_COURT', famille: 'regle', regle: 'duree_bloc', bloquant: true, explication: 'Un bloc est plus court que la durée minimale de sa catégorie.' },
  { code: 'BLOC_TROP_LONG', famille: 'regle', regle: 'duree_bloc', bloquant: true, explication: 'Un bloc est plus long que la durée maximale de sa catégorie.' },
  { code: 'TRAVAIL_JOUR_FERIE', famille: 'regle', regle: 'jours_feries', bloquant: true, explication: 'Du travail (révisions, projet, stage, job…) est placé un jour férié.' },
  { code: 'VOLUME_INSUFFISANT', famille: 'regle', regle: 'volume_objectif', bloquant: true, explication: 'Le total d\'heures d\'un objectif n\'est pas atteint.' },
  { code: 'VOLUME_EXCESSIF', famille: 'regle', regle: 'volume_objectif', bloquant: false, explication: 'Un objectif a nettement plus d\'heures que demandé (jamais bloquant).' },
  { code: 'OCCURRENCES_INSUFFISANTES', famille: 'regle', regle: 'volume_objectif', bloquant: true, explication: 'Un objectif n\'apparaît pas assez de fois (ex. « 2 sorties »).' },
  { code: 'MAX_JOUR_DEPASSE', famille: 'regle', regle: 'max_par_jour', bloquant: true, explication: 'Trop d\'heures d\'une catégorie le même jour.' },
  { code: 'ECHEANCE_DEPASSEE', famille: 'regle', regle: 'echeance', bloquant: true, explication: 'Une activité est placée après sa date limite.' },
  { code: 'ECHEANCE_SANS_EVENEMENT', famille: 'regle', regle: 'echeance', bloquant: true, explication: 'Un objectif avec échéance n\'a aucun événement.' },
  { code: 'EVENEMENT_FIXE_MANQUANT', famille: 'regle', regle: 'evenement_fixe', bloquant: true, explication: 'Un rendez-vous fixé par l\'utilisateur a disparu du planning.' },
  { code: 'EVENEMENT_FIXE_MODIFIE', famille: 'regle', regle: 'evenement_fixe', bloquant: true, explication: 'Un rendez-vous fixé a été déplacé ou raccourci.' },
  { code: 'PENDANT_INDISPONIBILITE', famille: 'regle', regle: 'indisponibilite', bloquant: true, explication: 'Une activité est placée pendant une absence déclarée.' },
  { code: 'PAUSE_MANQUANTE', famille: 'regle', regle: 'pause_apres_travail', bloquant: true, explication: 'Deux blocs de travail s\'enchaînent sans la pause demandée.' },
  { code: 'REPAS_NON_PROTEGE', famille: 'regle', regle: 'repas_proteges', bloquant: true, explication: 'Il ne reste pas le temps prévu pour un repas dans sa plage horaire.' },
  { code: 'JOURS_OFF_INSUFFISANTS', famille: 'regle', regle: 'jours_off', bloquant: true, explication: 'Une semaine n\'a pas assez de journées sans travail.' },
  { code: 'TRAJET_INSUFFISANT', famille: 'regle', regle: 'trajet_entre_lieux', bloquant: true, explication: 'Deux activités dans des lieux différents sans le temps de trajet prévu.' },
  // Conseils
  { code: 'JOURNEE_CHARGEE', famille: 'conseil', bloquant: false, explication: 'Une journée cumule beaucoup d\'activités prenantes.' },
  { code: 'OBJECTIF_NON_PLANIFIE', famille: 'conseil', bloquant: false, explication: 'Un objectif n\'a aucun événement (sans règle de volume qui l\'exigerait).' },
];

/** Codes de sortie du script. */
export const CODES_SORTIE = [
  { code: 0, sens: 'Tout est bon (« ok »: true).' },
  { code: 1, sens: 'Des erreurs à corriger (ou fichier illisible).' },
  { code: 2, sens: 'Mauvaise utilisation, ou vérificateur introuvable.' },
] as const;
