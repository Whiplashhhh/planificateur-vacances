/**
 * Labo : construit une variante du skill en retirant des parties (celles de la page « envers du décor »).
 * Une partie de SKILL.md est retirée de son texte ; une partie « références » supprime le fichier entier.
 */
import { PARTIES, type Partie, type Sources } from './explications.ts';

export const TOUTES_PARTIES: Partie[] = PARTIES.flatMap((g) => g.parties);

/** Fichier de référence correspondant à une partie (ref-formats → references/formats.md), sinon null. */
export function fichierReference(p: Partie): string | null {
  return p.ou.startsWith('references/') ? p.ou : null;
}

export interface Variante {
  /** Fichiers à envoyer au runner : contenu modifié, ou null pour retirer le fichier. */
  fichiers: Record<string, string | null>;
  /** Parties introuvables (skill modifié depuis) : signalées, pas retirées. */
  introuvables: string[];
}

/** Retraits « entiers », en plus des parties : tout le skill, ou l'outil (retiré, jamais remplacé). */
export const RETRAITS_ENTIERS = [
  { id: 'skill-entier', titre: 'Tout le skill (SKILL.md et références)' },
  { id: 'outil-verify', titre: 'L\'outil scripts/verify' },
] as const;

export function titreRetrait(id: string): string {
  return RETRAITS_ENTIERS.find((r) => r.id === id)?.titre ?? TOUTES_PARTIES.find((p) => p.id === id)?.titre ?? id;
}

export function construireVariante(sources: Sources, ids: string[]): Variante {
  let skill = sources.skill;
  const fichiers: Record<string, string | null> = {};
  const introuvables: string[] = [];
  if (ids.includes('outil-verify')) fichiers['scripts/verify'] = null;
  if (ids.includes('skill-entier')) {
    fichiers['SKILL.md'] = null;
    for (const f of Object.keys(sources.fichiers)) if (f.startsWith('references/')) fichiers[f] = null;
    return { fichiers, introuvables };
  }
  for (const id of ids) {
    const p = TOUTES_PARTIES.find((x) => x.id === id);
    if (!p) continue;
    const ref = fichierReference(p);
    if (ref) {
      if (ref in sources.fichiers) fichiers[ref] = null;
      else introuvables.push(p.titre);
      continue;
    }
    const morceaux = (p.morceaux ? p.morceaux(sources) : [p.extrait(sources)]).filter((m): m is string => !!m);
    if (!morceaux.length || morceaux.some((m) => !skill.includes(m))) {
      introuvables.push(p.titre);
      continue;
    }
    for (const m of morceaux) skill = skill.replace(m, '');
  }
  skill = skill.replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n');
  if (skill !== sources.skill) fichiers['SKILL.md'] = skill;
  return { fichiers, introuvables };
}

/**
 * Expériences toutes prêtes pour la démo. « constate » : ce qu'on a observé avec le vrai Codex
 * (gpt-6.2-sol, effort rapide, 09/12/2026). L'IA n'est pas déterministe : relancer peut donner autre chose.
 */
export const PRESETS: { id: string; titre: string; ids: string[]; constate: string; casse: boolean }[] = [
  { id: 'temoin', titre: 'Témoin : skill complet', ids: [], casse: false, constate: 'Planning valide en ≈ 40 s : SKILL.md et références lus, verify lancé, dernier passage OK.' },
  { id: 'sans-outil', titre: 'Sans l\'outil verify', ids: ['outil-verify'], casse: true, constate: 'Planning correct… mais déclaré « impossible » : le skill interdit de conclure sans un passage de verify réussi. L\'appli dirait à tort « tes règles se contredisent ».' },
  { id: 'sans-rien', titre: 'Ni skill ni outil', ids: ['skill-entier', 'outil-verify'], casse: true, constate: 'Aucun planning.json… et pourtant l\'IA répond « 8 h de révisions sont planifiées ». Elle invente sa réussite.' },
  { id: 'sans-skill', titre: 'Sans le skill (mais avec l\'outil)', ids: ['skill-entier'], casse: false, constate: 'Surprise : ça marche. Codex trouve scripts/verify, lit son usage (--planning planning.json), se trompe de format, et corrige grâce aux messages d\'erreur. L\'outil se documente tout seul.' },
  { id: 'sans-formats', titre: 'Sans formats.md ni l\'exemple', ids: ['ref-formats', 'exemple'], casse: false, constate: 'Ça marche aussi : les messages de verify (SCHEMA_INVALIDE…) suffisent à retrouver le format. Redondance voulue.' },
  { id: 'sans-boucle', titre: 'Sans boucle de vérification ni section Outils', ids: ['boucle', 'outils'], casse: false, constate: 'verify est quand même lancé (la description et le message final le citent), avec moins d\'effort : ≈ 90 k tokens au lieu de 145 k.' },
];
