import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { contraintes, ev, planning, regle } from './aide.ts';

const racine = join(import.meta.dirname, '..');
const bin = join(racine, 'dist', 'verify.mjs');
const dir = mkdtempSync(join(tmpdir(), 'verify-'));

beforeAll(() => {
  execFileSync('pnpm', ['run', 'build'], { cwd: racine, stdio: 'ignore' });
  writeFileSync(join(dir, 'contraintes.json'), JSON.stringify(contraintes([regle('pas_de_chevauchement', {})])));
  writeFileSync(join(dir, 'ok.json'), JSON.stringify(planning([ev('2026-12-21T09:00', '2026-12-21T10:00')])));
  writeFileSync(join(dir, 'ko.json'), JSON.stringify(planning([ev('2026-12-21T09:00', '2026-12-21T10:00'), ev('2026-12-21T09:30', '2026-12-21T11:00')])));
  writeFileSync(join(dir, 'casse.json'), '{ pas du json');
}, 60_000);

const run = (...args: string[]) => spawnSync('node', [bin, ...args], { cwd: dir, encoding: 'utf8' });

describe('CLI verify', () => {
  it('code 0 et rapport ok', () => {
    const r = run('--planning', 'ok.json', '--contraintes', 'contraintes.json');
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).ok).toBe(true);
  });
  it('code 1 et erreurs détaillées', () => {
    const r = run('--planning', 'ko.json', '--contraintes', 'contraintes.json');
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).errors[0].code).toBe('CHEVAUCHEMENT');
  });
  it('JSON cassé → erreur lisible', () => {
    const r = run('--planning', 'casse.json', '--contraintes', 'contraintes.json');
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).errors[0].code).toBe('FICHIER_ILLISIBLE');
  });
  it('contraintes seules', () => {
    const r = run('--contraintes', 'contraintes.json');
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ ok: true, errors: [] });
  });
  it('usage', () => {
    expect(run().status).toBe(2);
    expect(run('--help').status).toBe(0);
  });
});

describe('exemples de référence (docs et skill)', () => {
  it('planning.exemple.json respecte contraintes.exemple.json', () => {
    const ex = join(racine, '..', 'schemas', 'exemples');
    const r = spawnSync('node', [bin, '--planning', join(ex, 'planning.exemple.json'), '--contraintes', join(ex, 'contraintes.exemple.json')], { encoding: 'utf8' });
    expect(JSON.parse(r.stdout).errors).toEqual([]);
    expect(r.status).toBe(0);
  });
  it('le script du skill appelle bien le vérificateur', () => {
    const ex = join(racine, '..', 'schemas', 'exemples');
    const script = join(racine, '..', '..', 'skill', 'planificateur-vacances', 'scripts', 'verify');
    const r = spawnSync(script, ['--planning', join(ex, 'planning.exemple.json'), '--contraintes', join(ex, 'contraintes.exemple.json')], { encoding: 'utf8' });
    expect(r.status).toBe(0);
  });
});
