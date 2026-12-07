/** Saisie de l'utilisateur à l'étape « Envies » (partagée entre le front et l'API). */
import type { Categorie } from './index.ts';

export interface ObjectifPredefini { type: string; label: string; categorie: Categorie; emoji: string; exemple: string }
export interface ContraintePredefinie { type: string; label: string; emoji: string; avecDates?: boolean }

export const OBJECTIFS_PREDEFINIS: ObjectifPredefini[] = [
  { type: 'reviser', label: 'Réviser / préparer des examens', categorie: 'revision', emoji: '📚', exemple: 'Partiels de janvier : réseaux et maths' },
  { type: 'projet', label: 'Finir un projet', categorie: 'projet', emoji: '🛠️', exemple: 'Terminer le site web du projet tutoré' },
  { type: 'stage', label: 'Chercher un stage ou une alternance', categorie: 'stage', emoji: '💼', exemple: 'CV à jour et 10 candidatures' },
  { type: 'famille', label: 'Voir la famille', categorie: 'famille', emoji: '🏡', exemple: 'Quelques jours chez mes parents' },
  { type: 'amis', label: 'Voir les amis / sorties', categorie: 'amis', emoji: '🎉', exemple: 'Un ciné et une soirée jeux' },
  { type: 'cadeaux', label: 'Acheter des cadeaux', categorie: 'shopping', emoji: '🎁', exemple: 'Cadeaux pour 6 personnes' },
  { type: 'sport', label: 'Sport', categorie: 'sport', emoji: '🏃', exemple: '3 footings par semaine' },
  { type: 'repos', label: 'Repos / journée off', categorie: 'repos', emoji: '😴', exemple: 'Des grasses matinées' },
  { type: 'voyage', label: 'Voyage ou séjour', categorie: 'voyage', emoji: '✈️', exemple: 'Week-end à la mer' },
  { type: 'administratif', label: 'Démarches / rendez-vous', categorie: 'administratif', emoji: '🗂️', exemple: 'Renouveler mon passeport' },
  { type: 'job', label: 'Job ou travail rémunéré', categorie: 'job', emoji: '💶', exemple: 'Mes heures au magasin' },
  { type: 'loisir', label: 'Loisir / passion', categorie: 'loisir', emoji: '🎸', exemple: 'Lecture, musique, jeux' },
];

export const CONTRAINTES_PREDEFINIES: ContraintePredefinie[] = [
  { type: 'pas_avant_9h', label: 'Pas avant 9h', emoji: '⏰' },
  { type: 'rien_apres_22h', label: 'Rien après 22h', emoji: '🌙' },
  { type: 'pas_travail_feries', label: 'Je ne travaille pas les jours fériés', emoji: '🎌' },
  { type: 'weekends_libres', label: 'Week-ends libres', emoji: '🛋️' },
  { type: 'max_4h', label: 'Max 4h de travail par jour', emoji: '⌛' },
  { type: 'jour_off', label: 'Une journée off par semaine', emoji: '🌴' },
  { type: 'repas', label: 'Pauses repas protégées', emoji: '🍽️' },
  { type: 'absent', label: 'Je suis absent du … au …', emoji: '🧳', avecDates: true },
];

export interface ObjectifSaisi {
  id: string;
  type: string;
  label: string;
  details: string;
  dureeTotaleMinutes: number | null;
  nombreDeFois: number | null;
  echeance: string | null;
}

export interface ContrainteSaisie {
  id: string;
  type: string;
  label: string;
  debut: string | null;
  fin: string | null;
}

export interface Saisie {
  texteLibre: string;
  objectifs: ObjectifSaisi[];
  contraintes: ContrainteSaisie[];
}

export const SAISIE_VIDE: Saisie = { texteLibre: '', objectifs: [], contraintes: [] };

export const LIMITES = {
  texteLibre: 3000,
  details: 300,
  label: 80,
  objectifs: 15,
  contraintes: 20,
  reponse: 1000,
  retour: 2000,
  regleLibre: 500,
  editionSkill: 1000,
  fichierSkill: 60_000,
  lecon: 20_000,
} as const;
