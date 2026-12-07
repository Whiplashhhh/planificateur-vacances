import { describe, expect, it } from 'vitest';
import { decrireRegle, verifier, verifierContraintes } from '../src/index.ts';
import { decalageCorrect, fmtDuree, fmtIntervalle, lireInstant, segmenter } from '../src/temps.ts';
import { contraintes, ev, planning, regle } from './aide.ts';

const codes = (r: ReturnType<typeof verifier>) => r.errors.map((e) => e.code);

describe('structure du planning', () => {
  const c = contraintes([regle('pas_de_chevauchement', {})]);
  it('schéma invalide → erreur unique et lisible', () => {
    const r = verifier({ events: [{}] }, c);
    expect(r.ok).toBe(false);
    expect(codes(r)).toEqual(['SCHEMA_INVALIDE']);
    expect(r.errors[0].message).toContain('schemaVersion');
  });
  it('catégorie inconnue rejetée par le schéma', () => {
    const r = verifier(planning([ev('2026-12-21T09:00', '2026-12-21T10:00', { category: 'sieste' as never })]), c);
    expect(codes(r)).toEqual(['SCHEMA_INVALIDE']);
  });
  it('ids dupliqués, fin avant début, période différente', () => {
    const r = verifier(planning([
      ev('2026-12-21T09:00', '2026-12-21T10:00', { id: 'x' }),
      ev('2026-12-22T09:00', '2026-12-22T08:00', { id: 'x' }),
    ], { period: { start: '2026-12-20', end: '2027-01-03' } }), c);
    expect(codes(r).sort()).toEqual(['FIN_AVANT_DEBUT', 'ID_DUPLIQUE', 'PERIODE_DIFFERENTE']);
  });
  it('objectif inconnu → avertissement', () => {
    const r = verifier(planning([ev('2026-12-21T09:00', '2026-12-21T10:00', { goalId: 'goal-fantome' })]), c);
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain('OBJECTIF_INCONNU');
  });
  it('objectif non planifié et journée chargée → avertissements', () => {
    const r = verifier(planning([ev('2026-12-21T08:00', '2026-12-21T17:30', { goalId: 'goal-revisions' })]), c);
    expect(r.warnings.map((w) => w.code)).toEqual(['JOURNEE_CHARGEE', 'OBJECTIF_NON_PLANIFIE']);
  });
});

describe('changement d\'heure (Europe/Paris)', () => {
  const periode = { start: '2027-03-27', end: '2027-04-04' };
  const c = contraintes([regle('periode', {}), regle('max_par_jour', { categories: ['revision'], minutes: 240 })], { period: periode, joursFeries: [] });
  it('valide : décalage +02:00 après le passage à l\'heure d\'été (28/03/2027)', () => {
    const r = verifier(planning([ev('2027-03-29T09:00:00+02:00', '2027-03-29T11:00:00+02:00'), ev('2027-03-27T09:00:00+01:00', '2027-03-27T11:00:00+01:00')], { period: periode }), c);
    expect(r.ok).toBe(true);
  });
  it('invalide : +01:00 utilisé en été', () => {
    const r = verifier(planning([ev('2027-03-29T09:00:00+01:00', '2027-03-29T11:00:00+01:00')], { period: periode }), c);
    expect(codes(r)).toEqual(['DECALAGE_HORAIRE', 'DECALAGE_HORAIRE']);
    expect(r.errors[0].message).toContain('+02:00');
  });
  it('la nuit du changement d\'heure ne dure que 23 h', () => {
    const debut = lireInstant('2027-03-28T00:00:00+01:00')!;
    const fin = lireInstant('2027-03-29T00:00:00+02:00')!;
    const segs = segmenter(debut, fin);
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatchObject({ jour: '2027-03-28', debut: 0, fin: 1440, duree: 23 * 60 });
  });
  it('un horaire en UTC (Z) est accepté s\'il désigne le bon instant ? non : le décalage doit être celui de Paris', () => {
    expect(decalageCorrect('2026-12-21T08:00:00Z')).toBe(false);
    expect(decalageCorrect('2026-12-21T09:00:00+01:00')).toBe(true);
    expect(decalageCorrect('pas une date')).toBe(false);
  });
});

describe('validation de contraintes.json', () => {
  it('type inconnu = erreur (l\'IA ne peut pas inventer de règle)', () => {
    const c = contraintes([{ id: 'r-x', type: 'meteo_clemente', params: {}, severity: 'bloquant', source: 'defaut', label: 'x' } as never]);
    const errs = verifierContraintes(c);
    expect(errs[0].code).toBe('TYPE_INCONNU');
    expect(verifier(planning([]), c).ok).toBe(false);
  });
  it('paramètres invalides', () => {
    const c = contraintes([regle('fenetre_journaliere', { debut: '9h', fin: '22:00' } as never), regle('volume_objectif', { goalId: 'goal-revisions' } as never, { id: 'v' })]);
    const errs = verifierContraintes(c);
    expect(errs.map((e) => e.code)).toEqual(['PARAMS_INVALIDES', 'PARAMS_INVALIDES']);
  });
  it('ids de règle dupliqués et objectif inconnu', () => {
    const c = contraintes([regle('periode', {}, { id: 'a' }), regle('pas_de_chevauchement', {}, { id: 'a' }), regle('echeance', { goalId: 'nope', avant: '2026-12-23T19:00:00+01:00' }, { id: 'e' })]);
    expect(verifierContraintes(c).map((e) => e.code)).toEqual(['ID_DUPLIQUE', 'OBJECTIF_INCONNU']);
  });
  it('enveloppe invalide', () => {
    const errs = verifierContraintes({ schemaVersion: 2 });
    expect(errs[0].code).toBe('CONTRAINTES_INVALIDES');
  });
  it('contraintes valides', () => {
    expect(verifierContraintes(contraintes([regle('periode', {})]))).toEqual([]);
  });
});

describe('description lisible des règles', () => {
  const c = contraintes([]);
  const cas: [ReturnType<typeof regle>, string][] = [
    [regle('periode', {}), 'Tout se passe entre le samedi 19/12 et le dimanche 03/01'],
    [regle('pas_de_chevauchement', {}), 'Jamais deux activités en même temps'],
    [regle('fenetre_journaliere', { debut: '09:00', fin: '22:00' }), 'Rien avant 09h ni après 22h'],
    [regle('fenetre_journaliere', { debut: '00:00', fin: '22:30' }), 'Rien après 22h30'],
    [regle('fenetre_journaliere', { debut: '09:00', fin: '24:00' }), 'Rien avant 09h'],
    [regle('fenetre_journaliere', { debut: '08:00', fin: '22:00', categories: ['revision'] }), 'Révisions uniquement entre 08h et 22h'],
    [regle('fenetre_categorie', { categorie: 'shopping', debut: '10:00', fin: '19:00', joursInterdits: ['dimanche'] }), 'Shopping entre 10h et 19h, jamais le dimanche'],
    [regle('duree_bloc', { categorie: 'revision', min: 45, max: 180 }), 'Chaque bloc de révisions dure entre 45 min et 3 h'],
    [regle('duree_bloc', { categorie: 'amis', min: 120 }), 'Chaque bloc entre amis dure au moins 2 h'],
    [regle('duree_bloc', { categorie: 'sport', max: 90 }), 'Chaque bloc de sport dure au plus 1 h 30'],
    [regle('jours_feries', { travailAutorise: false }), 'Pas de révisions, projet, stage / alternance, job et démarches les jours fériés (25/12, 01/01)'],
    [regle('jours_feries', { travailAutorise: true }), 'Travail autorisé les jours fériés (25/12, 01/01)'],
    [regle('volume_objectif', { goalId: 'goal-revisions', totalMinutes: 1200 }), 'Révisions : 20 h au total'],
    [regle('volume_objectif', { goalId: 'goal-cadeaux', occurrences: 2 }), 'Cadeaux : 2 fois'],
    [regle('max_par_jour', { categories: ['revision', 'projet'], minutes: 240 }), 'Au plus 4 h par jour de révisions et projet'],
    [regle('echeance', { goalId: 'goal-cadeaux', avant: '2026-12-23T19:00:00+01:00' }), 'Cadeaux : terminé avant le mercredi 23/12 à 19h00'],
    [regle('evenement_fixe', { titre: 'Réveillon', start: '2026-12-24T19:00:00+01:00', end: '2026-12-24T23:00:00+01:00' }), '« Réveillon » le 24/12 de 19h00 à 23h00 (fixe)'],
    [regle('indisponibilite', { start: '2026-12-26T09:00:00+01:00', end: '2026-12-28T18:00:00+01:00', motif: 'voyage' }), 'Indisponible du 26/12 09h00 au 28/12 18h00 (voyage)'],
    [regle('pause_apres_travail', { maxContinuMinutes: 120, pauseMinutes: 15 }), 'Pause d\'au moins 15 min après 2 h de travail d\'affilée'],
    [regle('repas_proteges', { creneaux: [['12:00', '13:30'], ['19:00', '20:30']] }), 'Repas protégés : 12h–13h30 et 19h–20h30'],
    [regle('jours_off', { minParSemaine: 1 }), 'Au moins une journée sans travail par semaine'],
    [regle('jours_off', { minParSemaine: 2 }), 'Au moins 2 journées sans travail par semaine'],
    [regle('trajet_entre_lieux', { minutes: 30 }), '30 min de trajet entre deux lieux différents'],
  ];
  it.each(cas)('%#', (r, attendu) => {
    expect(decrireRegle(r, c)).toBe(attendu);
  });
  it('sans contexte', () => {
    expect(decrireRegle(regle('periode', {}))).toBe('Tout se passe pendant les vacances');
  });
});

describe('formatage', () => {
  it('durées', () => {
    expect([fmtDuree(45), fmtDuree(60), fmtDuree(90), fmtDuree(605)]).toEqual(['45 min', '1 h', '1 h 30', '10 h 05']);
  });
  it('intervalle jusqu\'à minuit', () => {
    expect(fmtIntervalle(lireInstant('2026-12-21T22:00:00+01:00')!, lireInstant('2026-12-22T00:00:00+01:00')!)).toBe('le 21/12 de 22h00 à 24h00');
  });
});
