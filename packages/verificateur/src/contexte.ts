import type { DateTime } from 'luxon';
import type { Categorie, Contraintes, Evenement, Planning, Probleme, Regle } from '@pv/schemas/types';
import { CATEGORIES_TRAVAIL } from '@pv/schemas/types';
import { debutJour, lireInstant, segmenter, type Segment } from './temps.ts';

export interface EvenementLu {
  ev: Evenement;
  debut: DateTime;
  fin: DateTime;
  /** Durée réelle en minutes. */
  duree: number;
  segments: Segment[];
  /** Événement fixe déclaré par une règle evenement_fixe (exempté des règles de rythme). */
  fixeDeclare: boolean;
}

export interface Contexte {
  planning: Planning;
  contraintes: Contraintes;
  /** Événements lisibles (horaires valides et fin > début), triés par début. */
  evenements: EvenementLu[];
  joursFeries: Map<string, string>;
  /** Bornes de la période : [debut, fin[ en heure de Paris. */
  debutPeriode: DateTime;
  finPeriode: DateTime;
  labelObjectif(goalId: string | null | undefined): string;
}

export type Verificateur<R extends Regle = Regle> = (ctx: Contexte, regle: R) => Probleme[];

export function construireContexte(planning: Planning, contraintes: Contraintes, fixes: Set<string>): Contexte {
  const evenements: EvenementLu[] = [];
  for (const ev of planning.events) {
    const debut = lireInstant(ev.start);
    const fin = lireInstant(ev.end);
    if (!debut || !fin || +fin <= +debut) continue;
    evenements.push({
      ev,
      debut,
      fin,
      duree: Math.round((+fin - +debut) / 60000),
      segments: segmenter(debut, fin),
      fixeDeclare: fixes.has(ev.id),
    });
  }
  evenements.sort((a, b) => +a.debut - +b.debut || +a.fin - +b.fin);
  const objectifs = new Map(contraintes.goals.map((g) => [g.id, g.label]));
  return {
    planning,
    contraintes,
    evenements,
    joursFeries: new Map(contraintes.joursFeries.map((j) => [j.date, j.nom])),
    debutPeriode: debutJour(contraintes.period.start),
    finPeriode: debutJour(contraintes.period.end).plus({ days: 1 }),
    labelObjectif: (id) => (id && objectifs.get(id)) || id || 'objectif inconnu',
  };
}

export function probleme(regle: Regle | string, code: string, message: string, eventIds: string[] = []): Probleme {
  return { ruleId: typeof regle === 'string' ? regle : regle.id, code, message, eventIds };
}

export function titre(e: EvenementLu): string {
  return `« ${e.ev.title} »`;
}

export function dansCategories(cat: Categorie, liste: Categorie[] | undefined, defaut: Categorie[] = CATEGORIES_TRAVAIL): boolean {
  return (liste && liste.length ? liste : defaut).includes(cat);
}

/** Normalise un texte pour comparer des titres ou des lieux (casse, accents, espaces). */
export function normaliser(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
