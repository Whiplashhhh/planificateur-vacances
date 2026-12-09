import type { Generated, Insertable, Selectable, Updateable } from 'kysely';

export type Role = 'admin' | 'user';

export type EtatPlan =
  | 'brouillon'
  | 'questions'
  | 'recap_regles'
  | 'generation'
  | 'propose'
  | 'accepte'
  | 'refuse'
  | 'impossible'
  | 'erreur';

export type TypeAppel = 'questions' | 'formalisation' | 'generation' | 'relance' | 'lecon' | 'edition_skill';
export type StatutAppel = 'en_cours' | 'succes' | 'echec' | 'quota' | 'timeout' | 'limite_abonnement';
export type TypeTache = 'questions' | 'formalisation' | 'generation' | 'lecon';

export interface UsersTable {
  id: Generated<number>;
  pseudo: string;
  identifiant: string;
  password_hash: string;
  role: Role;
  actif: number;
  cree_le: string;
  derniere_connexion: string | null;
}

export interface InviteCodesTable {
  id: Generated<number>;
  code_hash: string;
  indice: string;
  note: string;
  cree_par: number | null;
  cree_le: string;
  utilise_par: number | null;
  utilise_le: string | null;
  revoque_le: string | null;
}

export interface SessionsTable {
  id_hash: string;
  user_id: number;
  csrf: string;
  cree_le: string;
  expire_le: string;
}

export interface PlansTable {
  id: string;
  user_id: number;
  titre: string;
  annee_scolaire: string | null;
  zone: string | null;
  periode_code: string;
  date_debut: string;
  date_fin: string;
  jours_feries: string;
  etat: EtatPlan;
  saisie: string;
  tour_questions: number;
  tache: TypeTache | null;
  erreur: string | null;
  etape_erreur: string | null;
  version_courante: number | null;
  regles_courantes: number | null;
  duplique_de: string | null;
  cree_le: string;
  maj_le: string;
}

export interface PlanMessagesTable {
  id: Generated<number>;
  plan_id: string;
  tour: number;
  role: 'ia' | 'utilisateur' | 'systeme';
  type: string;
  contenu: string;
  cree_le: string;
}

export interface PlanRulesVersionsTable {
  id: Generated<number>;
  plan_id: string;
  numero: number;
  contraintes: string;
  origine: 'formalisation' | 'edition' | 'assouplissement' | 'retour';
  resume: string;
  cree_le: string;
}

export interface PlanVersionsTable {
  id: Generated<number>;
  plan_id: string;
  numero: number;
  regles_numero: number;
  planning: string | null;
  rapport: string | null;
  statut: 'en_cours' | 'valide' | 'impossible' | 'erreur';
  session_codex: string | null;
  relances: number;
  resume: string;
  impossible: string | null;
  decision: 'accepte' | 'refuse' | null;
  cree_le: string;
  maj_le: string;
}

export interface FeedbackLessonsTable {
  id: Generated<number>;
  user_id: number;
  plan_id: string | null;
  plan_version: number | null;
  titre: string;
  texte_origine: string;
  markdown: string;
  actif: number;
  cree_le: string;
  maj_le: string;
}

export interface SkillVersionsTable {
  id: Generated<number>;
  fichier: string;
  contenu: string;
  auteur_id: number | null;
  resume: string;
  cree_le: string;
  active: number;
}

export interface AiCallsTable {
  id: Generated<number>;
  user_id: number;
  plan_id: string | null;
  type: TypeAppel;
  statut: StatutAppel;
  modele: string;
  debut: string;
  jour: string;
  fin: string | null;
  duree_ms: number | null;
  tokens_entree: number;
  tokens_cache: number;
  tokens_sortie: number;
  tokens_raisonnement: number;
  relance_num: number;
  code_erreur: string | null;
}

export interface LaboExperiencesTable {
  id: Generated<number>;
  user_id: number;
  libelle: string;
  /** JSON : libellés des parties retirées ou modifiées. */
  retraits: string;
  effort: string;
  statut: 'en_cours' | 'termine' | 'erreur';
  /** JSON : EtapeLabo[] (commandes lancées par Codex, résultats de verify). */
  etapes: string;
  /** JSON : ResultatLabo. */
  resultat: string | null;
  erreur: string | null;
  cree_le: string;
  maj_le: string;
}

export interface SettingsTable {
  cle: string;
  valeur: string;
}

export interface CacheTable {
  cle: string;
  valeur: string;
  expire_le: string;
}

export interface DB {
  users: UsersTable;
  invite_codes: InviteCodesTable;
  sessions: SessionsTable;
  plans: PlansTable;
  plan_messages: PlanMessagesTable;
  plan_rules_versions: PlanRulesVersionsTable;
  plan_versions: PlanVersionsTable;
  feedback_lessons: FeedbackLessonsTable;
  skill_versions: SkillVersionsTable;
  ai_calls: AiCallsTable;
  labo_experiences: LaboExperiencesTable;
  settings: SettingsTable;
  cache: CacheTable;
}

export type User = Selectable<UsersTable>;
export type Plan = Selectable<PlansTable>;
export type PlanVersion = Selectable<PlanVersionsTable>;
export type NouveauPlan = Insertable<PlansTable>;
export type MajPlan = Updateable<PlansTable>;
