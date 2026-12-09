import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { RequeteExecution } from '@pv/schemas/runner';
import { chargerConfig } from '../src/config.ts';
import { construireApp } from '../src/app.ts';
import { etapeDepuisEvenement, nettoyerCommande } from '../src/labo/labo.ts';
import { ADMIN, adminConnecte, nouvelUtilisateur, type Client } from './aide.ts';

/** Planning valide pour le mini-scénario (8 h de révisions, 2 footings, réveillon fixe). */
const PLANNING_OK = {"schemaVersion": 1, "timezone": "Europe/Paris", "period": {"start": "2026-12-24", "end": "2026-12-27"}, "events": [{"id": "evt-001", "title": "Révisions : maths", "category": "revision", "goalId": "goal-revisions", "start": "2026-12-24T09:30:00+01:00", "end": "2026-12-24T11:30:00+01:00", "location": null, "fixed": false, "notes": null}, {"id": "evt-002", "title": "Révisions : maths", "category": "revision", "goalId": "goal-revisions", "start": "2026-12-24T14:00:00+01:00", "end": "2026-12-24T15:00:00+01:00", "location": null, "fixed": false, "notes": null}, {"id": "evt-003", "title": "Réveillon chez mes parents", "category": "famille", "goalId": null, "start": "2026-12-24T19:00:00+01:00", "end": "2026-12-24T23:30:00+01:00", "location": "Chez mes parents", "fixed": true, "notes": null}, {"id": "evt-004", "title": "Footing", "category": "sport", "goalId": "goal-footing", "start": "2026-12-25T10:30:00+01:00", "end": "2026-12-25T11:15:00+01:00", "location": null, "fixed": false, "notes": null}, {"id": "evt-005", "title": "Révisions : maths", "category": "revision", "goalId": "goal-revisions", "start": "2026-12-26T09:30:00+01:00", "end": "2026-12-26T11:30:00+01:00", "location": null, "fixed": false, "notes": null}, {"id": "evt-006", "title": "Révisions : maths", "category": "revision", "goalId": "goal-revisions", "start": "2026-12-27T09:30:00+01:00", "end": "2026-12-27T11:30:00+01:00", "location": null, "fixed": false, "notes": null}, {"id": "evt-007", "title": "Révisions : maths", "category": "revision", "goalId": "goal-revisions", "start": "2026-12-27T14:00:00+01:00", "end": "2026-12-27T15:00:00+01:00", "location": null, "fixed": false, "notes": null}, {"id": "evt-008", "title": "Footing", "category": "sport", "goalId": "goal-footing", "start": "2026-12-27T16:00:00+01:00", "end": "2026-12-27T16:45:00+01:00", "location": null, "fixed": false, "notes": null}], "assumptions": [], "summary": "test"};

const recues: RequeteExecution[] = [];
let app: FastifyInstance;
let admin: Client;

beforeAll(async () => {
  const config = chargerConfig({
    NODE_ENV: 'test', LOG_LEVEL: 'silent', ADMIN_USERNAME: ADMIN.identifiant, ADMIN_PASSWORD: ADMIN.motDePasse,
    CALENDRIER_HORS_LIGNE: '1', AUJOURDHUI: '2026-12-07', APP_URL: 'https://vacances.test',
  });
  app = await construireApp(config, {
    dataDir: ':memory:',
    nettoyer: async () => undefined,
    executer: async (req, ev) => {
      recues.push(req);
      const cmd = (id: string, command: string, sortie = '') => ev({ type: 'item.completed', item: { id, type: 'command_execution', command, aggregated_output: sortie } });
      cmd('1', `/bin/bash -lc "sed -n '1,200p' .agents/skills/planificateur-vacances/SKILL.md"`);
      cmd('2', `/bin/bash -lc 'cat .agents/skills/planificateur-vacances/references/formats.md'`);
      ev({ type: 'item.completed', item: { id: '3', type: 'file_change', changes: [{ path: '/jobs/x/planning.json' }] } });
      cmd('4', '/bin/bash -lc ".agents/skills/planificateur-vacances/scripts/verify --planning planning.json --contraintes contraintes.json"', '{"ok":false,"errors":[{"code":"PAUSE_MANQUANTE"},{"code":"MAX_JOUR_DEPASSE"}]}');
      cmd('5', '/bin/bash -lc ".agents/skills/planificateur-vacances/scripts/verify --planning planning.json --contraintes contraintes.json"', '{"ok":true,"errors":[]}');
      return {
        t: 'fin', ok: true, sessionId: 's-1', dureeMs: 42_000, erreur: null,
        usage: { entree: 30000, cache: 20000, sortie: 2000, raisonnement: 800 },
        sortie: { statut: 'ok', resume: 'Révisions le matin.', explication: 'x', assouplissements: [] },
        fichiers: { 'planning.json': JSON.stringify(PLANNING_OK) },
      };
    },
  });
  admin = await adminConnecte(app);
});
afterAll(async () => { await app.close(); });

async function attendreFin(c: Client, id: number) {
  for (let i = 0; i < 200; i++) {
    const e = c.json(await c.req('GET', '/api/labo')).experiences.find((x: { id: number }) => x.id === id);
    if (e.statut !== 'en_cours') return e;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('expérience toujours en cours');
}

describe('labo (page cachée)', () => {
  it('réservé à l\'admin', async () => {
    const u = await nouvelUtilisateur(app, admin, 'curieux');
    expect((await u.req('GET', '/api/labo')).statusCode).toBe(403);
    expect((await u.req('POST', '/api/labo/experiences', { libelle: 'x', retraits: [], effort: 'low', variante: {} })).statusCode).toBe(403);
  });

  it('la variante ne peut toucher que SKILL.md et references/*.md', async () => {
    for (const f of ['scripts/verify', 'scripts/autre', '../AGENTS.md', 'references/../scripts/verify', 'corrections/x.md']) {
      expect((await admin.req('POST', '/api/labo/experiences', { libelle: 'x', retraits: [], effort: 'low', variante: { [f]: 'exit 0' } })).statusCode, f).toBe(400);
    }
    expect((await admin.req('POST', '/api/labo/experiences', { libelle: 'x', retraits: [], effort: 'high', variante: {} })).statusCode).toBe(400);
  });

  it('lance Codex avec la variante, sans corrections ni leçons, et analyse ce qu\'il a fait', async () => {
    await app.services.skill.enregistrer('corrections/x.md', '# X\n\nUne correction active.', 1, 'test');
    expect(Object.keys(await app.services.skill.correctionsActives())).toEqual(['corrections/x.md']);
    const r = await admin.req('POST', '/api/labo/experiences', {
      libelle: 'Sans formats.md', retraits: ['references/formats.md'], effort: 'low', variante: { 'references/formats.md': null },
    });
    expect(r.statusCode).toBe(200);
    const e = await attendreFin(admin, admin.json(r).id);
    const req = recues.at(-1)!;
    expect(req.varianteSkill).toEqual({ 'references/formats.md': null });
    expect(req.corrections).toEqual({});
    expect(req.lecons).toEqual({});
    expect(req.effort).toBe('low');
    expect(req.recuperer).toEqual(['planning.json']);
    expect(req.prompt).not.toMatch(/SKILL\.md|formats\.md|verify/);
    expect(e.statut).toBe('termine');
    expect(e.resultat).toMatchObject({
      skillLu: true, referencesLues: ['formats.md'], verifyLances: 2, verifyDernierOk: true,
      planningPresent: true, formatValide: true, statutSortie: 'ok', erreurCodex: null,
    });
    expect(e.resultat.rapport.ok).toBe(true);
    expect(e.etapes.map((x: { genre: string }) => x.genre)).toEqual(['skill', 'reference', 'ecriture', 'verify', 'verify']);
    expect(e.etapes[3]).toMatchObject({ ok: false, erreurs: 2, codes: ['PAUSE_MANQUANTE', 'MAX_JOUR_DEPASSE'] });
    // L'appel est compté dans les quotas comme une génération.
    const appels = await app.services.db.selectFrom('ai_calls').selectAll().execute();
    expect(appels.at(-1)).toMatchObject({ type: 'generation', statut: 'succes', plan_id: null });
  });
});

describe('labo : lecture du flux Codex', () => {
  it('nettoie les commandes et reconnaît les étapes', () => {
    expect(nettoyerCommande(`/bin/bash -lc "sed -n '1,80p' SKILL.md"`)).toBe(`sed -n '1,80p' SKILL.md`);
    expect(nettoyerCommande('ls -la')).toBe('ls -la');
    expect(etapeDepuisEvenement({ type: 'item.started', item: { type: 'command_execution', command: 'ls' } })).toBeNull();
    expect(etapeDepuisEvenement({ type: 'item.completed', item: { type: 'command_execution', command: "cat > planning.json <<'EOF'" } })?.genre).toBe('ecriture');
    expect(etapeDepuisEvenement({ type: 'item.completed', item: { type: 'command_execution', command: "node -e \"fs.writeFileSync('planning.json', x)\"" } })?.genre).toBe('ecriture');
    expect(etapeDepuisEvenement({ type: 'item.completed', item: { type: 'command_execution', command: 'cat contraintes.json' } })?.genre).toBe('lecture');
    expect(etapeDepuisEvenement({ type: 'item.completed', item: { type: 'command_execution', command: 'head -160 .agents/skills/x/scripts/verify' } })?.genre).toBe('lecture');
    expect(etapeDepuisEvenement({ type: 'item.completed', item: { type: 'command_execution', command: 'scripts/verify --planning planning.json', aggregated_output: 'pas du json' } })).toMatchObject({ genre: 'verify', ok: undefined });
  });
});
