/** Types et constantes partagés, sans dépendance à Ajv (utilisables côté navigateur sous CSP stricte). */
// ---------------------------------------------------------------- Types

export const CATEGORIES = [
  'revision', 'projet', 'stage', 'famille', 'amis', 'shopping', 'sport',
  'repos', 'voyage', 'administratif', 'job', 'loisir', 'repas', 'autre',
] as const;
export type Categorie = (typeof CATEGORIES)[number];

/** Catégories considérées comme du « travail » par défaut. */
export const CATEGORIES_TRAVAIL: Categorie[] = ['revision', 'projet', 'stage', 'job', 'administratif'];

export const TYPES_REGLES = [
  'periode', 'pas_de_chevauchement', 'fenetre_journaliere', 'fenetre_categorie', 'duree_bloc',
  'jours_feries', 'volume_objectif', 'max_par_jour', 'echeance', 'evenement_fixe',
  'indisponibilite', 'pause_apres_travail', 'repas_proteges', 'jours_off', 'trajet_entre_lieux',
] as const;
export type TypeRegle = (typeof TYPES_REGLES)[number];

export const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'] as const;
export type Jour = (typeof JOURS)[number];

export interface Periode { start: string; end: string }

export interface Evenement {
  id: string;
  title: string;
  category: Categorie;
  goalId?: string | null;
  start: string;
  end: string;
  location?: string | null;
  fixed?: boolean;
  notes?: string | null;
}

export interface Planning {
  schemaVersion: 1;
  timezone: 'Europe/Paris';
  period: Periode;
  events: Evenement[];
  assumptions: string[];
  summary: string;
}

export interface ParamsParType {
  periode: Record<string, never>;
  pas_de_chevauchement: Record<string, never>;
  fenetre_journaliere: { debut: string; fin: string; categories?: Categorie[]; saufCategories?: Categorie[] };
  fenetre_categorie: { categorie: Categorie; debut: string; fin: string; joursInterdits?: Jour[] };
  duree_bloc: { categorie: Categorie; min?: number; max?: number };
  jours_feries: { travailAutorise: boolean; categoriesTravail?: Categorie[] };
  volume_objectif: { goalId: string; totalMinutes?: number; occurrences?: number };
  max_par_jour: { categories: Categorie[]; minutes: number };
  echeance: { goalId: string; avant: string };
  evenement_fixe: { titre: string; start: string; end: string; categorie?: Categorie; lieu?: string | null };
  indisponibilite: { start: string; end: string; motif?: string; saufCategories?: Categorie[] };
  pause_apres_travail: { maxContinuMinutes: number; pauseMinutes: number; categories?: Categorie[] };
  repas_proteges: { creneaux: [string, string][]; saufCategories?: Categorie[]; minutesLibres?: number };
  jours_off: { minParSemaine: number; categoriesTravail?: Categorie[] };
  trajet_entre_lieux: { minutes: number };
}

export type Severite = 'bloquant' | 'conseil';
export type SourceRegle = 'defaut' | 'utilisateur' | 'retour';

export type Regle = {
  [T in TypeRegle]: {
    id: string;
    type: T;
    params: ParamsParType[T];
    severity: Severite;
    source: SourceRegle;
    label: string;
  };
}[TypeRegle];

export type RegleDe<T extends TypeRegle> = Extract<Regle, { type: T }>;

export interface Objectif { id: string; label: string; category: Categorie }
export interface JourFerie { date: string; nom: string }

export interface Contraintes {
  schemaVersion: 1;
  timezone: 'Europe/Paris';
  period: Periode;
  joursFeries: JourFerie[];
  goals: Objectif[];
  regles: Regle[];
  nonVerifiable: { texte: string }[];
}

export interface Probleme { ruleId: string; code: string; message: string; eventIds: string[] }
export interface Couverture {
  goalId: string;
  label: string;
  planned: number;
  target: number | null;
  unit: 'minutes' | 'occurrences';
  echeance: string | null;
  ok: boolean;
}
export interface Rapport {
  ok: boolean;
  checkedRules: number;
  errors: Probleme[];
  warnings: Probleme[];
  coverage: Couverture[];
}

// Sorties structurées de Codex
export interface SortieQuestions {
  ready: boolean;
  intro: string;
  questions: { id: string; texte: string; raison: string; suggestions: string[] }[];
}
export interface SortieFormalisation { statut: 'ok' | 'echec'; resume: string; hypotheses: string[] }
export interface OperationAssouplissement { op: 'modifier' | 'supprimer'; ruleId: string; paramsJson: string | null }
export interface Assouplissement { label: string; description: string; operations: OperationAssouplissement[] }
export interface SortieGeneration {
  statut: 'ok' | 'impossible';
  resume: string;
  explication: string;
  assouplissements: Assouplissement[];
}
export interface SortieLecon { titre: string; probleme: string; regle: string; markdown: string }
export interface SortieEditionSkill { contenu: string; resume: string }

