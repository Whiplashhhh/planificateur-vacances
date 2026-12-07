import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { LIMITES } from '@pv/schemas/saisie';
import { ErreurHttp, exigerConnexion } from '../auth.ts';
import { maintenant } from '../db/index.ts';
import { ServiceSkill, validerFrontmatter } from '../skill.ts';

const fichierSchema = z.string().refine((f) => ServiceSkill.fichierModifiable(f), 'Fichier non modifiable depuis l\'appli.');

export default async function routesSkill(app: FastifyInstance) {
  const { db, skill, orchestrateur } = app.services;

  // ------------------------------------------------------------------ skill (commun à tous)

  app.get('/api/skill', async (req) => {
    exigerConnexion(req);
    return { fichiers: await skill.liste(), scripts: ['scripts/verify'] };
  });

  app.get('/api/skill/fichier', async (req) => {
    exigerConnexion(req);
    const { f } = z.object({ f: fichierSchema }).parse(req.query);
    const v = await skill.actif(f);
    if (!v) throw new ErreurHttp(404, 'Fichier introuvable.', 'INTROUVABLE');
    return { fichier: v.fichier, contenu: v.contenu, versionId: v.id, creeLe: v.cree_le };
  });

  app.get('/api/skill/historique', async (req) => {
    exigerConnexion(req);
    const { f } = z.object({ f: fichierSchema }).parse(req.query);
    return skill.historique(f);
  });

  app.put('/api/skill/fichier', async (req) => {
    const u = exigerConnexion(req);
    const corps = z
      .object({ fichier: fichierSchema, contenu: z.string().min(1).max(LIMITES.fichierSkill), resume: z.string().trim().min(1, 'Résume ta modification en quelques mots.').max(200), versionBase: z.number().int().optional() })
      .parse(req.body);
    if (corps.fichier === 'SKILL.md') {
      const err = validerFrontmatter(corps.contenu);
      if (err) throw new ErreurHttp(400, err, 'FRONTMATTER');
    }
    const actif = await skill.actif(corps.fichier);
    if (corps.versionBase && actif && actif.id !== corps.versionBase) {
      throw new ErreurHttp(409, 'Quelqu\'un a modifié ce fichier entre-temps. Recharge-le avant d\'enregistrer.', 'CONFLIT');
    }
    if (actif?.contenu === corps.contenu) throw new ErreurHttp(400, 'Aucun changement à enregistrer.', 'INCHANGE');
    const id = await skill.enregistrer(corps.fichier, corps.contenu, u.id, corps.resume);
    return { ok: true, versionId: id };
  });

  app.post('/api/skill/ia', async (req) => {
    const u = exigerConnexion(req);
    const corps = z.object({ fichier: fichierSchema, demande: z.string().trim().min(3).max(LIMITES.editionSkill) }).parse(req.body);
    const actif = await skill.actif(corps.fichier);
    if (!actif) throw new ErreurHttp(404, 'Fichier introuvable.', 'INTROUVABLE');
    const r = await orchestrateur.editionSkill(u.id, corps.fichier, actif.contenu, corps.demande);
    const avertissement = corps.fichier === 'SKILL.md' ? validerFrontmatter(r.contenu) : null;
    return { contenu: r.contenu, resume: r.resume, versionBase: actif.id, avertissement };
  });

  app.post('/api/skill/versions/:id/restaurer', async (req) => {
    const u = exigerConnexion(req);
    const id = Number((req.params as { id: string }).id);
    const v = await db.selectFrom('skill_versions').select(['id', 'fichier']).where('id', '=', id).executeTakeFirst();
    if (!v || !ServiceSkill.fichierModifiable(v.fichier)) throw new ErreurHttp(404, 'Version introuvable.', 'INTROUVABLE');
    return { ok: true, versionId: await skill.restaurer(id, u.id) };
  });

  // ------------------------------------------------------------------ leçons (propres à chaque compte)

  app.get('/api/lecons', async (req) => {
    const u = exigerConnexion(req);
    const lecons = await db
      .selectFrom('feedback_lessons')
      .leftJoin('plans', 'plans.id', 'feedback_lessons.plan_id')
      .select(['feedback_lessons.id', 'feedback_lessons.titre', 'markdown', 'actif', 'texte_origine', 'feedback_lessons.cree_le', 'feedback_lessons.maj_le', 'plan_id', 'plan_version', 'plans.titre as planTitre'])
      .where('feedback_lessons.user_id', '=', u.id)
      .orderBy('feedback_lessons.id', 'desc')
      .execute();
    return lecons.map((l) => ({ ...l, actif: !!l.actif }));
  });

  async function leconDe(userId: number, id: number) {
    const l = await db.selectFrom('feedback_lessons').selectAll().where('id', '=', id).where('user_id', '=', userId).executeTakeFirst();
    if (!l) throw new ErreurHttp(404, 'Leçon introuvable.', 'INTROUVABLE');
    return l;
  }

  app.patch('/api/lecons/:id', async (req) => {
    const u = exigerConnexion(req);
    const l = await leconDe(u.id, Number((req.params as { id: string }).id));
    const corps = z.object({ titre: z.string().trim().min(1).max(120).optional(), markdown: z.string().min(1).max(LIMITES.lecon).optional(), actif: z.boolean().optional() }).parse(req.body);
    await db.updateTable('feedback_lessons').set({
      ...(corps.titre !== undefined ? { titre: corps.titre } : {}),
      ...(corps.markdown !== undefined ? { markdown: corps.markdown } : {}),
      ...(corps.actif !== undefined ? { actif: corps.actif ? 1 : 0 } : {}),
      maj_le: maintenant(),
    }).where('id', '=', l.id).execute();
    return { ok: true };
  });

  app.delete('/api/lecons/:id', async (req) => {
    const u = exigerConnexion(req);
    const l = await leconDe(u.id, Number((req.params as { id: string }).id));
    await db.deleteFrom('feedback_lessons').where('id', '=', l.id).execute();
    return { ok: true };
  });
}
