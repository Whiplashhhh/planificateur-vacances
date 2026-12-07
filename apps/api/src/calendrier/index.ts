/**
 * Calendrier scolaire officiel (data.education.gouv.fr) et jours fériés (calendrier.api.gouv.fr).
 * Réponses mises en cache 7 jours en base ; fichier de secours embarqué si les API sont injoignables.
 */
import { DateTime } from 'luxon';
import type { Base } from '../db/index.ts';
import secours from './secours.json' with { type: 'json' };

export type Zone = 'A' | 'B' | 'C';
export type CodePeriode = 'toussaint' | 'noel' | 'hiver' | 'printemps' | 'ete';

export interface EnregistrementOfficiel {
  description: string;
  start_date: string;
  end_date: string;
  zones: string;
  annee_scolaire: string;
  population?: string | null;
}

export interface JourFerie { date: string; nom: string }

export interface PeriodeVacances {
  code: CodePeriode;
  libelle: string;
  anneeScolaire: string;
  zone: Zone;
  /** Premier jour de vacances (inclus). */
  debut: string;
  /** Dernier jour de vacances (inclus). */
  fin: string;
  /** Jour de reprise des cours. */
  reprise: string;
  texte: string;
  nbJours: number;
  joursFeries: JourFerie[];
  passee: boolean;
  enCours: boolean;
}

const ZONE_PARIS = 'Europe/Paris';
const TTL_JOURS = 7;

const LIBELLES: Record<CodePeriode, string> = {
  toussaint: 'Toussaint',
  noel: 'Noël',
  hiver: 'Hiver',
  printemps: 'Printemps',
  ete: 'Été',
};
export const ORDRE: CodePeriode[] = ['toussaint', 'noel', 'hiver', 'printemps', 'ete'];

export function codeDepuisDescription(description: string): CodePeriode | null {
  const d = description.toLowerCase();
  if (d.includes('toussaint')) return 'toussaint';
  if (d.includes('noël') || d.includes('noel')) return 'noel';
  if (d.includes('hiver')) return 'hiver';
  if (d.includes('printemps')) return 'printemps';
  if (d.includes('été') || d.includes('ete')) return 'ete';
  return null; // ponts (Ascension…) et autres : ignorés
}

/**
 * Règle de conversion (ADR-007) :
 * - `start_date` = minuit (heure de Paris) du premier jour de vacances → premier jour = date locale ;
 *   s'il tombe un vendredi (« après les cours »), le premier jour est le samedi ;
 * - `end_date` = minuit du jour de reprise → dernier jour inclus = reprise − 1 jour.
 */
export function convertirDates(startIso: string, endIso: string): { debut: string; fin: string; reprise: string } {
  let debut = DateTime.fromISO(startIso, { zone: ZONE_PARIS }).startOf('day');
  if (debut.weekday === 5) debut = debut.plus({ days: 1 });
  const reprise = DateTime.fromISO(endIso, { zone: ZONE_PARIS }).startOf('day');
  const fin = reprise.minus({ days: 1 });
  return { debut: debut.toISODate()!, fin: fin.toISODate()!, reprise: reprise.toISODate()! };
}

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export function dateLongue(iso: string): string {
  const d = DateTime.fromISO(iso, { zone: ZONE_PARIS });
  return `${JOURS[d.weekday - 1]} ${d.day === 1 ? '1er' : d.day} ${MOIS[d.month - 1]}`;
}

/** « du samedi 19 décembre au dimanche 3 janvier inclus » */
export function texteDates(debut: string, fin: string): string {
  return `du ${dateLongue(debut)} au ${dateLongue(fin)} inclus`;
}

export function nbJours(debut: string, fin: string): number {
  return Math.round(DateTime.fromISO(fin).diff(DateTime.fromISO(debut), 'days').days) + 1;
}

/** Année scolaire contenant une date : sept. 2026 → « 2026-2027 ». */
export function anneeScolaireDe(date: DateTime): string {
  const y = date.month >= 8 ? date.year : date.year - 1;
  return `${y}-${y + 1}`;
}

// ------------------------------------------------------------------ accès réseau + cache

type Recuperateur = (url: string) => Promise<unknown>;

const recupererParDefaut: Recuperateur = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

export class Calendrier {
  constructor(
    private db: Base,
    private options: { horsLigne?: boolean; recuperer?: Recuperateur; aujourdhui?: () => DateTime } = {},
  ) {}

  private aujourdhui(): DateTime {
    return (this.options.aujourdhui?.() ?? DateTime.now()).setZone(ZONE_PARIS);
  }

  private async enCache<T>(cle: string, charger: () => Promise<T>, secoursFn: () => T | null): Promise<T> {
    const ligne = await this.db.selectFrom('cache').selectAll().where('cle', '=', cle).executeTakeFirst();
    if (ligne && ligne.expire_le > new Date().toISOString()) return JSON.parse(ligne.valeur) as T;
    if (!this.options.horsLigne) {
      try {
        const valeur = await charger();
        const expire = new Date(Date.now() + TTL_JOURS * 86_400_000).toISOString();
        await this.db
          .insertInto('cache')
          .values({ cle, valeur: JSON.stringify(valeur), expire_le: expire })
          .onConflict((oc) => oc.column('cle').doUpdateSet({ valeur: JSON.stringify(valeur), expire_le: expire }))
          .execute();
        return valeur;
      } catch {
        /* on retombe sur le cache périmé ou le secours */
      }
    }
    if (ligne) return JSON.parse(ligne.valeur) as T;
    const s = secoursFn();
    if (s === null) throw new Error('Calendrier indisponible');
    return s;
  }

  async enregistrements(annee: string, zone: Zone): Promise<EnregistrementOfficiel[]> {
    const recuperer = this.options.recuperer ?? recupererParDefaut;
    return this.enCache(
      `calendrier:${annee}:${zone}`,
      async () => {
        const where = `annee_scolaire="${annee}" and zones="Zone ${zone}"`;
        const url = `https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records?where=${encodeURIComponent(where)}&limit=100&select=description,start_date,end_date,zones,annee_scolaire,population`;
        const data = (await recuperer(url)) as { results?: EnregistrementOfficiel[] };
        if (!Array.isArray(data.results) || !data.results.length) throw new Error('Réponse vide');
        return data.results;
      },
      () => {
        const r = secours.calendrier.filter((e) => e.annee_scolaire === annee && e.zones === `Zone ${zone}`);
        return r.length ? r : null;
      },
    );
  }

  async joursFeriesAnnee(annee: number): Promise<JourFerie[]> {
    const recuperer = this.options.recuperer ?? recupererParDefaut;
    const brut = await this.enCache(
      `feries:${annee}`,
      async () => (await recuperer(`https://calendrier.api.gouv.fr/jours-feries/metropole/${annee}.json`)) as Record<string, string>,
      () => (secours.joursFeries as Record<string, Record<string, string>>)[String(annee)] ?? {},
    );
    return Object.entries(brut).map(([date, nom]) => ({ date, nom })).sort((a, b) => a.date.localeCompare(b.date));
  }

  async joursFeriesEntre(debut: string, fin: string): Promise<JourFerie[]> {
    const a = Number(debut.slice(0, 4));
    const b = Number(fin.slice(0, 4));
    const out: JourFerie[] = [];
    for (let y = a; y <= b; y++) out.push(...(await this.joursFeriesAnnee(y)));
    return out.filter((j) => j.date >= debut && j.date <= fin);
  }

  anneesProposees(): string[] {
    const ici = this.aujourdhui();
    const courante = anneeScolaireDe(ici);
    const y = Number(courante.slice(0, 4));
    return [courante, `${y + 1}-${y + 2}`];
  }

  async periodes(annee: string, zone: Zone): Promise<PeriodeVacances[]> {
    const brut = await this.enregistrements(annee, zone);
    const parCode = new Map<CodePeriode, EnregistrementOfficiel>();
    for (const e of brut) {
      const code = codeDepuisDescription(e.description);
      if (!code) continue;
      const pop = e.population ?? '-';
      const existant = parCode.get(code);
      // On préfère la population « élèves » (ou « - ») à « enseignants ».
      if (!existant || (existant.population === 'Enseignants' && pop !== 'Enseignants')) parCode.set(code, e);
    }
    const auj = this.aujourdhui().toISODate()!;
    const out: PeriodeVacances[] = [];
    for (const code of ORDRE) {
      const e = parCode.get(code);
      if (!e) continue;
      const { debut, fin, reprise } = convertirDates(e.start_date, e.end_date);
      out.push({
        code,
        libelle: LIBELLES[code],
        anneeScolaire: annee,
        zone,
        debut,
        fin,
        reprise,
        texte: texteDates(debut, fin),
        nbJours: nbJours(debut, fin),
        joursFeries: await this.joursFeriesEntre(debut, fin),
        passee: fin < auj,
        enCours: debut <= auj && auj <= fin,
      });
    }
    return out;
  }
}
