/**
 * Machine à états d'un planning (voir docs/modele-dialogue.md).
 *
 * brouillon → questions → recap_regles → generation → propose → accepte
 *                ↑ (2e tour max)            ↓            ↓
 *                                        impossible    refuse → generation
 *                                        erreur
 */
import type { EtatPlan } from '../db/types.ts';

export const TRANSITIONS: Record<EtatPlan, EtatPlan[]> = {
  brouillon: ['questions', 'recap_regles'],
  questions: ['questions', 'recap_regles', 'brouillon', 'erreur'],
  recap_regles: ['recap_regles', 'generation', 'questions', 'brouillon', 'erreur'],
  generation: ['propose', 'impossible', 'erreur'],
  propose: ['accepte', 'refuse', 'generation', 'recap_regles', 'propose'],
  accepte: ['generation', 'propose', 'recap_regles', 'accepte'],
  refuse: ['generation', 'recap_regles', 'propose', 'refuse'],
  impossible: ['generation', 'recap_regles'],
  erreur: ['brouillon', 'questions', 'recap_regles', 'generation', 'propose'],
};

export const MAX_TOURS_QUESTIONS = 2;

export function transitionPossible(de: EtatPlan, vers: EtatPlan): boolean {
  return TRANSITIONS[de].includes(vers);
}

export class TransitionInterdite extends Error {
  constructor(public de: EtatPlan, public vers: EtatPlan) {
    super(`Transition interdite : ${de} → ${vers}`);
  }
}

export function verifierTransition(de: EtatPlan, vers: EtatPlan): void {
  if (!transitionPossible(de, vers)) throw new TransitionInterdite(de, vers);
}

/** Libellés affichés (badges). */
export const LIBELLES_ETATS: Record<EtatPlan, string> = {
  brouillon: 'Brouillon',
  questions: 'Questions',
  recap_regles: 'Règles à valider',
  generation: 'En génération',
  propose: 'À valider',
  accepte: 'Validé',
  refuse: 'À revoir',
  impossible: 'Impossible',
  erreur: 'Erreur',
};
