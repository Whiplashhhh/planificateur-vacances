import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { strToU8, zipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ErreurHttp, exigerAdmin, genererCodeInvitation, normaliserCode, sha256 } from '../auth.ts';
import { maintenant } from '../db/index.ts';
import { ecrireReglages, lireReglages, jourParis } from '../quotas.ts';

export default async function routesAdmin(app: FastifyInstance) {
  const { db, config, skill } = app.services;

  // ------------------------------------------------------------------ invitations

  app.get('/api/admin/invitations', async (req) => {
    exigerAdmin(req);
    return db
      .selectFrom('invite_codes')
      .leftJoin('users as u', 'u.id', 'invite_codes.utilise_par')
      .leftJoin('users as c', 'c.id', 'invite_codes.cree_par')
      .select(['invite_codes.id', 'indice', 'note', 'invite_codes.cree_le', 'utilise_le', 'revoque_le', 'u.pseudo as utilisePar', 'c.pseudo as creePar'])
      .orderBy('invite_codes.id', 'desc')
      .execute();
  });

  app.post('/api/admin/invitations', async (req) => {
    const admin = exigerAdmin(req);
    const { note } = z.object({ note: z.string().trim().max(80).default('') }).parse(req.body ?? {});
    const code = genererCodeInvitation();
    await db.insertInto('invite_codes').values({
      code_hash: sha256(normaliserCode(code)), indice: code.slice(-4), note, cree_par: admin.id, cree_le: maintenant(),
    }).execute();
    // Le code en clair n'est renvoyé qu'une seule fois et n'est jamais journalisé.
    return { code };
  });

  app.post('/api/admin/invitations/:id/revoquer', async (req) => {
    exigerAdmin(req);
    const id = Number((req.params as { id: string }).id);
    const r = await db.updateTable('invite_codes').set({ revoque_le: maintenant() }).where('id', '=', id).where('utilise_par', 'is', null).where('revoque_le', 'is', null).executeTakeFirst();
    if (!Number(r.numUpdatedRows)) throw new ErreurHttp(409, 'Ce code est déjà utilisé ou révoqué.', 'TRANSITION');
    return { ok: true };
  });

  // ------------------------------------------------------------------ comptes

  app.get('/api/admin/utilisateurs', async (req) => {
    exigerAdmin(req);
    const jour = jourParis();
    const users = await db.selectFrom('users').select(['id', 'pseudo', 'identifiant', 'role', 'actif', 'cree_le', 'derniere_connexion']).orderBy('id').execute();
    const out = [];
    for (const u of users) {
      const n = await db.selectFrom('ai_calls').select((eb) => eb.fn.countAll<number>().as('n')).where('user_id', '=', u.id).where('jour', '=', jour).where('statut', '!=', 'quota').executeTakeFirst();
      const plans = await db.selectFrom('plans').select((eb) => eb.fn.countAll<number>().as('n')).where('user_id', '=', u.id).executeTakeFirst();
      out.push({ ...u, actif: !!u.actif, appelsAujourdhui: Number(n?.n ?? 0), plans: Number(plans?.n ?? 0) });
    }
    return out;
  });

  app.patch('/api/admin/utilisateurs/:id', async (req) => {
    const admin = exigerAdmin(req);
    const id = Number((req.params as { id: string }).id);
    const { actif } = z.object({ actif: z.boolean() }).parse(req.body);
    if (id === admin.id && !actif) throw new ErreurHttp(400, 'Tu ne peux pas désactiver ton propre compte.', 'INTERDIT');
    await db.updateTable('users').set({ actif: actif ? 1 : 0 }).where('id', '=', id).execute();
    if (!actif) await db.deleteFrom('sessions').where('user_id', '=', id).execute();
    return { ok: true };
  });

  // ------------------------------------------------------------------ journal des appels IA

  app.get('/api/admin/appels', async (req) => {
    exigerAdmin(req);
    const q = z
      .object({
        user: z.coerce.number().int().optional(),
        du: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        au: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        statut: z.string().max(30).optional(),
        limite: z.coerce.number().int().min(1).max(500).default(200),
      })
      .parse(req.query);
    let r = db
      .selectFrom('ai_calls')
      .innerJoin('users', 'users.id', 'ai_calls.user_id')
      .leftJoin('plans', 'plans.id', 'ai_calls.plan_id')
      .select(['ai_calls.id', 'users.pseudo', 'ai_calls.user_id', 'ai_calls.plan_id', 'plans.titre as planTitre', 'type', 'statut', 'modele', 'debut', 'jour', 'duree_ms', 'tokens_entree', 'tokens_cache', 'tokens_sortie', 'tokens_raisonnement', 'relance_num', 'code_erreur'])
      .orderBy('ai_calls.id', 'desc')
      .limit(q.limite);
    if (q.user) r = r.where('ai_calls.user_id', '=', q.user);
    if (q.du) r = r.where('jour', '>=', q.du);
    if (q.au) r = r.where('jour', '<=', q.au);
    if (q.statut) r = r.where('statut', '=', q.statut as never);
    return r.execute();
  });

  app.get('/api/admin/stats', async (req) => {
    exigerAdmin(req);
    const { jours } = z.object({ jours: z.coerce.number().int().min(1).max(90).default(14) }).parse(req.query);
    const depuis = jourParis(new Date(Date.now() - (jours - 1) * 86_400_000));
    const lignes = await db
      .selectFrom('ai_calls')
      .innerJoin('users', 'users.id', 'ai_calls.user_id')
      .select(['jour', 'users.pseudo', (eb) => eb.fn.countAll<number>().as('n'), (eb) => eb.fn.sum<number>('tokens_sortie').as('sortie'), (eb) => eb.fn.sum<number>('tokens_entree').as('entree')])
      .where('jour', '>=', depuis)
      .where('statut', '!=', 'quota')
      .groupBy(['jour', 'users.pseudo'])
      .orderBy('jour')
      .execute();
    const parStatut = await db
      .selectFrom('ai_calls')
      .select(['statut', (eb) => eb.fn.countAll<number>().as('n')])
      .where('jour', '>=', depuis)
      .groupBy('statut')
      .execute();
    return { depuis, jours, lignes: lignes.map((l) => ({ ...l, n: Number(l.n), sortie: Number(l.sortie ?? 0), entree: Number(l.entree ?? 0) })), parStatut: parStatut.map((s) => ({ ...s, n: Number(s.n) })) };
  });

  // ------------------------------------------------------------------ réglages (quotas)

  app.get('/api/admin/reglages', async (req) => {
    exigerAdmin(req);
    return lireReglages(db, config);
  });

  app.put('/api/admin/reglages', async (req) => {
    exigerAdmin(req);
    const r = z
      .object({
        quotaUtilisateur: z.number().int().min(1).max(500),
        quotaGlobal: z.number().int().min(1).max(2000),
        maxSimultaneGlobal: z.number().int().min(1).max(4),
        maxSimultaneUtilisateur: z.number().int().min(1).max(2),
      })
      .partial()
      .parse(req.body);
    await ecrireReglages(db, r);
    return lireReglages(db, config);
  });

  // ------------------------------------------------------------------ export du skill actif

  app.get('/api/admin/skill/export', async (req, rep) => {
    exigerAdmin(req);
    // Skill principal (dépôt) + corrections actives : de quoi reverser une amélioration dans le dépôt à la main.
    const fichiers = { ...skill.fichiersPrincipaux(), ...(await skill.correctionsActives()) };
    const zip: Record<string, Uint8Array> = {};
    for (const [nom, contenu] of Object.entries(fichiers)) zip[`planificateur-vacances/${nom}`] = strToU8(contenu);
    try {
      zip['planificateur-vacances/scripts/verify'] = new Uint8Array(readFileSync(join(config.SKILL_DIR, 'scripts', 'verify')));
    } catch {
      /* script absent : on exporte quand même le Markdown */
    }
    const date = maintenant().slice(0, 10);
    return rep
      .header('content-type', 'application/zip')
      .header('content-disposition', `attachment; filename="skill-planificateur-vacances-${date}.zip"`)
      .send(Buffer.from(zipSync(zip)));
  });
}
