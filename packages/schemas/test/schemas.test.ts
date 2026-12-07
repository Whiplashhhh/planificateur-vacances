import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as s from '../src/index.ts';

const dir = join(import.meta.dirname, '..', 'schemas');

describe('schémas', () => {
  it('les exemples sont valides', () => {
    const c = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'exemples', 'contraintes.exemple.json'), 'utf8'));
    expect(s.validerContraintes(c)).toEqual({ ok: true, value: c });
  });
  it('les schémas de sortie Codex sont « stricts » (toutes les propriétés requises, pas de propriétés libres)', () => {
    for (const f of readdirSync(dir).filter((f) => f.startsWith('sortie-'))) {
      const visiter = (n: Record<string, unknown>) => {
        if (n.type === 'object' || (Array.isArray(n.type) && n.type.includes('object'))) {
          expect(n.additionalProperties, f).toBe(false);
          expect(Object.keys(n.properties as object).sort(), f).toEqual([...(n.required as string[])].sort());
        }
        for (const v of Object.values(n)) if (v && typeof v === 'object') visiter(v as Record<string, unknown>);
      };
      visiter(JSON.parse(readFileSync(join(dir, f), 'utf8')));
    }
  });
  it('validerParams refuse un type inconnu et des paramètres faux', () => {
    expect(s.validerParams('inconnu', {})).toEqual(['type de règle inconnu « inconnu »']);
    expect(s.validerParams('jours_off', { minParSemaine: 9 })).not.toBeNull();
    expect(s.validerParams('jours_off', { minParSemaine: 1 })).toBeNull();
  });
  it('les sorties sont validées', () => {
    expect(s.validerSortieQuestions({ ready: true, intro: '', questions: [] }).ok).toBe(true);
    const r = s.validerSortieGeneration({ statut: 'peut-être' });
    expect(r.ok).toBe(false);
  });
});
