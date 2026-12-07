import type { Contraintes, Evenement, Planning, Regle } from '@pv/schemas';

let n = 0;
/** Événement de test. Heures en "AAAA-MM-JJTHH:MM", décalage hiver (+01:00) ajouté si absent. */
export function ev(start: string, end: string, extra: Partial<Evenement> = {}): Evenement {
  const off = (s: string) => (/[+-]\d\d:\d\d$|Z$/.test(s) ? s : `${s}:00+01:00`);
  n += 1;
  return { id: extra.id ?? `evt-${n}`, title: extra.title ?? `Événement ${n}`, category: 'revision', goalId: null, location: null, fixed: false, notes: null, start: off(start), end: off(end), ...extra };
}

export function regle<T extends Regle['type']>(type: T, params: Extract<Regle, { type: T }>['params'], extra: Partial<Regle> = {}): Regle {
  return { id: extra.id ?? `r-${type}`, type, params, severity: 'bloquant', source: 'defaut', label: type, ...extra } as Regle;
}

export const PERIODE = { start: '2026-12-19', end: '2027-01-03' };

export function contraintes(regles: Regle[], extra: Partial<Contraintes> = {}): Contraintes {
  return {
    schemaVersion: 1,
    timezone: 'Europe/Paris',
    period: PERIODE,
    joursFeries: [
      { date: '2026-12-25', nom: 'Jour de Noël' },
      { date: '2027-01-01', nom: '1er janvier' },
    ],
    goals: [
      { id: 'goal-revisions', label: 'Révisions', category: 'revision' },
      { id: 'goal-cadeaux', label: 'Cadeaux', category: 'shopping' },
    ],
    regles,
    nonVerifiable: [],
    ...extra,
  };
}

export function planning(events: Evenement[], extra: Partial<Planning> = {}): Planning {
  return { schemaVersion: 1, timezone: 'Europe/Paris', period: PERIODE, events, assumptions: [], summary: 'test', ...extra };
}
