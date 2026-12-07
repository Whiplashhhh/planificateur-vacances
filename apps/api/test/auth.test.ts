import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ADMIN, Client, adminConnecte, creerApp, nouvelUtilisateur } from './aide.ts';
import { genererCodeInvitation, motDePasseRobuste } from '../src/auth.ts';

let app: FastifyInstance;
beforeAll(async () => { app = await creerApp(); });
afterAll(async () => { await app.close(); });

describe('authentification', () => {
  it('admin initial créé depuis le .env, connexion et /moi', async () => {
    const c = await adminConnecte(app);
    const moi = c.json(await c.req('GET', '/api/auth/moi'));
    expect(moi.utilisateur).toMatchObject({ identifiant: 'admin', role: 'admin' });
    expect(moi.quota).toMatchObject({ limite: 20, restants: 20 });
    expect(c.cookies.pv_session).toBeTruthy();
  });
  it('cookie de session HttpOnly, Secure, SameSite=Lax', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/connexion', payload: { identifiant: ADMIN.identifiant, motDePasse: ADMIN.motDePasse }, headers: { 'x-csrf-token': 'x' } });
    const s = r.cookies.find((c) => c.name === 'pv_session')!;
    expect(s).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' });
    expect(r.headers['content-security-policy']).toContain("default-src 'self'");
  });
  it('mauvais mot de passe → 401 générique, puis limitation des tentatives', async () => {
    const c = new Client(app);
    const r = await c.connexion('admin', 'faux');
    expect(r.statusCode).toBe(401);
    expect(c.json(r).erreur).toBe('Identifiant ou mot de passe incorrect.');
    for (let i = 0; i < 8; i++) await c.connexion('victime', 'faux');
    expect((await c.connexion('victime', 'faux')).statusCode).toBe(429);
  });
  it('CSRF : écriture sans en-tête refusée, jeton faux refusé', async () => {
    const c = await adminConnecte(app);
    const sans = await app.inject({ method: 'POST', url: '/api/plans', payload: {}, headers: { cookie: `pv_session=${c.cookies.pv_session}` } });
    expect(sans.statusCode).toBe(403);
    const faux = await c.req('POST', '/api/plans', { mode: 'perso', debut: '2026-12-20', fin: '2026-12-22' }, { 'x-csrf-token': 'nimporte' });
    expect(faux.statusCode).toBe(403);
  });
  it('robustesse des mots de passe', () => {
    expect(motDePasseRobuste('court')).toBeTruthy();
    expect(motDePasseRobuste('toutenminuscules')).toBeTruthy();
    expect(motDePasseRobuste('Bien-Robuste-42')).toBeNull();
  });
  it('déconnexion', async () => {
    const c = await adminConnecte(app);
    await c.req('POST', '/api/auth/deconnexion');
    expect(c.json(await c.req('GET', '/api/auth/moi')).utilisateur).toBeNull();
  });
});

describe('invitations', () => {
  it('codes longs, aléatoires', () => {
    const a = genererCodeInvitation();
    expect(a).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    expect(genererCodeInvitation()).not.toBe(a);
  });
  it('inscription avec code, usage unique, code révoqué, identifiant pris', async () => {
    const admin = await adminConnecte(app);
    const { code } = admin.json(await admin.req('POST', '/api/admin/invitations', { note: 'prof' }));
    const c = new Client(app);
    const faible = await c.req('POST', '/api/auth/inscription', { code, pseudo: 'Prof', identifiant: 'prof', motDePasse: 'faible' });
    expect(faible.statusCode).toBe(400);
    const ok = await c.req('POST', '/api/auth/inscription', { code: code.toLowerCase().replace(/-/g, ' '), pseudo: 'Prof', identifiant: 'Prof', motDePasse: 'Prof-Solide-2026' });
    expect(ok.statusCode).toBe(200);
    expect(c.json(await c.req('GET', '/api/auth/moi')).utilisateur).toMatchObject({ identifiant: 'prof', role: 'user' });
    const reutilise = await new Client(app).req('POST', '/api/auth/inscription', { code, pseudo: 'X', identifiant: 'autre', motDePasse: 'Prof-Solide-2026' });
    expect(reutilise.statusCode).toBe(400);
    const { code: code2 } = admin.json(await admin.req('POST', '/api/admin/invitations', { note: 'x' }));
    expect((await new Client(app).req('POST', '/api/auth/inscription', { code: code2, pseudo: 'X', identifiant: 'prof', motDePasse: 'Prof-Solide-2026' })).statusCode).toBe(409);
    const liste = admin.json(await admin.req('GET', '/api/admin/invitations'));
    const inv2 = liste.find((i: { indice: string }) => i.indice === code2.slice(-4));
    expect((await admin.req('POST', `/api/admin/invitations/${inv2.id}/revoquer`)).statusCode).toBe(200);
    expect((await new Client(app).req('POST', '/api/auth/inscription', { code: code2, pseudo: 'Y', identifiant: 'yann', motDePasse: 'Prof-Solide-2026' })).statusCode).toBe(400);
    const utilise = liste.find((i: { note: string }) => i.note === 'prof');
    expect(utilise.utilisePar).toBe('Prof');
    expect(JSON.stringify(liste)).not.toContain(code);
  });
  it('un utilisateur ne peut pas accéder à l\'admin ; un compte désactivé ne peut plus se connecter', async () => {
    const admin = await adminConnecte(app);
    const u = await nouvelUtilisateur(app, admin, 'membre1');
    expect((await u.req('GET', '/api/admin/utilisateurs')).statusCode).toBe(403);
    expect((await u.req('POST', '/api/admin/invitations', {})).statusCode).toBe(403);
    const users = admin.json(await admin.req('GET', '/api/admin/utilisateurs'));
    const id = users.find((x: { identifiant: string }) => x.identifiant === 'membre1').id;
    await admin.req('PATCH', `/api/admin/utilisateurs/${id}`, { actif: false });
    expect(u.json(await u.req('GET', '/api/auth/moi')).utilisateur).toBeNull();
    expect((await new Client(app).connexion('membre1', 'Mot-de-passe-42')).statusCode).toBe(403);
  });
});
