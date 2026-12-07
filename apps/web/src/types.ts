import type { Contraintes, Couverture, Planning, Probleme, Rapport, Regle } from '@pv/schemas';
import type { Saisie } from '@pv/schemas/saisie';

export type EtatPlan = 'brouillon' | 'questions' | 'recap_regles' | 'generation' | 'propose' | 'accepte' | 'refuse' | 'impossible' | 'erreur';

export interface Utilisateur { id: number; pseudo: string; identifiant: string; role: 'admin' | 'user' }
export interface Quota { utilises: number; restants: number; limite: number; restantsGlobal: number; remiseAZero: string }
export interface Moi { utilisateur: Utilisateur | null; csrf?: string; quota?: Quota }

export interface JourFerie { date: string; nom: string }
export interface Periode {
  code: string; libelle: string; anneeScolaire: string; zone: string; debut: string; fin: string; reprise: string;
  texte: string; nbJours: number; joursFeries: JourFerie[]; passee: boolean; enCours: boolean;
}

export interface ResumePlan {
  id: string; titre: string; etat: EtatPlan; libelleEtat: string; tache: string | null; periodeCode: string;
  debut: string; fin: string; texteDates: string; nbJours: number; majLe: string; objectifs: string[];
  apercu: { evenements: number; categories: string[]; reglesVerifiees: number; resume: string } | null;
}

export interface Message { id: number; tour: number; role: 'ia' | 'utilisateur' | 'systeme'; type: string; contenu: Record<string, unknown>; creeLe: string }
export interface RegleLisible { id: string; texte: string; type: Regle['type']; source: Regle['source']; severity: Regle['severity']; params: Record<string, unknown> }
export interface Assouplissement { label: string; description: string; operations: unknown[] }
export interface Progression { type: 'progression'; message: string; niveau: 'info' | 'verification' | 'succes' | 'alerte'; date: string }

export interface DetailPlan {
  plan: {
    id: string; titre: string; etat: EtatPlan; libelleEtat: string; tache: string | null; erreur: string | null; etapeErreur: string | null;
    anneeScolaire: string | null; zone: string | null; periodeCode: string; debut: string; fin: string; texteDates: string; nbJours: number;
    joursFeries: JourFerie[]; tourQuestions: number; maxTours: number; versionCourante: number | null; creeLe: string; majLe: string;
  };
  saisie: Saisie;
  messages: Message[];
  regles: { numero: number; contraintes: Contraintes; lisibles: RegleLisible[] } | null;
  versions: { numero: number; statut: string; decision: string | null; cree_le: string; resume: string; relances: number; regles_numero: number }[];
  version: {
    numero: number; statut: string; decision: string | null; resume: string; relances: number;
    planning: Planning | null; rapport: Rapport | null; impossible: { explication: string; assouplissements: Assouplissement[] } | null; reglesNumero: number;
  } | null;
  file: number;
  progression: Progression[];
}

export type { Contraintes, Couverture, Planning, Probleme, Rapport, Regle, Saisie };
