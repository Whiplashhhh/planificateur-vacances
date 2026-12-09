/**
 * Orchestrateur des appels IA : file d'attente (concurrence globale et par compte), quotas,
 * journal des appels (ai_calls), progression en direct, et la boucle génération → vérification → relance.
 * Les tâches continuent côté serveur même si l'utilisateur ferme la page.
 */
import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { Contraintes, Planning, Regle, SortieGeneration, SortieLecon, SortieQuestions } from '@pv/schemas';
import {
  validerParams, validerSortieEditionSkill, validerSortieFormalisation, validerSortieGeneration,
  validerSortieLecon, validerSortieQuestions,
} from '@pv/schemas';
import type { FinExecution, RequeteExecution, SchemaSortie, TypeAppel } from '@pv/schemas/runner';
import type { Saisie } from '@pv/schemas/saisie';
import { verifier, verifierContraintes } from '@pv/verificateur';
import type { Config } from '../config.ts';
import type { Base } from '../db/index.ts';
import { maintenant } from '../db/index.ts';
import type { EtatPlan, MajPlan, Plan, TypeTache } from '../db/types.ts';
import { MAX_TOURS_QUESTIONS, verifierTransition } from '../plans/etats.ts';
import { jourParis, QuotaDepasse, lireReglages, verifierQuota } from '../quotas.ts';
import type { ServiceSkill } from '../skill.ts';
import {
  construireDemande, nomFichierLecon, promptEditionSkill, promptFormalisation, promptGeneration,
  promptLecon, promptQuestions, promptRelance, type EchangeQR,
} from './prompts.ts';
import { traduireEvenement, type Etape } from './progression.ts';
import type { Executeur } from './runner-client.ts';

export type EvenementPlan =
  | { type: 'progression'; message: string; niveau: Etape['niveau']; date: string }
  | { type: 'file'; position: number }
  | { type: 'etat'; etat: EtatPlan; tache: TypeTache | null }
  | { type: 'termine' };

export class ErreurIA extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

const MESSAGES = {
  TIMEOUT: 'Oups, l\'IA n\'a pas répondu à temps. On réessaie ?',
  LIMITE_ABONNEMENT: 'L\'IA a atteint sa limite d\'utilisation, réessaie plus tard.',
  SORTIE_INVALIDE: 'L\'IA a répondu dans un format inattendu. On réessaie ?',
  GENERIQUE: 'Oups, quelque chose s\'est mal passé avec l\'IA. On réessaie ?',
  REDEMARRAGE: 'Le serveur a redémarré pendant que l\'IA travaillait. On réessaie ?',
} as const;

function messageQuota(e: QuotaDepasse): string {
  const heure = 'minuit';
  return e.portee === 'utilisateur'
    ? `Tu as utilisé toutes tes actions IA d'aujourd'hui. Elles reviennent à ${heure} (heure de Paris) — ton travail est sauvegardé d'ici là.`
    : `L'appli a atteint sa limite d'actions IA pour aujourd'hui. Ça repart à ${heure} (heure de Paris) — ton travail est sauvegardé.`;
}

interface Attente { userId: number; planId: string | null; sansLimiteCompte?: boolean; demarrer: () => void }

export class Orchestrateur {
  private abonnes = new Map<string, Set<(e: EvenementPlan) => void>>();
  private historique = new Map<string, EvenementPlan[]>();
  private file: Attente[] = [];
  private actifsGlobal = 0;
  private actifsParUser = new Map<number, number>();

  constructor(
    private db: Base,
    private config: Config,
    private executer: Executeur,
    private nettoyer: (espace: string) => Promise<void>,
    private skill: ServiceSkill,
    private log: FastifyBaseLogger,
  ) {}

  // ---------------------------------------------------------------- bus d'événements (SSE)

  abonner(planId: string, fn: (e: EvenementPlan) => void): () => void {
    const set = this.abonnes.get(planId) ?? new Set();
    set.add(fn);
    this.abonnes.set(planId, set);
    return () => set.delete(fn);
  }

  progressionRecente(planId: string): EvenementPlan[] {
    return this.historique.get(planId) ?? [];
  }

  private emettre(planId: string, e: EvenementPlan) {
    if (e.type === 'progression') {
      const h = this.historique.get(planId) ?? [];
      h.push(e);
      this.historique.set(planId, h.slice(-30));
    }
    for (const fn of this.abonnes.get(planId) ?? []) fn(e);
  }

  private progresser(planId: string | null, message: string, niveau: Etape['niveau'] = 'info') {
    if (planId) this.emettre(planId, { type: 'progression', message, niveau, date: maintenant() });
  }

  // ---------------------------------------------------------------- file d'attente

  positionDansFile(planId: string): number {
    const i = this.file.findIndex((a) => a.planId === planId);
    return i < 0 ? 0 : i + 1;
  }

  private async acquerir(userId: number, planId: string | null, sansLimiteCompte = false): Promise<void> {
    const r = await lireReglages(this.db, this.config);
    const libre = () => this.actifsGlobal < r.maxSimultaneGlobal && (sansLimiteCompte || (this.actifsParUser.get(userId) ?? 0) < r.maxSimultaneUtilisateur);
    if (libre() && !this.file.length) {
      this.prendre(userId);
      return;
    }
    await new Promise<void>((resolve) => {
      this.file.push({ userId, planId, sansLimiteCompte, demarrer: resolve });
      this.signalerFile();
      void this.debloquer();
    });
  }

  private prendre(userId: number) {
    this.actifsGlobal += 1;
    this.actifsParUser.set(userId, (this.actifsParUser.get(userId) ?? 0) + 1);
  }

  private liberer(userId: number) {
    this.actifsGlobal = Math.max(0, this.actifsGlobal - 1);
    this.actifsParUser.set(userId, Math.max(0, (this.actifsParUser.get(userId) ?? 1) - 1));
    void this.debloquer();
  }

  private async debloquer() {
    const r = await lireReglages(this.db, this.config);
    for (let i = 0; i < this.file.length; i++) {
      const a = this.file[i];
      if (this.actifsGlobal < r.maxSimultaneGlobal && (a.sansLimiteCompte || (this.actifsParUser.get(a.userId) ?? 0) < r.maxSimultaneUtilisateur)) {
        this.file.splice(i, 1);
        this.prendre(a.userId);
        a.demarrer();
        i -= 1;
      }
    }
    this.signalerFile();
  }

  private signalerFile() {
    this.file.forEach((a, i) => a.planId && this.emettre(a.planId, { type: 'file', position: i + 1 }));
  }

  // ---------------------------------------------------------------- un appel Codex

  private async appeler(ctx: {
    userId: number;
    planId: string | null;
    type: TypeAppel;
    relanceNum?: number;
    espace: string;
    schema: SchemaSortie;
    prompt: string;
    entrees: Record<string, string>;
    recuperer?: string[];
    reprendreSession?: string | null;
    lecons?: boolean;
    /** Labo : variante jetable du skill, sans corrections ni leçons, effort imposé. */
    labo?: { varianteSkill: Record<string, string | null>; effort: string; surEvenement: (e: Record<string, unknown>) => void };
  }): Promise<FinExecution> {
    const leger = ['questions', 'lecon', 'edition_skill'].includes(ctx.type);
    const modele = leger ? this.config.CODEX_MODEL_LEGER : this.config.CODEX_MODEL_PLANNING;
    const debut = new Date();
    try {
      await verifierQuota(this.db, this.config, ctx.userId);
    } catch (e) {
      if (e instanceof QuotaDepasse) {
        await this.db.insertInto('ai_calls').values({
          user_id: ctx.userId, plan_id: ctx.planId, type: ctx.type, statut: 'quota', modele, debut: debut.toISOString(),
          jour: jourParis(debut), fin: debut.toISOString(), duree_ms: 0, relance_num: ctx.relanceNum ?? 0, code_erreur: `QUOTA_${e.portee.toUpperCase()}`,
          tokens_entree: 0, tokens_cache: 0, tokens_sortie: 0, tokens_raisonnement: 0,
        }).execute();
      }
      throw e;
    }
    const appel = await this.db
      .insertInto('ai_calls')
      .values({
        user_id: ctx.userId, plan_id: ctx.planId, type: ctx.type, statut: 'en_cours', modele, debut: debut.toISOString(), jour: jourParis(debut),
        relance_num: ctx.relanceNum ?? 0, tokens_entree: 0, tokens_cache: 0, tokens_sortie: 0, tokens_raisonnement: 0,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    const requete: RequeteExecution = {
      id: randomUUID(),
      espace: ctx.espace,
      type: ctx.type,
      modele,
      effort: ctx.labo?.effort ?? (leger ? this.config.CODEX_EFFORT_LEGER : this.config.CODEX_EFFORT_PLANNING),
      prompt: ctx.prompt,
      corrections: ctx.reprendreSession || ctx.labo ? {} : await this.skill.correctionsActives(),
      lecons: ctx.lecons && !ctx.reprendreSession ? await this.leconsActives(ctx.userId) : {},
      entrees: ctx.entrees,
      schemaSortie: ctx.schema,
      recuperer: ctx.recuperer ?? [],
      reprendreSession: ctx.reprendreSession ?? null,
      timeoutMs: ctx.type === 'generation' || ctx.type === 'relance' || ctx.type === 'formalisation' ? this.config.TIMEOUT_GENERATION_MS : this.config.TIMEOUT_LEGER_MS,
      ...(ctx.labo ? { varianteSkill: ctx.labo.varianteSkill } : {}),
    };
    const fin = await this.executer(requete, (ev) => {
      ctx.labo?.surEvenement(ev);
      const etape = traduireEvenement(ev, ctx.type);
      if (etape) this.progresser(ctx.planId, etape.message, etape.niveau);
    });
    const statut = fin.ok ? 'succes'
      : fin.erreur?.code === 'TIMEOUT' ? 'timeout'
      : fin.erreur?.code === 'LIMITE_ABONNEMENT' ? 'limite_abonnement'
      : 'echec';
    await this.db
      .updateTable('ai_calls')
      .set({
        statut,
        fin: maintenant(),
        duree_ms: Date.now() - debut.getTime(),
        tokens_entree: fin.usage.entree,
        tokens_cache: fin.usage.cache,
        tokens_sortie: fin.usage.sortie,
        tokens_raisonnement: fin.usage.raisonnement,
        code_erreur: fin.erreur?.code ?? null,
      })
      .where('id', '=', appel.id)
      .execute();
    this.log.info({ appel: appel.id, type: ctx.type, statut, dureeMs: Date.now() - debut.getTime(), tokens: fin.usage }, 'appel IA terminé');
    return fin;
  }

  private erreurDepuisFin(fin: FinExecution): ErreurIA {
    const code = fin.erreur?.code ?? 'CODEX_ECHEC';
    if (code === 'TIMEOUT') return new ErreurIA(code, MESSAGES.TIMEOUT);
    if (code === 'LIMITE_ABONNEMENT') return new ErreurIA(code, MESSAGES.LIMITE_ABONNEMENT);
    return new ErreurIA(code, MESSAGES.GENERIQUE);
  }

  async leconsActives(userId: number): Promise<Record<string, string>> {
    const l = await this.db.selectFrom('feedback_lessons').select(['id', 'titre', 'markdown']).where('user_id', '=', userId).where('actif', '=', 1).orderBy('id').execute();
    return Object.fromEntries(l.map((x) => [nomFichierLecon(x.id, x.titre), x.markdown]));
  }

  /**
   * Labo : une seule génération (sans relance ni revérification par l'appli) avec une variante du skill.
   * Passe par la même file et les mêmes quotas ; la limite « 1 tâche par compte » ne s'applique pas,
   * pour pouvoir comparer le skill complet et une variante en parallèle.
   */
  async experience(userId: number, o: {
    espace: string; prompt: string; entrees: Record<string, string>; varianteSkill: Record<string, string | null>;
    effort: string; surEvenement: (e: Record<string, unknown>) => void;
  }): Promise<FinExecution> {
    await this.acquerir(userId, null, true);
    try {
      return await this.appeler({
        userId, planId: null, type: 'generation', espace: o.espace, schema: 'generation', prompt: o.prompt, entrees: o.entrees,
        recuperer: ['planning.json'], labo: { varianteSkill: o.varianteSkill, effort: o.effort, surEvenement: o.surEvenement },
      });
    } finally {
      this.liberer(userId);
      void this.nettoyer(o.espace);
    }
  }

  // ---------------------------------------------------------------- état des plans

  async majPlan(planId: string, patch: MajPlan) {
    await this.db.updateTable('plans').set({ ...patch, maj_le: maintenant() }).where('id', '=', planId).execute();
    const p = await this.db.selectFrom('plans').select(['etat', 'tache']).where('id', '=', planId).executeTakeFirst();
    if (p) this.emettre(planId, { type: 'etat', etat: p.etat, tache: p.tache });
  }

  private async plan(planId: string): Promise<Plan> {
    return this.db.selectFrom('plans').selectAll().where('id', '=', planId).executeTakeFirstOrThrow();
  }

  async echanges(planId: string): Promise<EchangeQR[]> {
    const msgs = await this.db.selectFrom('plan_messages').selectAll().where('plan_id', '=', planId).orderBy('id').execute();
    const questions = new Map<string, { tour: number; texte: string }>();
    const out: EchangeQR[] = [];
    for (const m of msgs) {
      const c = JSON.parse(m.contenu);
      if (m.type === 'question') questions.set(`${m.tour}:${c.id}`, { tour: m.tour, texte: c.texte });
      if (m.type === 'reponse') {
        const q = questions.get(`${m.tour}:${c.questionId}`);
        if (q) out.push({ tour: m.tour, question: q.texte, reponse: c.passee ? '(question passée)' : c.texte });
      }
      if (m.type === 'regle_ajoutee') out.push({ tour: m.tour, question: 'Règle ajoutée par l\'utilisateur', reponse: c.texte });
    }
    return out;
  }

  /** Lance une tâche de fond sur un plan (questions, formalisation, génération, leçon). */
  lancer(planId: string, userId: number, tache: TypeTache, travail: () => Promise<void>, etatSiErreur: EtatPlan = 'erreur'): void {
    this.historique.delete(planId);
    void (async () => {
      await this.majPlan(planId, { tache, erreur: null, etape_erreur: null });
      let pris = false;
      try {
        if (this.file.length || this.actifsGlobal > 0) this.progresser(planId, 'Je me prépare…');
        await this.acquerir(userId, planId);
        pris = true;
        await travail();
      } catch (e) {
        const message = e instanceof QuotaDepasse ? messageQuota(e) : e instanceof ErreurIA ? e.message : MESSAGES.GENERIQUE;
        if (!(e instanceof QuotaDepasse) && !(e instanceof ErreurIA)) this.log.error({ err: e, planId, tache }, 'tâche IA en échec');
        this.progresser(planId, message, 'alerte');
        await this.majPlan(planId, { etat: etatSiErreur, tache: null, erreur: message, etape_erreur: tache });
      } finally {
        if (pris) this.liberer(userId);
        else this.file = this.file.filter((a) => a.planId !== planId);
        this.emettre(planId, { type: 'termine' });
      }
    })();
  }

  /** Au démarrage : les tâches interrompues par un redémarrage passent en erreur (on peut réessayer). */
  async reprendreApresRedemarrage() {
    const plans = await this.db.selectFrom('plans').select(['id', 'tache', 'etat']).where('tache', 'is not', null).execute();
    for (const p of plans) {
      await this.db.updateTable('plans').set({ tache: null, etat: 'erreur', erreur: MESSAGES.REDEMARRAGE, etape_erreur: p.tache }).where('id', '=', p.id).execute();
    }
    await this.db.updateTable('ai_calls').set({ statut: 'echec', code_erreur: 'REDEMARRAGE', fin: maintenant() }).where('statut', '=', 'en_cours').execute();
    await this.db.updateTable('plan_versions').set({ statut: 'erreur', maj_le: maintenant() }).where('statut', '=', 'en_cours').execute();
  }

  // ---------------------------------------------------------------- tâches

  async tacheQuestions(planId: string): Promise<void> {
    const plan = await this.plan(planId);
    const tour = plan.tour_questions + 1;
    const saisie = JSON.parse(plan.saisie) as Saisie;
    const demande = construireDemande({ plan, saisie, echanges: await this.echanges(planId), etape: 'questions' });
    let sortie: SortieQuestions | null = null;
    for (let essai = 0; essai < 2 && !sortie; essai++) {
      const fin = await this.appeler({
        userId: plan.user_id, planId, type: 'questions', espace: `${planId}-q${tour}-${essai}`, schema: 'questions',
        prompt: promptQuestions(tour, MAX_TOURS_QUESTIONS), entrees: { 'demande.json': demande }, lecons: true,
      });
      void this.nettoyer(`${planId}-q${tour}-${essai}`);
      if (!fin.ok) throw this.erreurDepuisFin(fin);
      const v = validerSortieQuestions(fin.sortie);
      if (v.ok) sortie = v.value;
      else this.log.warn({ planId, erreurs: v.errors }, 'sortie questions invalide');
    }
    if (!sortie) throw new ErreurIA('SORTIE_INVALIDE', MESSAGES.SORTIE_INVALIDE);
    const questions = sortie.questions.slice(0, 6);
    if (sortie.ready || !questions.length) {
      this.progresser(planId, 'J\'ai tout ce qu\'il me faut ✓', 'succes');
      await this.majPlan(planId, { tour_questions: tour, etat: 'recap_regles', tache: 'formalisation' });
      await this.tacheFormalisation(planId, null);
      return;
    }
    const ids = new Set<string>();
    await this.db.transaction().execute(async (trx) => {
      if (sortie!.intro) {
        await trx.insertInto('plan_messages').values({ plan_id: planId, tour, role: 'ia', type: 'intro', contenu: JSON.stringify({ texte: sortie!.intro.slice(0, 500) }), cree_le: maintenant() }).execute();
      }
      for (const [i, q] of questions.entries()) {
        let id = (q.id || `q${i + 1}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || `q${i + 1}`;
        if (ids.has(id)) id = `${id}-${i}`;
        ids.add(id);
        await trx.insertInto('plan_messages').values({
          plan_id: planId, tour, role: 'ia', type: 'question', cree_le: maintenant(),
          contenu: JSON.stringify({ id, texte: q.texte.slice(0, 400), raison: q.raison.slice(0, 300), suggestions: q.suggestions.slice(0, 5).map((s) => s.slice(0, 60)) }),
        }).execute();
      }
    });
    this.progresser(planId, `${questions.length} question${questions.length > 1 ? 's' : ''} pour toi`, 'succes');
    await this.majPlan(planId, { tour_questions: tour, etat: 'questions', tache: null });
  }

  /** Complète les contraintes produites par l'IA avec ce que le backend impose (période, fériés, règles de base). */
  private imposer(c: Contraintes, plan: Plan): Contraintes {
    const out: Contraintes = {
      ...c,
      schemaVersion: 1,
      timezone: 'Europe/Paris',
      period: { start: plan.date_debut, end: plan.date_fin },
      joursFeries: JSON.parse(plan.jours_feries),
    };
    const types = new Set(out.regles.map((r) => r.type));
    const ajout: Regle[] = [];
    if (!types.has('periode')) ajout.push({ id: 'r-periode', type: 'periode', params: {}, severity: 'bloquant', source: 'defaut', label: 'Dans les vacances' });
    if (!types.has('pas_de_chevauchement')) ajout.push({ id: 'r-chevauchement', type: 'pas_de_chevauchement', params: {}, severity: 'bloquant', source: 'defaut', label: 'Pas de chevauchement' });
    out.regles = [...ajout.filter((a) => !out.regles.some((r) => r.id === a.id)), ...out.regles];
    return out;
  }

  async tacheFormalisation(planId: string, modification: string | null): Promise<void> {
    const plan = await this.plan(planId);
    const saisie = JSON.parse(plan.saisie) as Saisie;
    const actuelles = modification && plan.regles_courantes ? await this.reglesVersion(planId, plan.regles_courantes) : null;
    const demande = construireDemande({ plan, saisie, echanges: await this.echanges(planId), etape: 'formalisation', reglesActuelles: actuelles, modification });
    const espace = `${planId}-f-${Date.now()}`;
    let fin = await this.appeler({
      userId: plan.user_id, planId, type: 'formalisation', espace, schema: 'formalisation',
      prompt: promptFormalisation(!!actuelles), entrees: { 'demande.json': demande }, recuperer: ['contraintes.json'], lecons: true,
    });
    try {
      for (let essai = 0; ; essai++) {
        if (!fin.ok) throw this.erreurDepuisFin(fin);
        const sortie = validerSortieFormalisation(fin.sortie);
        let contraintes: Contraintes | null = null;
        let erreurs: string[] = [];
        try {
          const brut = JSON.parse(fin.fichiers['contraintes.json'] ?? 'null');
          if (brut && typeof brut === 'object') {
            const c = this.imposer(brut as Contraintes, plan);
            const pb = verifierContraintes(c);
            if (pb.length) erreurs = pb.map((p) => p.message);
            else contraintes = c;
          } else erreurs = ['contraintes.json est absent.'];
        } catch {
          erreurs = ['contraintes.json n\'est pas du JSON valide.'];
        }
        if (contraintes && sortie.ok) {
          const numero = await this.ajouterRegles(planId, contraintes, actuelles ? 'edition' : 'formalisation', sortie.value.resume);
          if (sortie.value.hypotheses.length) {
            await this.db.insertInto('plan_messages').values({ plan_id: planId, tour: plan.tour_questions, role: 'ia', type: 'hypotheses', contenu: JSON.stringify({ hypotheses: sortie.value.hypotheses.slice(0, 10) }), cree_le: maintenant() }).execute();
          }
          this.progresser(planId, 'Tes règles sont prêtes ✓', 'succes');
          await this.majPlan(planId, { etat: 'recap_regles', tache: null, regles_courantes: numero });
          return;
        }
        if (essai >= 1 || !fin.sessionId) throw new ErreurIA('SORTIE_INVALIDE', MESSAGES.SORTIE_INVALIDE);
        this.progresser(planId, 'Je corrige la mise en forme de tes règles…', 'alerte');
        fin = await this.appeler({
          userId: plan.user_id, planId, type: 'relance', relanceNum: 1, espace, schema: 'formalisation',
          prompt: `contraintes.json est invalide :\n${erreurs.slice(0, 20).map((e) => `- ${e}`).join('\n')}\nCorrige-le, relance scripts/verify --contraintes contraintes.json jusqu'à ok, puis renvoie le message final.`,
          entrees: {}, recuperer: ['contraintes.json'], reprendreSession: fin.sessionId,
        });
      }
    } finally {
      void this.nettoyer(espace);
    }
  }

  async reglesVersion(planId: string, numero: number): Promise<Contraintes> {
    const r = await this.db.selectFrom('plan_rules_versions').select('contraintes').where('plan_id', '=', planId).where('numero', '=', numero).executeTakeFirstOrThrow();
    return JSON.parse(r.contraintes) as Contraintes;
  }

  async ajouterRegles(planId: string, c: Contraintes, origine: 'formalisation' | 'edition' | 'assouplissement' | 'retour', resume: string): Promise<number> {
    const dernier = await this.db.selectFrom('plan_rules_versions').select((eb) => eb.fn.max('numero').as('n')).where('plan_id', '=', planId).executeTakeFirst();
    const numero = Number(dernier?.n ?? 0) + 1;
    await this.db.insertInto('plan_rules_versions').values({ plan_id: planId, numero, contraintes: JSON.stringify(c), origine, resume: resume.slice(0, 500), cree_le: maintenant() }).execute();
    return numero;
  }

  async tacheGeneration(planId: string): Promise<void> {
    const plan = await this.plan(planId);
    if (!plan.regles_courantes) throw new ErreurIA('SANS_REGLES', 'Il faut d\'abord valider tes règles.');
    const contraintes = await this.reglesVersion(planId, plan.regles_courantes);
    const saisie = JSON.parse(plan.saisie) as Saisie;
    const dernier = await this.db.selectFrom('plan_versions').select((eb) => eb.fn.max('numero').as('n')).where('plan_id', '=', planId).executeTakeFirst();
    const numero = Number(dernier?.n ?? 0) + 1;
    const espace = `${planId}-g${numero}`;
    await this.db.insertInto('plan_versions').values({
      plan_id: planId, numero, regles_numero: plan.regles_courantes, statut: 'en_cours', relances: 0, resume: '', cree_le: maintenant(), maj_le: maintenant(),
    }).execute();
    const majVersion = (patch: Record<string, unknown>) =>
      this.db.updateTable('plan_versions').set({ ...patch, maj_le: maintenant() }).where('plan_id', '=', planId).where('numero', '=', numero).execute();

    const demande = construireDemande({ plan, saisie, echanges: await this.echanges(planId), etape: 'generation' });
    const max = this.config.MAX_RELANCES;
    try {
      let fin = await this.appeler({
        userId: plan.user_id, planId, type: 'generation', espace, schema: 'generation', prompt: promptGeneration(),
        entrees: { 'demande.json': demande, 'contraintes.json': JSON.stringify(contraintes, null, 2) }, recuperer: ['planning.json'], lecons: true,
      });
      let relances = 0;
      for (;;) {
        if (fin.sessionId) await majVersion({ session_codex: fin.sessionId });
        if (!fin.ok && (fin.erreur?.code === 'TIMEOUT' || fin.erreur?.code === 'LIMITE_ABONNEMENT' || !fin.sessionId)) throw this.erreurDepuisFin(fin);
        const sortie = fin.ok ? validerSortieGeneration(fin.sortie) : null;
        if (sortie?.ok && sortie.value.statut === 'impossible') {
          const impossible = this.nettoyerImpossible(sortie.value, contraintes);
          await majVersion({ statut: 'impossible', impossible: JSON.stringify(impossible), resume: sortie.value.explication.slice(0, 1000), relances });
          this.progresser(planId, 'Tes règles se contredisent : je te propose des solutions.', 'alerte');
          await this.majPlan(planId, { etat: 'impossible', tache: null, version_courante: numero });
          return;
        }
        let planning: unknown = null;
        try {
          planning = JSON.parse(fin.fichiers['planning.json'] ?? 'null');
        } catch {
          planning = null;
        }
        const rapport = verifier(planning, contraintes);
        if (rapport.ok && sortie?.ok) {
          const p = planning as Planning;
          await majVersion({ statut: 'valide', planning: JSON.stringify(p), rapport: JSON.stringify(rapport), resume: (sortie.value.resume || p.summary).slice(0, 1000), relances });
          this.progresser(planId, `Tout est bon ✓ ${rapport.checkedRules} règles vérifiées`, 'succes');
          await this.majPlan(planId, { etat: 'propose', tache: null, version_courante: numero });
          return;
        }
        if (relances >= max || !fin.sessionId) {
          await majVersion({ statut: 'erreur', planning: planning ? JSON.stringify(planning) : null, rapport: JSON.stringify(rapport), relances });
          throw new ErreurIA('VERIFICATION', `Après ${max} essais, l'IA n'a pas réussi à respecter toutes tes règles (${rapport.errors.length} problème${rapport.errors.length > 1 ? 's' : ''} restant${rapport.errors.length > 1 ? 's' : ''}). Tu peux réessayer, ou assouplir une règle.`);
        }
        relances += 1;
        await majVersion({ relances, rapport: JSON.stringify(rapport) });
        this.progresser(planId, `Contrôle final : ${rapport.errors.length} point${rapport.errors.length > 1 ? 's' : ''} à corriger, je relance (essai ${relances}/${max})…`, 'alerte');
        fin = await this.appeler({
          userId: plan.user_id, planId, type: 'relance', relanceNum: relances, espace, schema: 'generation',
          prompt: promptRelance(rapport, relances, max), entrees: {}, recuperer: ['planning.json'], reprendreSession: fin.sessionId,
        });
      }
    } catch (e) {
      await this.db.updateTable('plan_versions').set({ statut: 'erreur', maj_le: maintenant() }).where('plan_id', '=', planId).where('numero', '=', numero).where('statut', '=', 'en_cours').execute();
      throw e;
    } finally {
      void this.nettoyer(espace);
    }
  }

  /** Ne garde que les assouplissements dont les opérations sont applicables et valides. */
  nettoyerImpossible(s: SortieGeneration, c: Contraintes) {
    const ids = new Set(c.regles.map((r) => r.id));
    const assouplissements = s.assouplissements
      .map((a) => ({
        label: a.label.slice(0, 120),
        description: a.description.slice(0, 300),
        operations: a.operations.filter((o) => {
          if (!ids.has(o.ruleId)) return false;
          if (o.op === 'supprimer') return true;
          try {
            const regle = c.regles.find((r) => r.id === o.ruleId)!;
            return validerParams(regle.type, JSON.parse(o.paramsJson ?? 'null')) === null;
          } catch {
            return false;
          }
        }),
      }))
      .filter((a) => a.operations.length)
      .slice(0, 3);
    return { explication: s.explication.slice(0, 1500), assouplissements };
  }

  async tacheLecon(planId: string, texte: string): Promise<void> {
    const plan = await this.plan(planId);
    const saisie = JSON.parse(plan.saisie) as Saisie;
    const version = plan.version_courante
      ? await this.db.selectFrom('plan_versions').selectAll().where('plan_id', '=', planId).where('numero', '=', plan.version_courante).executeTakeFirst()
      : undefined;
    const demande = construireDemande({ plan, saisie, echanges: [], etape: 'lecon', retour: texte });
    const espace = `${planId}-l-${Date.now()}`;
    let sortie: SortieLecon | null = null;
    for (let essai = 0; essai < 2 && !sortie; essai++) {
      const fin = await this.appeler({
        userId: plan.user_id, planId, type: 'lecon', espace: `${espace}-${essai}`, schema: 'lecon', prompt: promptLecon(),
        entrees: { 'demande.json': demande, ...(version?.planning ? { 'planning.json': version.planning } : {}) },
      });
      void this.nettoyer(`${espace}-${essai}`);
      if (!fin.ok) throw this.erreurDepuisFin(fin);
      const v = validerSortieLecon(fin.sortie);
      if (v.ok) sortie = v.value;
    }
    if (!sortie) throw new ErreurIA('SORTIE_INVALIDE', MESSAGES.SORTIE_INVALIDE);
    let markdown = sortie.markdown.slice(0, 20_000);
    // Le texte d'origine est toujours conservé, même si l'IA l'a oublié.
    if (!markdown.includes(texte.trim().slice(0, 50))) {
      markdown += `\n\n## Retour d'origine\n\n${texte.trim().split('\n').map((l) => `> ${l}`).join('\n')}\n`;
    }
    const r = await this.db.insertInto('feedback_lessons').values({
      user_id: plan.user_id, plan_id: planId, plan_version: plan.version_courante, titre: sortie.titre.slice(0, 120),
      texte_origine: texte, markdown, actif: 1, cree_le: maintenant(), maj_le: maintenant(),
    }).returning('id').executeTakeFirstOrThrow();
    await this.db.insertInto('plan_messages').values({
      plan_id: planId, tour: plan.tour_questions, role: 'ia', type: 'lecon', cree_le: maintenant(),
      contenu: JSON.stringify({ leconId: r.id, titre: sortie.titre, regle: sortie.regle }),
    }).execute();
    this.progresser(planId, `Retenu pour la suite : ${sortie.regle}`, 'succes');
    await this.majPlan(planId, { etat: 'refuse', tache: null });
  }

  /** Édition du skill par l'IA : synchrone pour l'appelant (attend son tour dans la file). */
  async editionSkill(userId: number, fichier: string, contenuActuel: string, demande: string): Promise<{ contenu: string; resume: string }> {
    await this.acquerir(userId, null);
    try {
      const espace = `skill-${randomUUID()}`;
      const fin = await this.appeler({
        userId, planId: null, type: 'edition_skill', espace, schema: 'edition_skill', prompt: promptEditionSkill(fichier),
        entrees: { 'fichier-actuel.md': contenuActuel, 'demande.json': JSON.stringify({ fichier, demande }) },
      });
      void this.nettoyer(espace);
      if (!fin.ok) throw this.erreurDepuisFin(fin);
      const v = validerSortieEditionSkill(fin.sortie);
      if (!v.ok) throw new ErreurIA('SORTIE_INVALIDE', MESSAGES.SORTIE_INVALIDE);
      return v.value;
    } finally {
      this.liberer(userId);
    }
  }

  /** Point d'entrée commun : vérifie la transition puis lance la tâche. */
  async demarrer(plan: Plan, tache: TypeTache, etatCible: EtatPlan, travail: () => Promise<void>, etatSiErreur: EtatPlan = 'erreur') {
    verifierTransition(plan.etat, etatCible);
    if (plan.tache) throw new ErreurIA('OCCUPE', 'L\'IA travaille déjà sur ce planning, patiente un instant.');
    await this.majPlan(plan.id, { etat: etatCible, tache, erreur: null, etape_erreur: null });
    this.lancer(plan.id, plan.user_id, tache, travail, etatSiErreur);
  }
}
