import { DateTime } from 'luxon';
import type { Base } from './db/index.ts';
import type { Config } from './config.ts';

const ZONE = 'Europe/Paris';

export function jourParis(d: Date = new Date()): string {
  return DateTime.fromJSDate(d).setZone(ZONE).toISODate()!;
}

/** Prochaine remise à zéro : minuit, heure de Paris. */
export function prochaineRemiseAZero(d: Date = new Date()): string {
  return DateTime.fromJSDate(d).setZone(ZONE).startOf('day').plus({ days: 1 }).toISO()!;
}

export interface ReglagesQuotas {
  quotaUtilisateur: number;
  quotaGlobal: number;
  maxSimultaneGlobal: number;
  maxSimultaneUtilisateur: number;
}

export async function lireReglages(db: Base, config: Config): Promise<ReglagesQuotas> {
  const lignes = await db.selectFrom('settings').selectAll().execute();
  const s = new Map(lignes.map((l) => [l.cle, Number(l.valeur)]));
  const v = (cle: string, defaut: number) => (Number.isFinite(s.get(cle)) && s.get(cle)! > 0 ? s.get(cle)! : defaut);
  return {
    quotaUtilisateur: v('quota_utilisateur', config.QUOTA_USER_DAILY),
    quotaGlobal: v('quota_global', config.QUOTA_GLOBAL_DAILY),
    maxSimultaneGlobal: v('max_simultane_global', config.MAX_CONCURRENT_GLOBAL),
    maxSimultaneUtilisateur: v('max_simultane_utilisateur', config.MAX_CONCURRENT_USER),
  };
}

export async function ecrireReglages(db: Base, r: Partial<ReglagesQuotas>): Promise<void> {
  const map: Record<string, number | undefined> = {
    quota_utilisateur: r.quotaUtilisateur,
    quota_global: r.quotaGlobal,
    max_simultane_global: r.maxSimultaneGlobal,
    max_simultane_utilisateur: r.maxSimultaneUtilisateur,
  };
  for (const [cle, val] of Object.entries(map)) {
    if (val === undefined) continue;
    await db
      .insertInto('settings')
      .values({ cle, valeur: String(val) })
      .onConflict((oc) => oc.column('cle').doUpdateSet({ valeur: String(val) }))
      .execute();
  }
}

/** Toutes les exécutions comptent (y compris relances, échecs et timeouts), sauf celles refusées pour quota. */
async function compter(db: Base, jour: string, userId?: number): Promise<number> {
  let q = db.selectFrom('ai_calls').select((eb) => eb.fn.countAll<number>().as('n')).where('jour', '=', jour).where('statut', '!=', 'quota');
  if (userId !== undefined) q = q.where('user_id', '=', userId);
  const r = await q.executeTakeFirst();
  return Number(r?.n ?? 0);
}

export interface EtatQuota {
  utilises: number;
  restants: number;
  limite: number;
  restantsGlobal: number;
  remiseAZero: string;
}

export async function etatQuota(db: Base, config: Config, userId: number): Promise<EtatQuota> {
  const r = await lireReglages(db, config);
  const jour = jourParis();
  const utilises = await compter(db, jour, userId);
  const global = await compter(db, jour);
  const restantsGlobal = Math.max(0, r.quotaGlobal - global);
  return {
    utilises,
    limite: r.quotaUtilisateur,
    restants: Math.max(0, Math.min(r.quotaUtilisateur - utilises, restantsGlobal)),
    restantsGlobal,
    remiseAZero: prochaineRemiseAZero(),
  };
}

export class QuotaDepasse extends Error {
  constructor(public portee: 'utilisateur' | 'global', public remiseAZero: string) {
    super(portee === 'utilisateur' ? 'Quota quotidien atteint' : 'Quota global atteint');
  }
}

export async function verifierQuota(db: Base, config: Config, userId: number): Promise<void> {
  const e = await etatQuota(db, config, userId);
  const r = await lireReglages(db, config);
  if (e.utilises >= r.quotaUtilisateur) throw new QuotaDepasse('utilisateur', e.remiseAZero);
  if (e.restantsGlobal <= 0) throw new QuotaDepasse('global', e.remiseAZero);
}
