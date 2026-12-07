import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsImport from 'ajv-formats';
import planningSchema from '../schemas/planning.schema.json' with { type: 'json' };
import contraintesSchema from '../schemas/contraintes.schema.json' with { type: 'json' };
import rapportSchema from '../schemas/rapport.schema.json' with { type: 'json' };
import sortieQuestionsSchema from '../schemas/sortie-questions.schema.json' with { type: 'json' };
import sortieFormalisationSchema from '../schemas/sortie-formalisation.schema.json' with { type: 'json' };
import sortieGenerationSchema from '../schemas/sortie-generation.schema.json' with { type: 'json' };
import sortieLeconSchema from '../schemas/sortie-lecon.schema.json' with { type: 'json' };
import sortieEditionSkillSchema from '../schemas/sortie-edition-skill.schema.json' with { type: 'json' };

export {
  planningSchema,
  contraintesSchema,
  rapportSchema,
  sortieQuestionsSchema,
  sortieFormalisationSchema,
  sortieGenerationSchema,
  sortieLeconSchema,
  sortieEditionSkillSchema,
};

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

// ---------------------------------------------------------------- Validation

const addFormats = addFormatsImport as unknown as (ajv: Ajv2020) => Ajv2020;
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
ajv.addSchema(planningSchema);
ajv.addSchema(contraintesSchema);
ajv.addSchema(rapportSchema);

function compile<T>(schema: object): ValidateFunction<T> {
  const id = (schema as { $id?: string }).$id;
  return (id ? ajv.getSchema(id) : ajv.compile(schema)) as ValidateFunction<T>;
}

export interface ResultatValidation<T> { ok: true; value: T }
export interface EchecValidation { ok: false; errors: string[] }

/** Traduit les erreurs Ajv en phrases courtes (chemin + message). */
export function formaterErreurs(errors: ErrorObject[] | null | undefined): string[] {
  if (!errors) return [];
  const out = errors
    .filter((e) => e.keyword !== 'if')
    .map((e) => {
      const chemin = e.instancePath || '(racine)';
      if (e.keyword === 'additionalProperties') {
        return `${chemin} : propriété inattendue « ${(e.params as { additionalProperty: string }).additionalProperty} »`;
      }
      if (e.keyword === 'enum') {
        return `${chemin} : valeur non autorisée (attendu : ${(e.params as { allowedValues: unknown[] }).allowedValues.join(', ')})`;
      }
      return `${chemin} : ${e.message ?? 'invalide'}`;
    });
  return [...new Set(out)].slice(0, 30);
}

function validateur<T>(schema: object) {
  const fn = compile<T>(schema);
  return (data: unknown): ResultatValidation<T> | EchecValidation =>
    fn(data) ? { ok: true, value: data as T } : { ok: false, errors: formaterErreurs(fn.errors) };
}

export const validerPlanning = validateur<Planning>(planningSchema);
export const validerContraintes = validateur<Contraintes>(contraintesSchema);
export const validerRapport = validateur<Rapport>(rapportSchema);
export const validerSortieQuestions = validateur<SortieQuestions>(sortieQuestionsSchema);
export const validerSortieFormalisation = validateur<SortieFormalisation>(sortieFormalisationSchema);
export const validerSortieGeneration = validateur<SortieGeneration>(sortieGenerationSchema);
export const validerSortieLecon = validateur<SortieLecon>(sortieLeconSchema);
export const validerSortieEditionSkill = validateur<SortieEditionSkill>(sortieEditionSkillSchema);

const paramsValidators = new Map<string, ValidateFunction>();
/** Valide les paramètres d'une règle selon son type (ensemble fermé). */
export function validerParams(type: string, params: unknown): string[] | null {
  if (!(TYPES_REGLES as readonly string[]).includes(type)) return [`type de règle inconnu « ${type} »`];
  let fn = paramsValidators.get(type);
  if (!fn) {
    fn = ajv.getSchema(`${contraintesSchema.$id}#/$defs/params_${type}`)!;
    paramsValidators.set(type, fn);
  }
  return fn(params) ? null : formaterErreurs(fn.errors);
}
