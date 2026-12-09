/**
 * Conformité du skill à la spécification Agent Skills (agentskills.io), celle que suivent
 * Codex, Claude Code et openskills : en-tête YAML, nom, description, taille, références.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decouperSkill, lireScriptsDepot } from '../src/skill.ts';

const dir = join(import.meta.dirname, '../../../skill/planificateur-vacances');
const source = readFileSync(join(dir, 'SKILL.md'), 'utf8');
const { entete, corps } = decouperSkill(source);

describe('skill : spécification Agent Skills', () => {
  it('nom : 1 à 64 caractères, minuscules/chiffres/tirets, sans tiret au bord ni double, = nom du dossier', () => {
    expect(entete.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(entete.name.length).toBeLessThanOrEqual(64);
    expect(entete.name).toBe(basename(dir));
  });

  it('description : non vide, ≤ 1024 caractères, dit quoi ET quand', () => {
    expect(entete.description.trim().length).toBeGreaterThan(0);
    expect(entete.description.length).toBeLessThanOrEqual(1024);
    expect(entete.description).toMatch(/À utiliser|quand/);
  });

  it('champs facultatifs au bon format et aucun champ inconnu', () => {
    const autorises = ['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools'];
    expect(Object.keys(entete).filter((k) => !autorises.includes(k))).toEqual([]);
    if (entete.compatibility) expect(entete.compatibility.length).toBeLessThanOrEqual(500);
    for (const v of Object.values(entete.metadata ?? {})) expect(typeof v).toBe('string');
  });

  it('corps : moins de 500 lignes et environ 5 000 tokens (divulgation progressive)', () => {
    expect(corps.split('\n').length).toBeLessThan(500);
    expect(corps.length / 4).toBeLessThan(5000);
  });

  it('références et scripts cités existent, à un seul niveau de profondeur', () => {
    const cites = new Set([...corps.matchAll(/\b((?:references|scripts)\/[\w.-]+)/g)].map((m) => m[1]));
    expect(cites.size).toBeGreaterThan(0);
    for (const c of cites) expect(existsSync(join(dir, c)), c).toBe(true);
  });

  it('chaque script est exécutable et documenté dans le SKILL.md', () => {
    const scripts = Object.keys(lireScriptsDepot(dir));
    expect(scripts).toContain('scripts/verify');
    for (const s of scripts) {
      expect(statSync(join(dir, s)).mode & 0o111, `${s} exécutable`).not.toBe(0);
      expect(corps).toContain(s);
    }
    expect(corps).toMatch(/## Outils/);
  });
});
