import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TYPES_REGLES } from '@pv/schemas/types';
import { CONTROLES } from '../src/catalogue.ts';

const racine = join(import.meta.dirname, '..');
const sources = [
  ...readdirSync(join(racine, 'src')).filter((f) => f.endsWith('.ts') && f !== 'catalogue.ts').map((f) => readFileSync(join(racine, 'src', f), 'utf8')),
  readFileSync(join(racine, '../../skill/planificateur-vacances/scripts/verify'), 'utf8'),
].join('\n');
const codesSource = new Set([...sources.matchAll(/'([A-Z][A-Z_]{5,})'|"code":"([A-Z_]+)"/g)].map((m) => m[1] ?? m[2]));

describe('catalogue des contrôles', () => {
  it('documente chaque code renvoyé par le vérificateur, et rien de plus', () => {
    const catalogue = new Set(CONTROLES.map((c) => c.code));
    expect([...codesSource].filter((c) => !catalogue.has(c))).toEqual([]);
    expect([...catalogue].filter((c) => !codesSource.has(c))).toEqual([]);
    expect(catalogue.size).toBe(CONTROLES.length);
  });

  it('rattache chaque contrôle de règle à un type existant, et couvre les types qui produisent des erreurs', () => {
    for (const c of CONTROLES.filter((x) => x.famille === 'regle')) expect(TYPES_REGLES).toContain(c.regle);
    const couverts = new Set(CONTROLES.map((c) => c.regle));
    // Chaque type de règle a au moins un code dédié.
    expect(TYPES_REGLES.filter((t) => !couverts.has(t))).toEqual([]);
  });
});
