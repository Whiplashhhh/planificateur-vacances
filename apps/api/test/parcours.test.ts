import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import ical, { type VEvent } from 'node-ical';
import { Client, adminConnecte, attendre, creerApp, nouvelUtilisateur } from './aide.ts';

let app: FastifyInstance;
let admin: Client;
beforeAll(async () => { app = await creerApp(); admin = await adminConnecte(app); });
afterAll(async () => { await app.close(); });

const SAISIE = {
  texteLibre: 'Je veux réviser mes partiels et acheter les cadeaux.',
  objectifs: [
    { id: 'goal-revisions', type: 'reviser', label: 'Réviser', details: 'maths', dureeTotaleMinutes: 600, nombreDeFois: null, echeance: null },
    { id: 'goal-cadeaux', type: 'cadeaux', label: 'Cadeaux', details: '', dureeTotaleMinutes: null, nombreDeFois: 1, echeance: '2026-12-23' },
  ],
  contraintes: [{ id: 'c1', type: 'pas_avant_9h', label: 'Pas avant 9h', debut: null, fin: null }, { id: 'c2', type: 'repas', label: 'Pauses repas protégées', debut: null, fin: null }],
};

async function nouveauPlan(c: Client, texte = SAISIE.texteLibre) {
  const { id } = c.json(await c.req('POST', '/api/plans', { mode: 'officiel', anneeScolaire: '2026-2027', zone: 'B', code: 'noel' }));
  expect((await c.req('PATCH', `/api/plans/${id}`, { saisie: { ...SAISIE, texteLibre: texte } })).statusCode).toBe(200);
  return id as string;
}

async function jusquAuxRegles(c: Client, id: string) {
  expect((await c.req('POST', `/api/plans/${id}/envies/valider`)).statusCode).toBe(200);
  let d = await attendre(c, id);
  expect(d.plan.etat).toBe('questions');
  const questions = d.messages.filter((m: { type: string }) => m.type === 'question');
  expect(questions.length).toBeGreaterThanOrEqual(3);
  expect(questions[0].contenu).toHaveProperty('suggestions');
  const reponses = questions.map((q: { contenu: { id: string } }, i: number) => ({ questionId: q.contenu.id, texte: i === 0 ? 'vers 9h30' : i === 1 ? null : 'Non' }));
  expect((await c.req('POST', `/api/plans/${id}/reponses`, { reponses })).statusCode).toBe(200);
  d = await attendre(c, id);
  expect(d.plan.etat).toBe('recap_regles');
  return d;
}

describe('parcours complet (mode factice)', () => {
  it('période → envies → questions → règles → planning → refus → leçon → nouvelle version → acceptation → .ics', async () => {
    const c = await nouvelUtilisateur(app, admin, 'willem2');
    const id = await nouveauPlan(c);
    let d = c.json(await c.req('GET', `/api/plans/${id}`));
    expect(d.plan).toMatchObject({ etat: 'brouillon', debut: '2026-12-19', fin: '2027-01-03', texteDates: 'du samedi 19 décembre au dimanche 3 janvier inclus' });

    d = await jusquAuxRegles(c, id);
    expect(d.regles.lisibles.map((r: { texte: string }) => r.texte)).toContain('Rien avant 9h ni après 23h');
    expect(d.regles.lisibles.find((r: { type: string }) => r.type === 'echeance').texte).toBe('Cadeaux : terminé avant le mercredi 23/12 à 19h00');

    // L'utilisateur retire une règle à la main.
    const regles = d.regles.contraintes.regles.filter((r: { id: string }) => r.id !== 'r-trajet');
    expect((await c.req('PUT', `/api/plans/${id}/regles`, { regles, nonVerifiable: [] })).statusCode).toBe(200);
    // Une règle inventée est refusée.
    const inventee = await c.req('PUT', `/api/plans/${id}/regles`, { regles: [...regles, { id: 'x', type: 'meteo', params: {}, severity: 'bloquant', source: 'utilisateur', label: 'x' }], nonVerifiable: [] });
    expect(inventee.statusCode).toBe(400);

    expect((await c.req('POST', `/api/plans/${id}/generer`)).statusCode).toBe(200);
    d = await attendre(c, id);
    expect(d.plan.etat).toBe('propose');
    expect(d.version.rapport.ok).toBe(true);
    expect(d.version.planning.events.length).toBeGreaterThan(5);
    expect(d.progression.map((p: { message: string }) => p.message)).toEqual(expect.arrayContaining(['Je lis tes règles…', expect.stringMatching(/^Vérification : 2 chevauchements/), 'Vérification : tout est bon ✓']));

    // « Pas convaincu » → leçon
    expect((await c.req('POST', `/api/plans/${id}/refuser`, { texte: 'Trop de révisions le matin tôt, je préfère l\'après-midi.' })).statusCode).toBe(200);
    d = await attendre(c, id);
    expect(d.plan.etat).toBe('refuse');
    const lecons = c.json(await c.req('GET', '/api/lecons'));
    expect(lecons).toHaveLength(1);
    expect(lecons[0].markdown).toContain('Trop de révisions le matin tôt');
    expect(lecons[0].actif).toBe(true);

    // Nouvelle version
    await c.req('POST', `/api/plans/${id}/generer`);
    d = await attendre(c, id);
    expect(d.plan.etat).toBe('propose');
    expect(d.versions).toHaveLength(2);
    expect((await c.req('POST', `/api/plans/${id}/accepter`)).statusCode).toBe(200);

    // Export .ics, parsé par une bibliothèque iCalendar
    const r = await c.req('GET', `/api/plans/${id}/export.ics`);
    expect(r.headers['content-type']).toContain('text/calendar');
    expect(r.body).toContain('BEGIN:VTIMEZONE');
    expect(r.body).toContain('TZID:Europe/Paris');
    const evs = Object.values(ical.sync.parseICS(r.body)).filter((e) => e?.type === 'VEVENT') as VEvent[];
    expect(evs).toHaveLength(d.version.planning.events.length);
    const premier = d.version.planning.events[0];
    const e0 = evs.find((e) => e.uid === `${id}-${premier.id}@vacances.test`)!;
    expect(e0).toBeTruthy();
    expect(new Date(e0.start).toISOString()).toBe(new Date(premier.start).toISOString());
    expect(e0.summary).toBe(premier.title);
    // UID stables : un second export donne les mêmes UID (pas de doublons au réimport)
    const r2 = await c.req('GET', `/api/plans/${id}/export.ics`);
    const uids = (s: string) => [...s.matchAll(/^UID:(.+)$/gm)].map((m) => m[1].trim()).sort();
    expect(uids(r2.body)).toEqual(uids(r.body));

    // Restauration de la version 1
    expect((await c.req('POST', `/api/plans/${id}/versions/1/restaurer`)).statusCode).toBe(200);
    expect(c.json(await c.req('GET', `/api/plans/${id}`)).plan.versionCourante).toBe(1);

    const appels = admin.json(await admin.req('GET', '/api/admin/appels'));
    expect(appels.filter((a: { pseudo: string }) => a.pseudo === 'willem2').map((a: { type: string }) => a.type).sort())
      .toEqual(['formalisation', 'generation', 'generation', 'lecon', 'questions', 'questions']);
    expect(appels[0].tokens_sortie).toBeGreaterThan(0);
  });

  it('boucle de relance : la vérification du backend renvoie l\'IA corriger', async () => {
    const c = await nouvelUtilisateur(app, admin, 'relance');
    const id = await nouveauPlan(c, 'Test #relance');
    await jusquAuxRegles(c, id);
    await c.req('POST', `/api/plans/${id}/generer`);
    const d = await attendre(c, id);
    expect(d.plan.etat).toBe('propose');
    expect(d.version.relances).toBe(1);
    expect(d.progression.map((p: { message: string }) => p.message)).toEqual(expect.arrayContaining([expect.stringMatching(/^Contrôle final : \d+ points? à corriger, je relance \(essai 1\/3\)/)]));
    const appels = admin.json(await admin.req('GET', '/api/admin/appels'));
    expect(appels.some((a: { pseudo: string; type: string; relance_num: number }) => a.pseudo === 'relance' && a.type === 'relance' && a.relance_num === 1)).toBe(true);
  });

  it('cas impossible → assouplissement en un clic → planning', async () => {
    const c = await nouvelUtilisateur(app, admin, 'impossible');
    const id = await nouveauPlan(c, 'Test #impossible');
    await jusquAuxRegles(c, id);
    await c.req('POST', `/api/plans/${id}/generer`);
    let d = await attendre(c, id);
    expect(d.plan.etat).toBe('impossible');
    expect(d.version.impossible.explication).toBeTruthy();
    expect(d.version.impossible.assouplissements.length).toBeGreaterThanOrEqual(1);
    expect((await c.req('POST', `/api/plans/${id}/assouplir`, { index: 0 })).statusCode).toBe(200);
    d = await attendre(c, id);
    expect(d.plan.etat).toBe('propose');
    expect(d.regles.numero).toBe(2);
  });
});

describe('contrôle d\'accès', () => {
  it('un utilisateur ne voit jamais le planning d\'un autre, même en devinant l\'id', async () => {
    const a = await nouvelUtilisateur(app, admin, 'alice');
    const b = await nouvelUtilisateur(app, admin, 'bob');
    const id = await nouveauPlan(a);
    for (const [m, url, body] of [
      ['GET', `/api/plans/${id}`], ['PATCH', `/api/plans/${id}`, { titre: 'piraté' }], ['DELETE', `/api/plans/${id}`],
      ['GET', `/api/plans/${id}/export.ics`], ['GET', `/api/plans/${id}/flux`], ['POST', `/api/plans/${id}/envies/valider`],
      ['POST', `/api/plans/${id}/generer`], ['POST', `/api/plans/${id}/dupliquer`],
    ] as const) {
      expect((await b.req(m, url, body)).statusCode, `${m} ${url}`).toBe(404);
    }
    expect(b.json(await b.req('GET', '/api/plans'))).toEqual([]);
    expect((await new Client(app).req('GET', `/api/plans/${id}`)).statusCode).toBe(401);
    // Les leçons sont privées aussi.
    expect((await b.req('PATCH', '/api/lecons/1', { actif: false })).statusCode).toBe(404);
  });
  it('les entrées sont validées (taille, format)', async () => {
    const a = await nouvelUtilisateur(app, admin, 'carole');
    const id = await nouveauPlan(a);
    const r = await a.req('PATCH', `/api/plans/${id}`, { saisie: { texteLibre: 'x'.repeat(5000), objectifs: [], contraintes: [] } });
    expect(r.statusCode).toBe(400);
    expect((await a.req('POST', '/api/plans', { mode: 'perso', debut: '2026-12-20', fin: '2027-06-20' })).statusCode).toBe(400);
  });
});

describe('quotas', () => {
  it('limite par compte : message clair, tracé à part, compteur visible', async () => {
    await admin.req('PUT', '/api/admin/reglages', { quotaUtilisateur: 2 });
    const c = await nouvelUtilisateur(app, admin, 'quota');
    const id = await nouveauPlan(c);
    await c.req('POST', `/api/plans/${id}/envies/valider`);
    let d = await attendre(c, id);
    expect(c.json(await c.req('GET', '/api/auth/moi')).quota).toMatchObject({ utilises: 1, restants: 1 });
    const q = d.messages.filter((m: { type: string }) => m.type === 'question');
    await c.req('POST', `/api/plans/${id}/reponses`, { reponses: q.map((x: { contenu: { id: string } }) => ({ questionId: x.contenu.id, texte: 'oui' })) });
    d = await attendre(c, id);
    // 2e tour de questions (appel 2) → ready → formalisation (appel 3) refusée
    expect(d.plan.etat).toBe('erreur');
    expect(d.plan.erreur).toContain('Elles reviennent à minuit');
    const appels = admin.json(await admin.req('GET', '/api/admin/appels?statut=quota'));
    expect(appels.some((a: { pseudo: string }) => a.pseudo === 'quota')).toBe(true);
    expect(c.json(await c.req('GET', '/api/auth/moi')).quota.restants).toBe(0);
    await admin.req('PUT', '/api/admin/reglages', { quotaUtilisateur: 20 });
    // Après relèvement du quota, « Réessayer » reprend à l'étape en erreur.
    await c.req('POST', `/api/plans/${id}/reessayer`);
    d = await attendre(c, id);
    expect(d.plan.etat).toBe('recap_regles');
  });
});
