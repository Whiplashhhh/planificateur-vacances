/** Protocole interne entre l'API (conteneur app) et le runner (conteneur Codex). */

export type TypeAppel = 'questions' | 'formalisation' | 'generation' | 'relance' | 'lecon' | 'edition_skill';
export type SchemaSortie = 'questions' | 'formalisation' | 'generation' | 'lecon' | 'edition_skill';

export interface RequeteExecution {
  /** Identifiant unique de l'exécution (journal). */
  id: string;
  /** Dossier de travail ; réutilisé tel quel pour une relance (codex exec resume). */
  espace: string;
  type: TypeAppel;
  modele: string;
  effort: string;
  prompt: string;
  /**
   * Fichiers de correction partagés (corrections/*.md), seule partie du skill modifiable depuis l'appli.
   * SKILL.md, les références et les scripts viennent de l'image du runner (dépôt Git), jamais de l'API.
   */
  corrections: Record<string, string>;
  /** Leçons actives de l'utilisateur : nom de fichier → Markdown. */
  lecons: Record<string, string>;
  /** Fichiers d'entrée à la racine du dossier : demande.json, contraintes.json… */
  entrees: Record<string, string>;
  schemaSortie: SchemaSortie;
  /** Fichiers à renvoyer à la fin (ex. planning.json). */
  recuperer: string[];
  reprendreSession: string | null;
  timeoutMs: number;
  /**
   * Labo (admin uniquement) : variante TEMPORAIRE du skill pour une expérience. Fichier → contenu,
   * ou null pour le retirer. Appliquée au dossier de travail jetable, jamais à l'image ni au dépôt.
   * Quand elle est présente, AGENTS.md ne cite pas le skill : seul l'en-tête permet de le découvrir.
   */
  varianteSkill?: Record<string, string | null> | null;
}

export interface Usage {
  entree: number;
  cache: number;
  sortie: number;
  raisonnement: number;
}

export type CodeErreurRunner =
  | 'TIMEOUT'
  | 'LIMITE_ABONNEMENT'
  | 'SORTIE_ABSENTE'
  | 'CODEX_ECHEC'
  | 'REQUETE_INVALIDE'
  | 'NON_AUTHENTIFIE';

export interface FinExecution {
  t: 'fin';
  ok: boolean;
  sortie: unknown | null;
  fichiers: Record<string, string | null>;
  sessionId: string | null;
  usage: Usage;
  erreur: { code: CodeErreurRunner; message: string } | null;
  dureeMs: number;
}

export type MessageRunner = { t: 'evenement'; e: Record<string, unknown> } | FinExecution;

/** Noms de fichiers autorisés dans un dossier de travail. */
export const NOMS_ENTREES = ['demande.json', 'contraintes.json', 'planning.json', 'rapport.json', 'fichier-actuel.md'] as const;
/** Fichiers modifiables depuis l'appli : uniquement les corrections. */
export const NOM_CORRECTION = /^corrections\/[a-z0-9][a-z0-9-]{0,60}\.md$/;
export const NOM_LECON = /^[a-z0-9][a-z0-9-]{0,80}\.md$/;
/** Fichiers qu'une variante de labo peut remplacer ou retirer. */
export const NOM_VARIANTE = /^(SKILL\.md|references\/[a-z0-9][a-z0-9-]{0,60}\.md|scripts\/verify)$/;
/** L'outil ne peut qu'être RETIRÉ (valeur null), jamais remplacé par un autre script. */
export const OUTIL_RETIRABLE = 'scripts/verify';
