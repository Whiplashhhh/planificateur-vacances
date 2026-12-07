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

export * from './types.ts';
import { TYPES_REGLES, type Contraintes, type Planning, type Rapport, type SortieEditionSkill, type SortieFormalisation, type SortieGeneration, type SortieLecon, type SortieQuestions } from './types.ts';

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
