import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Contraintes, Planning, Rapport, Regle } from '@pv/schemas';
import { CATEGORIES, TYPES_REGLES, validerParams } from '@pv/schemas';
import { LIMITES, type Saisie } from '@pv/schemas/saisie';
import { decrireRegle, verifier, verifierContraintes } from '@pv/verificateur';
import { ErreurHttp, exigerConnexion } from '../auth.ts';
import { maintenant } from '../db/index.ts';
import type { EtatPlan, Plan } from '../db/types.ts';
import { nbJours, texteDates, type Zone } from '../calendrier/index.ts';
import { MAX_TOURS_QUESTIONS, verifierTransition, LIBELLES_ETATS } from '../plans/etats.ts';
import { genererIcs, nomFichierIcs } from '../plans/ics.ts';
import type { EvenementPlan } from '../ia/orchestrateur.ts';

const saisieSchema = z.object({
  texteLibre: z.string().max(LIMITES.texteLibre).default(''),
  objectifs: z
    .array(
      z.object({
        id: z.string().regex(/^goal-[a-z0-9-]{1,40}$/),
        type: z.string().max(30),
        label: z.string().trim().min(1).max(LIMITES.label),
        details: z.string().max(LIMITES.details).default(''),
        dureeTotaleMinutes: z.number().int().min(15).max(20000).nullable().default(null),
        nombreDeFois: z.number().int().min(1).max(100).nullable().default(null),
        echeance: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
      }),
    )
    .max(LIMITES.objectifs)
    .default([]),
  contraintes: z
    .array(
      z.object({
        id: z.string().max(40),
        type: z.string().max(30),
        label: z.string().trim().min(1).max(LIMITES.label),
        debut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
        fin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
      }),
    )
    .max(LIMITES.contraintes)
    .default([]),
});

const regleSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/),
  type: z.enum(TYPES_REGLES),
  params: z.record(z.string(), z.unknown()),
  severity: z.enum(['bloquant', 'conseil']),
  source: z.enum(['defaut', 'utilisateur', 'retour']),
  label: z.string().max(200),
});

const ETATS_AVEC_REGLES: EtatPlan[] = ['recap_regles', 'propose', 'accepte', 'refuse', 'impossible', 'erreur'];

export default async function routesPlans(app: FastifyInstance) {
  const { db, calendrier, orchestrateur, config } = app.services;

  /** Contrôle d'accès : un plan n'est visible que par son propriétaire (404 sinon, même pour un admin). */
  async function planDe(req: FastifyRequest, id: string): Promise<Plan> {
    const u = exigerConnexion(req);
    const p = await db.selectFrom('plans').selectAll().where('id', '=', id).where('user_id', '=', u.id).executeTakeFirst();
    if (!p) throw new ErreurHttp(404, 'Ce planning est introuvable.', 'INTROUVABLE');
    return p;
  }

  async function version(planId: string, numero: number | null) {
    if (!numero) return undefined;
    return db.selectFrom('plan_versions').selectAll().where('plan_id', '=', planId).where('numero', '=', numero).executeTakeFirst();
  }

  async function detail(p: Plan) {
    const messages = await db.selectFrom('plan_messages').selectAll().where('plan_id', '=', p.id).orderBy('id').execute();
    const regles = p.regles_courantes ? await orchestrateur.reglesVersion(p.id, p.regles_courantes) : null;
    const versions = await db
      .selectFrom('plan_versions')
      .select(['numero', 'statut', 'decision', 'cree_le', 'resume', 'relances', 'regles_numero'])
      .where('plan_id', '=', p.id)
      .orderBy('numero', 'desc')
      .execute();
    const v = await version(p.id, p.version_courante);
    const depart = departQuestions(messages);
    return {
      plan: {
        id: p.id,
        titre: p.titre,
        etat: p.etat,
        libelleEtat: LIBELLES_ETATS[p.etat],
        tache: p.tache,
        erreur: p.erreur,
        etapeErreur: p.etape_erreur,
        anneeScolaire: p.annee_scolaire,
        zone: p.zone,
        periodeCode: p.periode_code,
        debut: p.date_debut,
        fin: p.date_fin,
        texteDates: texteDates(p.date_debut, p.date_fin),
        nbJours: nbJours(p.date_debut, p.date_fin),
        joursFeries: JSON.parse(p.jours_feries),
        tourQuestions: p.tour_questions - depart,
        maxTours: MAX_TOURS_QUESTIONS,
        versionCourante: p.version_courante,
        creeLe: p.cree_le,
        majLe: p.maj_le,
      },
      saisie: JSON.parse(p.saisie) as Saisie,
      messages: messages.map((m) => ({ id: m.id, tour: m.tour, role: m.role, type: m.type, contenu: JSON.parse(m.contenu), creeLe: m.cree_le })),
      regles: regles
        ? {
            numero: p.regles_courantes,
            contraintes: regles,
            lisibles: regles.regles.map((r) => ({ id: r.id, texte: decrireRegle(r, regles), type: r.type, source: r.source, severity: r.severity, params: r.params })),
          }
        : null,
      versions,
      version: v
        ? {
            numero: v.numero,
            statut: v.statut,
            decision: v.decision,
            resume: v.resume,
            relances: v.relances,
            planning: v.planning ? (JSON.parse(v.planning) as Planning) : null,
            rapport: v.rapport ? (JSON.parse(v.rapport) as Rapport) : null,
            impossible: v.impossible ? JSON.parse(v.impossible) : null,
            reglesNumero: v.regles_numero,
          }
        : null,
      file: orchestrateur.positionDansFile(p.id),
      progression: orchestrateur.progressionRecente(p.id),
    };
  }

  function departQuestions(messages: { type: string; contenu: string }[]): number {
    const d = [...messages].reverse().find((m) => m.type === 'depart');
    return d ? JSON.parse(d.contenu).tour : 0;
  }

  // ------------------------------------------------------------------ liste et création

  app.get('/api/plans', async (req) => {
    const u = exigerConnexion(req);
    const plans = await db.selectFrom('plans').selectAll().where('user_id', '=', u.id).orderBy('maj_le', 'desc').execute();
    const out = [];
    for (const p of plans) {
      const v = await version(p.id, p.version_courante);
      const planning = v?.planning ? (JSON.parse(v.planning) as Planning) : null;
      const rapport = v?.rapport ? (JSON.parse(v.rapport) as Rapport) : null;
      const saisie = JSON.parse(p.saisie) as Saisie;
      out.push({
        id: p.id,
        titre: p.titre,
        etat: p.etat,
        libelleEtat: LIBELLES_ETATS[p.etat],
        tache: p.tache,
        periodeCode: p.periode_code,
        debut: p.date_debut,
        fin: p.date_fin,
        texteDates: texteDates(p.date_debut, p.date_fin),
        nbJours: nbJours(p.date_debut, p.date_fin),
        majLe: p.maj_le,
        objectifs: saisie.objectifs.map((o) => o.label).slice(0, 4),
        apercu: planning
          ? { evenements: planning.events.length, categories: [...new Set(planning.events.map((e) => e.category))], reglesVerifiees: rapport?.checkedRules ?? 0, resume: v?.resume ?? '' }
          : null,
      });
    }
    return out;
  });

  app.post('/api/plans', async (req) => {
    const u = exigerConnexion(req);
    const corps = z
      .discriminatedUnion('mode', [
        z.object({ mode: z.literal('officiel'), anneeScolaire: z.string().regex(/^\d{4}-\d{4}$/), zone: z.enum(['A', 'B', 'C']), code: z.enum(['toussaint', 'noel', 'hiver', 'printemps', 'ete']) }),
        z.object({ mode: z.literal('perso'), debut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), fin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), titre: z.string().trim().max(80).optional() }),
      ])
      .parse(req.body);
    let titre: string, debut: string, fin: string, code: string, annee: string | null = null, zone: string | null = null;
    if (corps.mode === 'officiel') {
      const periodes = await calendrier.periodes(corps.anneeScolaire, corps.zone as Zone);
      const p = periodes.find((x) => x.code === corps.code);
      if (!p) throw new ErreurHttp(404, 'Période introuvable dans le calendrier officiel.', 'PERIODE');
      ({ debut, fin } = p);
      titre = `Vacances de ${p.libelle} ${corps.anneeScolaire}`;
      code = p.code;
      annee = corps.anneeScolaire;
      zone = corps.zone;
    } else {
      if (corps.fin < corps.debut) throw new ErreurHttp(400, 'La date de fin doit être après la date de début.', 'DATES');
      const n = nbJours(corps.debut, corps.fin);
      if (n > 92) throw new ErreurHttp(400, 'Une période de 3 mois maximum, s\'il te plaît.', 'DATES');
      ({ debut, fin } = corps);
      titre = corps.titre || `Mes vacances du ${debut.slice(8, 10)}/${debut.slice(5, 7)}`;
      code = 'perso';
    }
    const feries = await calendrier.joursFeriesEntre(debut, fin);
    const id = randomUUID();
    await db.insertInto('plans').values({
      id, user_id: u.id, titre, annee_scolaire: annee, zone, periode_code: code, date_debut: debut, date_fin: fin,
      jours_feries: JSON.stringify(feries), etat: 'brouillon', saisie: JSON.stringify({ texteLibre: '', objectifs: [], contraintes: [] }),
      tour_questions: 0, cree_le: maintenant(), maj_le: maintenant(),
    }).execute();
    return { id };
  });

  app.get('/api/plans/:id', async (req) => detail(await planDe(req, (req.params as { id: string }).id)));

  // Sauvegarde automatique du brouillon (titre, envies).
  app.patch('/api/plans/:id', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    const corps = z.object({ titre: z.string().trim().min(1).max(80).optional(), saisie: saisieSchema.optional() }).parse(req.body);
    if (corps.saisie && p.etat !== 'brouillon') throw new ErreurHttp(409, 'Reviens à l\'étape « Envies » pour les modifier.', 'TRANSITION');
    await db.updateTable('plans').set({
      ...(corps.titre ? { titre: corps.titre } : {}),
      ...(corps.saisie ? { saisie: JSON.stringify(corps.saisie) } : {}),
      maj_le: maintenant(),
    }).where('id', '=', p.id).execute();
    return { ok: true, majLe: maintenant() };
  });

  app.delete('/api/plans/:id', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    if (p.tache) throw new ErreurHttp(409, 'Attends que l\'IA ait fini avant de supprimer ce planning.', 'OCCUPE');
    await db.deleteFrom('plans').where('id', '=', p.id).execute();
    return { ok: true };
  });

  app.post('/api/plans/:id/dupliquer', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    const id = randomUUID();
    const regles = p.regles_courantes ? await orchestrateur.reglesVersion(p.id, p.regles_courantes) : null;
    await db.insertInto('plans').values({
      ...p, id, titre: `${p.titre} (copie)`.slice(0, 80), etat: regles ? 'recap_regles' : 'brouillon', tache: null, erreur: null, etape_erreur: null,
      version_courante: null, regles_courantes: regles ? 1 : null, duplique_de: p.id, cree_le: maintenant(), maj_le: maintenant(),
    }).execute();
    const msgs = await db.selectFrom('plan_messages').selectAll().where('plan_id', '=', p.id).orderBy('id').execute();
    for (const m of msgs) await db.insertInto('plan_messages').values({ plan_id: id, tour: m.tour, role: m.role, type: m.type, contenu: m.contenu, cree_le: m.cree_le }).execute();
    if (regles) await orchestrateur.ajouterRegles(id, regles, 'edition', 'Copie des règles');
    return { id };
  });

  // ------------------------------------------------------------------ envies → questions

  app.post('/api/plans/:id/envies/valider', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    const saisie = JSON.parse(p.saisie) as Saisie;
    if (!saisie.objectifs.length && !saisie.texteLibre.trim()) {
      throw new ErreurHttp(400, 'Dis-moi au moins une chose que tu veux faire (un objectif ou quelques mots).', 'SAISIE_VIDE');
    }
    verifierTransition(p.etat, 'questions');
    await db.insertInto('plan_messages').values({ plan_id: p.id, tour: p.tour_questions, role: 'systeme', type: 'depart', contenu: JSON.stringify({ tour: p.tour_questions }), cree_le: maintenant() }).execute();
    await orchestrateur.demarrer(p, 'questions', 'questions', () => orchestrateur.tacheQuestions(p.id));
    return { ok: true };
  });

  app.post('/api/plans/:id/retour-envies', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    if (p.tache) throw new ErreurHttp(409, 'L\'IA travaille encore, patiente un instant.', 'OCCUPE');
    verifierTransition(p.etat, 'brouillon');
    await orchestrateur.majPlan(p.id, { etat: 'brouillon', erreur: null, etape_erreur: null });
    return { ok: true };
  });

  app.post('/api/plans/:id/reponses', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    if (p.etat !== 'questions' || p.tache) throw new ErreurHttp(409, 'Il n\'y a pas de questions en attente.', 'TRANSITION');
    const corps = z
      .object({ reponses: z.array(z.object({ questionId: z.string().max(60), texte: z.string().trim().max(LIMITES.reponse).nullable() })).max(10) })
      .parse(req.body);
    const msgs = await db.selectFrom('plan_messages').selectAll().where('plan_id', '=', p.id).orderBy('id').execute();
    const questions = msgs.filter((m) => m.type === 'question' && m.tour === p.tour_questions).map((m) => JSON.parse(m.contenu).id as string);
    for (const qid of questions) {
      const r = corps.reponses.find((x) => x.questionId === qid);
      const passee = !r || r.texte === null || r.texte === '';
      await db.insertInto('plan_messages').values({
        plan_id: p.id, tour: p.tour_questions, role: 'utilisateur', type: 'reponse', cree_le: maintenant(),
        contenu: JSON.stringify({ questionId: qid, texte: passee ? '' : r!.texte, passee }),
      }).execute();
    }
    const toursFaits = p.tour_questions - departQuestions(msgs);
    if (toursFaits < MAX_TOURS_QUESTIONS) {
      await orchestrateur.demarrer(p, 'questions', 'questions', () => orchestrateur.tacheQuestions(p.id));
    } else {
      await orchestrateur.demarrer(p, 'formalisation', 'recap_regles', () => orchestrateur.tacheFormalisation(p.id, null));
    }
    return { ok: true };
  });

  app.post('/api/plans/:id/questions/terminer', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    if (p.etat !== 'questions' || p.tache) throw new ErreurHttp(409, 'Action impossible maintenant.', 'TRANSITION');
    await orchestrateur.demarrer(p, 'formalisation', 'recap_regles', () => orchestrateur.tacheFormalisation(p.id, null));
    return { ok: true };
  });

  // ------------------------------------------------------------------ règles

  app.put('/api/plans/:id/regles', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    if (p.tache || !p.regles_courantes) throw new ErreurHttp(409, 'Action impossible maintenant.', 'TRANSITION');
    if (!ETATS_AVEC_REGLES.includes(p.etat)) throw new ErreurHttp(409, 'Action impossible à cette étape.', 'TRANSITION');
    const corps = z.object({ regles: z.array(regleSchema).max(80), nonVerifiable: z.array(z.object({ texte: z.string().trim().min(1).max(400) })).max(30) }).parse(req.body);
    const actuelles = await orchestrateur.reglesVersion(p.id, p.regles_courantes);
    const c: Contraintes = { ...actuelles, regles: corps.regles as Regle[], nonVerifiable: corps.nonVerifiable };
    const pb = verifierContraintes(c);
    if (pb.length) throw new ErreurHttp(400, pb[0].message, 'REGLES_INVALIDES');
    const numero = await orchestrateur.ajouterRegles(p.id, c, 'edition', 'Modifié à la main');
    await orchestrateur.majPlan(p.id, { regles_courantes: numero, etat: 'recap_regles' });
    return { ok: true, numero };
  });

  app.post('/api/plans/:id/regles/ajouter', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    const { texte } = z.object({ texte: z.string().trim().min(3, 'Décris la règle en quelques mots.').max(LIMITES.regleLibre) }).parse(req.body);
    if (!p.regles_courantes) throw new ErreurHttp(409, 'Action impossible maintenant.', 'TRANSITION');
    await db.insertInto('plan_messages').values({ plan_id: p.id, tour: p.tour_questions, role: 'utilisateur', type: 'regle_ajoutee', contenu: JSON.stringify({ texte }), cree_le: maintenant() }).execute();
    await orchestrateur.demarrer(p, 'formalisation', 'recap_regles', () => orchestrateur.tacheFormalisation(p.id, texte));
    return { ok: true };
  });

  // ------------------------------------------------------------------ génération et décisions

  app.post('/api/plans/:id/generer', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    if (!p.regles_courantes) throw new ErreurHttp(409, 'Valide d\'abord tes règles.', 'TRANSITION');
    await orchestrateur.demarrer(p, 'generation', 'generation', () => orchestrateur.tacheGeneration(p.id));
    return { ok: true };
  });

  app.post('/api/plans/:id/assouplir', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    const { index } = z.object({ index: z.number().int().min(0).max(5) }).parse(req.body);
    const v = await version(p.id, p.version_courante);
    if (p.etat !== 'impossible' || !v?.impossible || !p.regles_courantes) throw new ErreurHttp(409, 'Rien à assouplir.', 'TRANSITION');
    const imp = JSON.parse(v.impossible) as { assouplissements: { label: string; operations: { op: string; ruleId: string; paramsJson: string | null }[] }[] };
    const a = imp.assouplissements[index];
    if (!a) throw new ErreurHttp(404, 'Proposition introuvable.', 'INTROUVABLE');
    const c = await orchestrateur.reglesVersion(p.id, v.regles_numero);
    for (const op of a.operations) {
      const i = c.regles.findIndex((r) => r.id === op.ruleId);
      if (i < 0) continue;
      if (op.op === 'supprimer') c.regles.splice(i, 1);
      else {
        const params = JSON.parse(op.paramsJson ?? 'null');
        if (validerParams(c.regles[i].type, params) === null) c.regles[i] = { ...c.regles[i], params } as Regle;
      }
    }
    if (verifierContraintes(c).length) throw new ErreurHttp(400, 'Cette proposition n\'est pas applicable.', 'REGLES_INVALIDES');
    const numero = await orchestrateur.ajouterRegles(p.id, c, 'assouplissement', a.label);
    await orchestrateur.majPlan(p.id, { regles_courantes: numero });
    await orchestrateur.demarrer({ ...p, regles_courantes: numero }, 'generation', 'generation', () => orchestrateur.tacheGeneration(p.id));
    return { ok: true };
  });

  app.post('/api/plans/:id/accepter', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    const v = await version(p.id, p.version_courante);
    if (!v || v.statut !== 'valide') throw new ErreurHttp(409, 'Aucun planning vérifié à accepter.', 'TRANSITION');
    verifierTransition(p.etat, 'accepte');
    await db.updateTable('plan_versions').set({ decision: 'accepte', maj_le: maintenant() }).where('id', '=', v.id).execute();
    await orchestrateur.majPlan(p.id, { etat: 'accepte' });
    return { ok: true };
  });

  app.post('/api/plans/:id/refuser', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    const { texte } = z.object({ texte: z.string().trim().min(3, 'Explique en quelques mots ce qui ne va pas.').max(LIMITES.retour) }).parse(req.body);
    const v = await version(p.id, p.version_courante);
    if (!v || v.statut !== 'valide') throw new ErreurHttp(409, 'Aucun planning à refuser.', 'TRANSITION');
    verifierTransition(p.etat, 'refuse');
    await db.updateTable('plan_versions').set({ decision: 'refuse', maj_le: maintenant() }).where('id', '=', v.id).execute();
    await db.insertInto('plan_messages').values({ plan_id: p.id, tour: p.tour_questions, role: 'utilisateur', type: 'retour', contenu: JSON.stringify({ texte, version: v.numero }), cree_le: maintenant() }).execute();
    await orchestrateur.demarrer(p, 'lecon', 'refuse', () => orchestrateur.tacheLecon(p.id, texte), 'refuse');
    return { ok: true };
  });

  app.post('/api/plans/:id/reessayer', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    if (p.tache) throw new ErreurHttp(409, 'L\'IA travaille déjà.', 'OCCUPE');
    const etape = p.etape_erreur;
    if (etape === 'questions') await orchestrateur.demarrer(p, 'questions', 'questions', () => orchestrateur.tacheQuestions(p.id));
    else if (etape === 'formalisation') await orchestrateur.demarrer(p, 'formalisation', 'recap_regles', () => orchestrateur.tacheFormalisation(p.id, null));
    else if (etape === 'lecon') {
      const dernier = await db.selectFrom('plan_messages').select('contenu').where('plan_id', '=', p.id).where('type', '=', 'retour').orderBy('id', 'desc').executeTakeFirst();
      if (!dernier) throw new ErreurHttp(409, 'Rien à réessayer.', 'TRANSITION');
      await orchestrateur.demarrer(p, 'lecon', 'refuse', () => orchestrateur.tacheLecon(p.id, JSON.parse(dernier.contenu).texte), 'refuse');
    } else if (p.regles_courantes) await orchestrateur.demarrer(p, 'generation', 'generation', () => orchestrateur.tacheGeneration(p.id));
    else throw new ErreurHttp(409, 'Rien à réessayer.', 'TRANSITION');
    return { ok: true };
  });

  app.post('/api/plans/:id/versions/:numero/restaurer', async (req) => {
    const params = req.params as { id: string; numero: string };
    const p = await planDe(req, params.id);
    if (p.tache) throw new ErreurHttp(409, 'L\'IA travaille encore.', 'OCCUPE');
    const v = await version(p.id, Number(params.numero));
    if (!v || v.statut !== 'valide') throw new ErreurHttp(404, 'Cette version n\'est pas restaurable.', 'INTROUVABLE');
    const cible: EtatPlan = v.decision === 'accepte' ? 'accepte' : 'propose';
    verifierTransition(p.etat, cible);
    await orchestrateur.majPlan(p.id, { version_courante: v.numero, regles_courantes: v.regles_numero, etat: cible });
    return { ok: true };
  });

  // Bonus : modification à la souris → revérification immédiate, sauvegarde si tout est bon.
  app.post('/api/plans/:id/modifier-planning', async (req) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    const { planning, enregistrer } = z.object({ planning: z.unknown(), enregistrer: z.boolean().default(false) }).parse(req.body);
    const v = await version(p.id, p.version_courante);
    if (!v || v.statut !== 'valide' || p.tache) throw new ErreurHttp(409, 'Aucun planning modifiable.', 'TRANSITION');
    const contraintes = await orchestrateur.reglesVersion(p.id, v.regles_numero);
    const rapport = verifier(planning, contraintes);
    if (!enregistrer || !rapport.ok) return { rapport };
    const dernier = await db.selectFrom('plan_versions').select((eb) => eb.fn.max('numero').as('n')).where('plan_id', '=', p.id).executeTakeFirst();
    const numero = Number(dernier?.n ?? 0) + 1;
    await db.insertInto('plan_versions').values({
      plan_id: p.id, numero, regles_numero: v.regles_numero, planning: JSON.stringify(planning), rapport: JSON.stringify(rapport),
      statut: 'valide', relances: 0, resume: 'Ajusté à la main', cree_le: maintenant(), maj_le: maintenant(),
    }).execute();
    await orchestrateur.majPlan(p.id, { version_courante: numero, etat: 'propose' });
    return { rapport, numero };
  });

  // ------------------------------------------------------------------ export .ics

  app.get('/api/plans/:id/export.ics', async (req, rep) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    const q = z.object({ version: z.coerce.number().int().positive().optional() }).parse(req.query);
    const v = await version(p.id, q.version ?? p.version_courante);
    if (!v?.planning || v.statut !== 'valide') throw new ErreurHttp(409, 'Ce planning n\'a pas encore été vérifié.', 'NON_VERIFIE');
    const contraintes = await orchestrateur.reglesVersion(p.id, v.regles_numero);
    const ics = genererIcs({
      planId: p.id, titre: p.titre, version: v.numero, planning: JSON.parse(v.planning),
      objectifs: new Map(contraintes.goals.map((g) => [g.id, g.label])), domaine: new URL(config.APP_URL).hostname,
    });
    return rep
      .header('content-type', 'text/calendar; charset=utf-8')
      .header('content-disposition', `attachment; filename="${nomFichierIcs(p.titre)}"`)
      .send(ics);
  });

  // ------------------------------------------------------------------ progression en direct (SSE)

  app.get('/api/plans/:id/flux', async (req, rep) => {
    const p = await planDe(req, (req.params as { id: string }).id);
    rep.hijack();
    const res = rep.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const envoyer = (e: EvenementPlan | { type: 'bonjour'; etat: EtatPlan; tache: string | null; file: number }) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    envoyer({ type: 'bonjour', etat: p.etat, tache: p.tache, file: orchestrateur.positionDansFile(p.id) });
    for (const e of orchestrateur.progressionRecente(p.id)) envoyer(e);
    const desabonner = orchestrateur.abonner(p.id, envoyer);
    const battement = setInterval(() => res.write(': ping\n\n'), 20_000);
    req.raw.on('close', () => {
      clearInterval(battement);
      desabonner();
    });
  });

  app.get('/api/categories', async () => CATEGORIES);
}
