import { describe, expect, it } from 'vitest';
import { verifier } from '../src/index.ts';
import { contraintes, ev, planning, regle } from './aide.ts';

const codes = (r: ReturnType<typeof verifier>) => r.errors.map((e) => e.code);
const avert = (r: ReturnType<typeof verifier>) => r.warnings.map((e) => e.code);

describe('periode', () => {
  const c = contraintes([regle('periode', {})]);
  it('valide : premier et dernier jour inclus', () => {
    const r = verifier(planning([ev('2026-12-19T00:00', '2026-12-19T02:00'), ev('2027-01-03T22:00', '2027-01-04T00:00')]), c);
    expect(r.ok).toBe(true);
  });
  it('invalide : la veille et le jour de reprise sont exclus', () => {
    const r = verifier(planning([ev('2026-12-18T20:00', '2026-12-18T21:00'), ev('2027-01-03T23:00', '2027-01-04T00:30')]), c);
    expect(codes(r)).toEqual(['HORS_PERIODE', 'HORS_PERIODE']);
    expect(r.errors[0].message).toContain('samedi 19/12');
  });
});

describe('pas_de_chevauchement', () => {
  const c = contraintes([regle('pas_de_chevauchement', {})]);
  it('valide : événements bout à bout (fin = début suivant)', () => {
    expect(verifier(planning([ev('2026-12-21T09:00', '2026-12-21T10:00'), ev('2026-12-21T10:00', '2026-12-21T11:00')]), c).ok).toBe(true);
  });
  it('invalide : chevauchement partiel, avec la fenêtre exacte dans le message', () => {
    const r = verifier(planning([
      ev('2026-12-22T13:00', '2026-12-22T14:30', { id: 'a', title: 'Révisions' }),
      ev('2026-12-22T14:00', '2026-12-22T16:00', { id: 'b', title: 'Cinéma', category: 'loisir' }),
    ]), c);
    expect(codes(r)).toEqual(['CHEVAUCHEMENT']);
    expect(r.errors[0].message).toBe('« Révisions » et « Cinéma » se chevauchent le 22/12 de 14h00 à 14h30. Décale l\'un des deux ou raccourcis-le.');
    expect(r.errors[0].eventIds).toEqual(['a', 'b']);
  });
  it('invalide : un événement inclus dans un autre et trois événements', () => {
    const r = verifier(planning([
      ev('2026-12-22T09:00', '2026-12-22T18:00'),
      ev('2026-12-22T10:00', '2026-12-22T11:00'),
      ev('2026-12-22T12:00', '2026-12-22T13:00'),
    ]), c);
    expect(codes(r)).toEqual(['CHEVAUCHEMENT', 'CHEVAUCHEMENT']);
  });
});

describe('fenetre_journaliere', () => {
  const c = contraintes([regle('fenetre_journaliere', { debut: '09:00', fin: '22:00' })]);
  it('valide : bornes incluses', () => {
    expect(verifier(planning([ev('2026-12-21T09:00', '2026-12-21T22:00')]), c).ok).toBe(true);
  });
  it('invalide : trop tôt', () => {
    const r = verifier(planning([ev('2026-12-21T08:30', '2026-12-21T10:00')]), c);
    expect(codes(r)).toEqual(['HORS_FENETRE']);
  });
  it('invalide : événement qui traverse minuit', () => {
    const r = verifier(planning([ev('2026-12-21T21:00', '2026-12-22T01:00', { category: 'amis' })]), c);
    expect(codes(r)).toEqual(['HORS_FENETRE']);
    expect(r.errors[0].message).toContain('du 21/12 21h00 au 22/12 01h00');
  });
  it('catégories ciblées et exclusions', () => {
    const c2 = contraintes([
      regle('fenetre_journaliere', { debut: '08:00', fin: '20:00', categories: ['revision'] }, { id: 'a' }),
      regle('fenetre_journaliere', { debut: '09:00', fin: '22:00', saufCategories: ['amis'] }, { id: 'b' }),
    ]);
    const r = verifier(planning([ev('2026-12-21T21:00', '2026-12-21T23:30', { category: 'amis' }), ev('2026-12-22T19:00', '2026-12-22T21:00')]), c2);
    expect(r.errors.map((e) => e.ruleId)).toEqual(['a']);
  });
  it('24:00 accepté comme fin de journée', () => {
    const c3 = contraintes([regle('fenetre_journaliere', { debut: '07:00', fin: '24:00' })]);
    expect(verifier(planning([ev('2026-12-21T22:00', '2026-12-22T00:00')]), c3).ok).toBe(true);
  });
});

describe('fenetre_categorie', () => {
  const c = contraintes([regle('fenetre_categorie', { categorie: 'shopping', debut: '10:00', fin: '19:00', joursInterdits: ['dimanche'] })]);
  it('valide', () => {
    expect(verifier(planning([ev('2026-12-21T10:00', '2026-12-21T12:00', { category: 'shopping' })]), c).ok).toBe(true);
  });
  it('invalide : hors horaires d\'ouverture et un dimanche', () => {
    const r = verifier(planning([
      ev('2026-12-21T18:00', '2026-12-21T20:00', { category: 'shopping' }),
      ev('2026-12-20T11:00', '2026-12-20T13:00', { category: 'shopping' }),
      ev('2026-12-20T07:00', '2026-12-20T08:00'),
    ]), c);
    expect(codes(r).sort()).toEqual(['HORS_FENETRE_CATEGORIE', 'JOUR_INTERDIT']);
    expect(r.errors.find((e) => e.code === 'JOUR_INTERDIT')!.message).toContain('dimanche (20/12)');
  });
});

describe('duree_bloc', () => {
  const c = contraintes([regle('duree_bloc', { categorie: 'revision', min: 45, max: 180 })]);
  it('valide : bornes incluses', () => {
    expect(verifier(planning([ev('2026-12-21T09:00', '2026-12-21T09:45'), ev('2026-12-22T09:00', '2026-12-22T12:00')]), c).ok).toBe(true);
  });
  it('invalide : trop court et trop long', () => {
    const r = verifier(planning([ev('2026-12-21T09:00', '2026-12-21T09:30'), ev('2026-12-22T09:00', '2026-12-22T12:30'), ev('2026-12-23T09:00', '2026-12-23T09:10', { category: 'sport' })]), c);
    expect(codes(r)).toEqual(['BLOC_TROP_COURT', 'BLOC_TROP_LONG']);
  });
  it('min seul ou max seul', () => {
    const r = verifier(planning([ev('2026-12-21T10:00', '2026-12-21T11:00', { category: 'amis' })]), contraintes([regle('duree_bloc', { categorie: 'amis', min: 120 })]));
    expect(codes(r)).toEqual(['BLOC_TROP_COURT']);
    expect(verifier(planning([ev('2026-12-21T10:00', '2026-12-21T11:00')]), contraintes([regle('duree_bloc', { categorie: 'revision', max: 60 })])).ok).toBe(true);
  });
});

describe('jours_feries', () => {
  const c = contraintes([regle('jours_feries', { travailAutorise: false, categoriesTravail: ['revision', 'projet'] })]);
  it('valide : loisir un jour férié, révisions la veille', () => {
    expect(verifier(planning([ev('2026-12-25T10:00', '2026-12-25T12:00', { category: 'famille' }), ev('2026-12-24T09:00', '2026-12-24T11:00')]), c).ok).toBe(true);
  });
  it('invalide : révisions le 25/12 et projet qui déborde sur le 01/01 après minuit', () => {
    const r = verifier(planning([ev('2026-12-25T09:00', '2026-12-25T10:00'), ev('2026-12-31T23:00', '2027-01-01T01:00', { category: 'projet' })]), c);
    expect(codes(r)).toEqual(['TRAVAIL_JOUR_FERIE', 'TRAVAIL_JOUR_FERIE']);
    expect(r.errors[0].message).toContain('vendredi 25/12, jour férié (Jour de Noël)');
  });
  it('travail autorisé : aucune erreur', () => {
    expect(verifier(planning([ev('2026-12-25T09:00', '2026-12-25T10:00')]), contraintes([regle('jours_feries', { travailAutorise: true })])).ok).toBe(true);
  });
});

describe('volume_objectif', () => {
  const c = contraintes([regle('volume_objectif', { goalId: 'goal-revisions', totalMinutes: 240 })]);
  const rev = (d: string) => ev(`${d}T09:00`, `${d}T11:00`, { goalId: 'goal-revisions' });
  it('valide : volume atteint exactement', () => {
    const r = verifier(planning([rev('2026-12-21'), rev('2026-12-22')]), c);
    expect(r.ok).toBe(true);
    expect(r.coverage[0]).toMatchObject({ goalId: 'goal-revisions', planned: 240, target: 240, unit: 'minutes', ok: true });
  });
  it('invalide : volume insuffisant', () => {
    const r = verifier(planning([rev('2026-12-21')]), c);
    expect(codes(r)).toEqual(['VOLUME_INSUFFISANT']);
    expect(r.errors[0].message).toContain('Il manque 2 h');
    expect(r.coverage[0].ok).toBe(false);
  });
  it('avertissement (non bloquant) si très excessif', () => {
    const r = verifier(planning([rev('2026-12-21'), rev('2026-12-22'), rev('2026-12-23')]), c);
    expect(r.ok).toBe(true);
    expect(avert(r)).toContain('VOLUME_EXCESSIF');
  });
  it('occurrences', () => {
    const c2 = contraintes([regle('volume_objectif', { goalId: 'goal-cadeaux', occurrences: 2 })]);
    const r = verifier(planning([ev('2026-12-21T10:00', '2026-12-21T12:00', { category: 'shopping', goalId: 'goal-cadeaux' })]), c2);
    expect(codes(r)).toEqual(['OCCURRENCES_INSUFFISANTES']);
    expect(r.coverage.find((x) => x.goalId === 'goal-cadeaux')).toMatchObject({ planned: 1, target: 2, unit: 'occurrences' });
  });
});

describe('max_par_jour', () => {
  const c = contraintes([regle('max_par_jour', { categories: ['revision', 'projet'], minutes: 240 })]);
  it('valide : exactement 4 h', () => {
    expect(verifier(planning([ev('2026-12-21T09:00', '2026-12-21T11:00'), ev('2026-12-21T14:00', '2026-12-21T16:00', { category: 'projet' })]), c).ok).toBe(true);
  });
  it('invalide : 5 h sur la journée', () => {
    const r = verifier(planning([ev('2026-12-21T09:00', '2026-12-21T12:00'), ev('2026-12-21T14:00', '2026-12-21T16:00', { category: 'projet' })]), c);
    expect(codes(r)).toEqual(['MAX_JOUR_DEPASSE']);
    expect(r.errors[0].message).toContain('5 h de révisions + projet');
  });
  it('un événement qui traverse minuit compte sur les deux jours', () => {
    const r = verifier(planning([ev('2026-12-21T20:00', '2026-12-22T02:00'), ev('2026-12-22T09:00', '2026-12-22T12:00')]), c);
    expect(codes(r)).toEqual(['MAX_JOUR_DEPASSE']);
    expect(r.errors[0].message).toContain('mardi 22/12, 5 h');
  });
});

describe('echeance', () => {
  const c = contraintes([regle('echeance', { goalId: 'goal-cadeaux', avant: '2026-12-23T19:00:00+01:00' })]);
  it('valide : fin pile à l\'échéance', () => {
    expect(verifier(planning([ev('2026-12-23T17:00', '2026-12-23T19:00', { category: 'shopping', goalId: 'goal-cadeaux' })]), c).ok).toBe(true);
  });
  it('invalide : après l\'échéance', () => {
    const r = verifier(planning([ev('2026-12-23T18:00', '2026-12-23T19:30', { category: 'shopping', goalId: 'goal-cadeaux' })]), c);
    expect(codes(r)).toEqual(['ECHEANCE_DEPASSEE']);
  });
  it('invalide : aucun événement', () => {
    expect(codes(verifier(planning([]), c))).toEqual(['ECHEANCE_SANS_EVENEMENT']);
  });
});

describe('evenement_fixe', () => {
  const c = contraintes([regle('evenement_fixe', { titre: 'Réveillon chez mes parents', start: '2026-12-24T19:00:00+01:00', end: '2026-12-25T01:00:00+01:00' }), regle('fenetre_journaliere', { debut: '09:00', fin: '22:00' }, { id: 'f' })]);
  it('valide : présent tel quel, exempté de la fenêtre horaire', () => {
    const r = verifier(planning([ev('2026-12-24T19:00', '2026-12-25T01:00', { title: 'Réveillon chez mes parents', category: 'famille', fixed: true })]), c);
    expect(r.ok).toBe(true);
  });
  it('invalide : absent', () => {
    expect(codes(verifier(planning([]), c))).toEqual(['EVENEMENT_FIXE_MANQUANT']);
  });
  it('invalide : déplacé', () => {
    const r = verifier(planning([ev('2026-12-24T20:00', '2026-12-24T21:30', { title: 'Réveillon chez mes parents', category: 'famille' })]), c);
    expect(codes(r)).toEqual(['EVENEMENT_FIXE_MODIFIE']);
  });
  it('invalide : fixed:true non déclaré (pour éviter d\'esquiver les règles)', () => {
    const r = verifier(planning([ev('2026-12-26T06:00', '2026-12-26T07:00', { fixed: true })]), c);
    expect(codes(r)).toContain('FIXE_NON_DECLARE');
    expect(codes(r)).toContain('HORS_FENETRE');
  });
});

describe('indisponibilite', () => {
  const c = contraintes([regle('indisponibilite', { start: '2026-12-26T09:00:00+01:00', end: '2026-12-28T18:00:00+01:00', motif: 'voyage' })]);
  it('valide : juste avant et juste après (bornes exclues)', () => {
    expect(verifier(planning([ev('2026-12-26T07:00', '2026-12-26T09:00'), ev('2026-12-28T18:00', '2026-12-28T19:00')]), c).ok).toBe(true);
  });
  it('invalide : pendant', () => {
    const r = verifier(planning([ev('2026-12-27T10:00', '2026-12-27T11:00')]), c);
    expect(codes(r)).toEqual(['PENDANT_INDISPONIBILITE']);
    expect(r.errors[0].message).toContain('(voyage)');
  });
  it('catégories autorisées pendant l\'indisponibilité', () => {
    const c2 = contraintes([regle('indisponibilite', { start: '2026-12-26T09:00:00+01:00', end: '2026-12-28T18:00:00+01:00', saufCategories: ['voyage'] })]);
    expect(verifier(planning([ev('2026-12-26T09:00', '2026-12-26T12:00', { category: 'voyage' })]), c2).ok).toBe(true);
  });
});

describe('pause_apres_travail', () => {
  const c = contraintes([regle('pause_apres_travail', { maxContinuMinutes: 120, pauseMinutes: 15 })]);
  it('valide : 2 h, pause de 15 min, 2 h', () => {
    expect(verifier(planning([ev('2026-12-21T09:00', '2026-12-21T11:00'), ev('2026-12-21T11:15', '2026-12-21T13:15', { category: 'projet' })]), c).ok).toBe(true);
  });
  it('invalide : pause trop courte entre deux blocs', () => {
    const r = verifier(planning([ev('2026-12-21T09:00', '2026-12-21T11:00'), ev('2026-12-21T11:05', '2026-12-21T12:00')]), c);
    expect(codes(r)).toEqual(['PAUSE_MANQUANTE']);
    expect(r.errors[0].eventIds).toHaveLength(2);
  });
  it('invalide : un seul bloc trop long ; les loisirs ne comptent pas', () => {
    const r = verifier(planning([ev('2026-12-21T09:00', '2026-12-21T12:00'), ev('2026-12-22T09:00', '2026-12-22T13:00', { category: 'loisir' })]), c);
    expect(codes(r)).toEqual(['PAUSE_MANQUANTE']);
  });
});

describe('repas_proteges', () => {
  const c = contraintes([regle('repas_proteges', { creneaux: [['12:00', '13:30']], minutesLibres: 30 })]);
  it('valide : 30 min libres dans le créneau', () => {
    expect(verifier(planning([ev('2026-12-21T10:00', '2026-12-21T12:30'), ev('2026-12-21T13:00', '2026-12-21T15:00')]), c).ok).toBe(true);
  });
  it('invalide : créneau entièrement pris', () => {
    const r = verifier(planning([ev('2026-12-21T11:00', '2026-12-21T12:45'), ev('2026-12-21T13:00', '2026-12-21T14:00')]), c);
    expect(codes(r)).toEqual(['REPAS_NON_PROTEGE']);
    expect(r.errors[0].message).toContain('lundi 21/12');
  });
  it('un repas en famille ne gêne pas', () => {
    expect(verifier(planning([ev('2026-12-21T12:00', '2026-12-21T14:00', { category: 'famille' })]), c).ok).toBe(true);
  });
});

describe('jours_off', () => {
  const c = contraintes([regle('jours_off', { minParSemaine: 1 })]);
  const tousLesJours = (debut: string, fin: string) => {
    const out = [];
    for (let d = new Date(`${debut}T12:00:00Z`); d <= new Date(`${fin}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      const j = d.toISOString().slice(0, 10);
      out.push(ev(`${j}T10:00`, `${j}T11:00`));
    }
    return out;
  };
  it('valide : un jour sans travail dans chaque semaine pleine', () => {
    const evs = tousLesJours('2026-12-19', '2027-01-03').filter((e) => !e.start.startsWith('2026-12-23') && !e.start.startsWith('2026-12-30'));
    expect(verifier(planning(evs), c).ok).toBe(true);
  });
  it('invalide : travail tous les jours (les semaines de < 4 jours sont ignorées)', () => {
    const r = verifier(planning(tousLesJours('2026-12-19', '2027-01-03')), c);
    // Semaine du 19-20/12 : 2 jours, ignorée. Semaines du 21/12 et du 28/12 : en erreur.
    expect(codes(r)).toEqual(['JOURS_OFF_INSUFFISANTS', 'JOURS_OFF_INSUFFISANTS']);
  });
});

describe('trajet_entre_lieux', () => {
  const c = contraintes([regle('trajet_entre_lieux', { minutes: 30 })]);
  it('valide : même lieu collé, ou 30 min entre deux lieux', () => {
    const r = verifier(planning([
      ev('2026-12-21T09:00', '2026-12-21T10:00', { location: 'Maison' }),
      ev('2026-12-21T10:00', '2026-12-21T11:00', { location: 'maison' }),
      ev('2026-12-21T11:30', '2026-12-21T12:00', { location: 'Centre-ville' }),
    ]), c);
    expect(r.ok).toBe(true);
  });
  it('invalide : 10 min entre deux lieux différents', () => {
    const r = verifier(planning([ev('2026-12-21T09:00', '2026-12-21T10:00', { location: 'Maison' }), ev('2026-12-21T10:10', '2026-12-21T11:00', { location: 'Gare' })]), c);
    expect(codes(r)).toEqual(['TRAJET_INSUFFISANT']);
  });
});

describe('sévérité conseil', () => {
  it('une règle « conseil » ne produit que des avertissements', () => {
    const c = contraintes([regle('fenetre_journaliere', { debut: '09:00', fin: '22:00' }, { severity: 'conseil' })]);
    const r = verifier(planning([ev('2026-12-21T07:00', '2026-12-21T08:00')]), c);
    expect(r.ok).toBe(true);
    expect(avert(r)).toContain('HORS_FENETRE');
  });
});
