/**
 * La page « envers du décor » lit ses extraits dans le vrai skill : si quelqu'un renomme ou retire
 * une section du SKILL.md, ce test le signale pour qu'on mette l'explication à jour.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIGNES_VERIFY, PARTIES, type Sources } from './explications.ts';

const dir = join(import.meta.dirname, '../../../../skill/planificateur-vacances');
const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8');
const fichiers: Record<string, string> = { 'SKILL.md': skill };
for (const f of readdirSync(join(dir, 'references'))) fichiers[`references/${f}`] = readFileSync(join(dir, 'references', f), 'utf8');
const verify = readFileSync(join(dir, 'scripts/verify'), 'utf8');
const sources: Sources = { skill, corps: skill.replace(/^---\n[\s\S]*?\n---\n?/, ''), fichiers, outils: { 'scripts/verify': verify } };

describe('page envers du décor', () => {
  const parties = PARTIES.flatMap((g) => g.parties);

  it.each(parties.map((p) => [p.id, p] as const))('retrouve la partie « %s » dans le skill', (_id, p) => {
    const extrait = p.extrait(sources);
    expect(extrait).toBeTruthy();
    expect(extrait!.length).toBeGreaterThan(40);
  });

  it('couvre toutes les sections de premier niveau du SKILL.md', () => {
    const extraits = parties.map((p) => p.extrait(sources) ?? '').join('\n');
    const titres = sources.corps.split('\n').filter((l) => /^## /.test(l));
    expect(titres.filter((t) => !extraits.includes(t))).toEqual([]);
  });

  it('a des identifiants uniques et explique chaque référence', () => {
    expect(new Set(parties.map((p) => p.id)).size).toBe(parties.length);
    for (const f of Object.keys(fichiers).filter((f) => f.startsWith('references/'))) expect(parties.some((p) => p.ou === f), f).toBe(true);
  });

  it('explique chaque bloc de scripts/verify', () => {
    const lignes = verify.split('\n').filter((l) => l.trim());
    expect(LIGNES_VERIFY.filter((x) => !lignes.some((l) => x.motif.test(l.trim())))).toEqual([]);
    expect(LIGNES_VERIFY.some((x) => x.motif.test(lignes[0]))).toBe(true);
  });
});
