import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Sources } from './explications.ts';
import { PRESETS, RETRAITS_ENTIERS, TOUTES_PARTIES, construireVariante, fichierReference } from './variante.ts';

const dossier = join(import.meta.dirname, '../../../../skill/planificateur-vacances');
const skill = readFileSync(join(dossier, 'SKILL.md'), 'utf8');
const fichiers: Record<string, string> = { 'SKILL.md': skill };
for (const f of readdirSync(join(dossier, 'references'))) fichiers[`references/${f}`] = readFileSync(join(dossier, 'references', f), 'utf8');
const sources: Sources = { skill, corps: skill.replace(/^---\n[\s\S]*?\n---\n?/, ''), fichiers, outils: {} };

describe('labo : variantes du skill', () => {
  it.each(TOUTES_PARTIES.map((p) => [p.id, p] as const))('retirer « %s » change bien le skill', (_id, p) => {
    const v = construireVariante(sources, [p.id]);
    expect(v.introuvables).toEqual([]);
    const ref = fichierReference(p);
    if (ref) {
      expect(v.fichiers).toEqual({ [ref]: null });
      return;
    }
    const nouveau = v.fichiers['SKILL.md'];
    expect(nouveau).toBeTypeOf('string');
    expect(nouveau!.length).toBeLessThan(skill.length);
    const morceaux = (p.morceaux ? p.morceaux(sources) : [p.extrait(sources)]).filter(Boolean) as string[];
    for (const m of morceaux) expect(nouveau).not.toContain(m);
  });

  it('sans rien retirer : aucune différence (témoin)', () => {
    expect(construireVariante(sources, [])).toEqual({ fichiers: {}, introuvables: [] });
  });

  it('sans en-tête : le fichier ne commence plus par le frontmatter', () => {
    expect(construireVariante(sources, ['entete-nom']).fichiers['SKILL.md']!.startsWith('---')).toBe(false);
  });

  it('retraits entiers : tout le skill, et l\'outil (retiré, jamais remplacé)', () => {
    const v = construireVariante(sources, ['skill-entier', 'outil-verify']).fichiers;
    expect(v['SKILL.md']).toBeNull();
    expect(v['scripts/verify']).toBeNull();
    expect(Object.keys(v).filter((f) => f.startsWith('references/')).length).toBe(3);
    expect(construireVariante(sources, ['outil-verify']).fichiers).toEqual({ 'scripts/verify': null });
  });

  it('les préréglages citent des parties existantes et se cumulent', () => {
    for (const p of PRESETS) for (const id of p.ids) expect(TOUTES_PARTIES.some((x) => x.id === id) || RETRAITS_ENTIERS.some((x) => x.id === id), id).toBe(true);
    const v = construireVariante(sources, ['boucle', 'outils', 'ref-formats']);
    expect(v.fichiers['references/formats.md']).toBeNull();
    expect(v.fichiers['SKILL.md']).not.toContain('## Outils');
  });
});
