import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { LIMITES } from '@pv/schemas/saisie';
import { ErreurHttp, exigerConnexion } from '../auth.ts';
import { maintenant } from '../db/index.ts';
import { ServiceSkill, slugCorrection, validerCorrection } from '../skill.ts';

const correctionSchema = z.string().refine((f) => ServiceSkill.estCorrection(f), 'Seuls les fichiers de correction sont modifiables.');

export default async function routesSkill(app: FastifyInstance) {
  const { db, skill, orchestrateur } = app.services;

  // ------------------------------------------------------------------ skill principal (lecture seule) + corrections

  app.get('/api/skill', async (req) => {
    exigerConnexion(req);
    return {
      principal: Object.entries(skill.fichiersPrincipaux()).map(([fichier, contenu]) => ({ fichier, contenu })),
      corrections: await skill.listeCorrections(),
      entete: skill.entete(),
      outils: Object.entries(skill.scriptsPrincipaux()).map(([fichier, contenu]) => ({ fichier, contenu })),
    };
  });

  app.get('/api/skill/correction', async (req) => {
    exigerConnexion(req);
    const { f } = z.object({ f: correctionSchema }).parse(req.query);
    const v = await skill.actif(f);
    if (!v) throw new ErreurHttp(404, 'Correction introuvable.', 'INTROUVABLE');
    return { fichier: v.fichier, contenu: v.contenu, versionId: v.id, creeLe: v.cree_le };
  });

  app.get('/api/skill/historique', async (req) => {
    exigerConnexion(req);
    const { f } = z.object({ f: correctionSchema }).parse(req.query);
    return skill.historique(f);
  });

  /** Crée une correction (à partir d'un titre) ou en enregistre une nouvelle version. */
  app.put('/api/skill/correction', async (req) => {
    const u = exigerConnexion(req);
    const corps = z
      .object({
        fichier: correctionSchema.optional(),
        titre: z.string().trim().min(3).max(80).optional(),
        contenu: z.string().min(1).max(LIMITES.fichierSkill),
        resume: z.string().trim().min(1, 'Résume ta modification en quelques mots.').max(200),
        versionBase: z.number().int().optional(),
      })
      .parse(req.body);
    const fichier = corps.fichier ?? (corps.titre ? slugCorrection(corps.titre) : null);
    if (!fichier) throw new ErreurHttp(400, 'Donne un titre à ta correction.', 'VALIDATION');
    const err = validerCorrection(corps.contenu);
    if (err) throw new ErreurHttp(400, err, 'CORRECTION_INVALIDE');
    if (!corps.fichier && (await skill.existe(fichier))) throw new ErreurHttp(409, 'Une correction porte déjà ce nom : choisis un autre titre.', 'CONFLIT');
    const actif = await skill.actif(fichier);
    if (corps.versionBase && actif && actif.id !== corps.versionBase) {
      throw new ErreurHttp(409, 'Quelqu\'un a modifié cette correction entre-temps. Recharge-la avant d\'enregistrer.', 'CONFLIT');
    }
    if (actif?.contenu === corps.contenu) throw new ErreurHttp(400, 'Aucun changement à enregistrer.', 'INCHANGE');
    return { ok: true, fichier, versionId: await skill.enregistrer(fichier, corps.contenu, u.id, corps.resume) };
  });

  app.delete('/api/skill/correction', async (req) => {
    const u = exigerConnexion(req);
    const { f } = z.object({ f: correctionSchema }).parse(req.query);
    await skill.retirer(f, u.id);
    return { ok: true };
  });

  /** L'IA propose une correction (nouvelle ou modifiée) ; rien n'est enregistré sans validation. */
  app.post('/api/skill/ia', async (req) => {
    const u = exigerConnexion(req);
    const corps = z.object({ fichier: correctionSchema.nullable().default(null), demande: z.string().trim().min(3).max(LIMITES.editionSkill) }).parse(req.body);
    const actif = corps.fichier ? await skill.actif(corps.fichier) : undefined;
    if (corps.fichier && !actif) throw new ErreurHttp(404, 'Correction introuvable.', 'INTROUVABLE');
    const r = await orchestrateur.editionSkill(u.id, corps.fichier ?? 'corrections/nouvelle.md', actif?.contenu ?? '', corps.demande);
    return { contenu: r.contenu, resume: r.resume, versionBase: actif?.id ?? null, avertissement: validerCorrection(r.contenu) };
  });

  app.post('/api/skill/versions/:id/restaurer', async (req) => {
    const u = exigerConnexion(req);
    const id = Number((req.params as { id: string }).id);
    const v = await db.selectFrom('skill_versions').select(['id', 'fichier']).where('id', '=', id).executeTakeFirst();
    if (!v || !ServiceSkill.estCorrection(v.fichier)) throw new ErreurHttp(404, 'Version introuvable.', 'INTROUVABLE');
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
