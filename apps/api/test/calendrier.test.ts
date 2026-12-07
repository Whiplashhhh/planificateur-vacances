import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { Calendrier, codeDepuisDescription, convertirDates, nbJours, texteDates, anneeScolaireDe } from '../src/calendrier/index.ts';
import { migrer, ouvrirBase } from '../src/db/index.ts';
import { TRANSITIONS, transitionPossible, verifierTransition, TransitionInterdite } from '../src/plans/etats.ts';

describe('conversion des dates officielles (ADR-007)', () => {
  it('Noël 2026 zone B : samedi 19/12 → dimanche 03/01 inclus, reprise lundi 04/01', () => {
    expect(convertirDates('2026-12-18T23:00:00+00:00', '2027-01-03T23:00:00+00:00')).toEqual({ debut: '2026-12-19', fin: '2027-01-03', reprise: '2027-01-04' });
    expect(texteDates('2026-12-19', '2027-01-03')).toBe('du samedi 19 décembre au dimanche 3 janvier inclus');
    expect(nbJours('2026-12-19', '2027-01-03')).toBe(16);
  });
  it('Toussaint 2026 : passage à l\'heure d\'hiver pendant les vacances', () => {
    expect(convertirDates('2026-10-16T22:00:00+00:00', '2026-11-01T23:00:00+00:00')).toEqual({ debut: '2026-10-17', fin: '2026-11-01', reprise: '2026-11-02' });
    expect(texteDates('2026-10-17', '2026-11-01')).toBe('du samedi 17 octobre au dimanche 1er novembre inclus');
  });
  it('début un vendredi (« après les cours ») → décalé au samedi', () => {
    expect(convertirDates('2026-02-12T23:00:00+00:00', '2026-03-01T23:00:00+00:00').debut).toBe('2026-02-14');
  });
  it('libellés officiels → codes ; les ponts sont ignorés', () => {
    expect(['Vacances de la Toussaint', 'Vacances de Noël', "Vacances d'Hiver", 'Vacances de Printemps', "Vacances d'Été", "Pont de l'Ascension"].map(codeDepuisDescription))
      .toEqual(['toussaint', 'noel', 'hiver', 'printemps', 'ete', null]);
  });
  it('année scolaire', () => {
    expect(anneeScolaireDe(DateTime.fromISO('2026-12-07'))).toBe('2026-2027');
    expect(anneeScolaireDe(DateTime.fromISO('2027-06-30'))).toBe('2026-2027');
    expect(anneeScolaireDe(DateTime.fromISO('2027-08-15'))).toBe('2027-2028');
  });
});

describe('calendrier (secours embarqué, hors ligne)', () => {
  it('périodes de la zone B 2026-2027, jours fériés, périodes passées grisées', async () => {
    const { db } = ouvrirBase(':memory:');
    await migrer(db);
    const cal = new Calendrier(db, { horsLigne: true, aujourdhui: () => DateTime.fromISO('2026-12-07', { zone: 'Europe/Paris' }) });
    const p = await cal.periodes('2026-2027', 'B');
    expect(p.map((x) => x.code)).toEqual(['toussaint', 'noel', 'hiver', 'printemps', 'ete']);
    const noel = p.find((x) => x.code === 'noel')!;
    expect(noel).toMatchObject({ debut: '2026-12-19', fin: '2027-01-03', nbJours: 16, passee: false });
    expect(noel.joursFeries.map((j) => j.date)).toEqual(['2026-12-25', '2027-01-01']);
    expect(p[0].passee).toBe(true);
    expect(cal.anneesProposees()).toEqual(['2026-2027', '2027-2028']);
  });
  it('API en ligne puis mise en cache ; repli sur le secours si l\'API échoue', async () => {
    const { db } = ouvrirBase(':memory:');
    await migrer(db);
    let appels = 0;
    const cal = new Calendrier(db, { recuperer: async () => { appels++; throw new Error('réseau'); } });
    expect((await cal.periodes('2025-2026', 'A')).length).toBe(5);
    expect(appels).toBeGreaterThan(0);
    const appelsAvant = appels;
    const ok = new Calendrier(db, { recuperer: async (url) => { appels++; return url.includes('jours-feries') ? { '2026-12-25': 'Jour de Noël' } : { results: [{ description: 'Vacances de Noël', start_date: '2026-12-18T23:00:00+00:00', end_date: '2027-01-03T23:00:00+00:00', zones: 'Zone C', annee_scolaire: '2026-2027', population: '-' }] }; } });
    const r = await ok.periodes('2026-2027', 'C');
    expect(r).toHaveLength(1);
    const n = appels;
    await ok.periodes('2026-2027', 'C');
    expect(appels).toBe(n);
    expect(appels).toBeGreaterThan(appelsAvant);
  });
});

describe('machine à états', () => {
  it('chemin nominal et refus', () => {
    const chemin = ['brouillon', 'questions', 'recap_regles', 'generation', 'propose', 'refuse', 'generation', 'propose', 'accepte'] as const;
    for (let i = 0; i + 1 < chemin.length; i++) expect(transitionPossible(chemin[i], chemin[i + 1])).toBe(true);
  });
  it('transitions interdites', () => {
    expect(transitionPossible('brouillon', 'propose')).toBe(false);
    expect(transitionPossible('generation', 'accepte')).toBe(false);
    expect(() => verifierTransition('questions', 'accepte')).toThrow(TransitionInterdite);
  });
  it('tous les états sont atteignables et ont une sortie', () => {
    const cibles = new Set(Object.values(TRANSITIONS).flat());
    for (const e of Object.keys(TRANSITIONS)) {
      if (e !== 'brouillon') expect(cibles.has(e as never)).toBe(true);
      expect(TRANSITIONS[e as keyof typeof TRANSITIONS].length).toBeGreaterThan(0);
    }
  });
});
