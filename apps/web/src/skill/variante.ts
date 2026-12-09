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

/** Expériences toutes prêtes pour la démo. */
export const PRESETS: { id: string; titre: string; ids: string[]; attendu: string }[] = [
  { id: 'temoin', titre: 'Témoin : skill complet', ids: [], attendu: 'Planning valide, verify lancé au moins une fois, références lues.' },
  { id: 'sans-boucle', titre: 'Sans boucle de vérification ni outils', ids: ['boucle', 'outils'], attendu: 'verify lancé moins souvent, voire jamais : les erreurs restent dans le planning.' },
  { id: 'sans-formats', titre: 'Sans references/formats.md', ids: ['ref-formats'], attendu: 'L\'IA invente les noms de champs : planning.json au mauvais format, ou absent.' },
  { id: 'sans-methode', titre: 'Sans la méthode de placement', ids: ['methode'], attendu: 'Plus d\'allers-retours avec verify, plus de tokens ; erreurs si la boucle ne suffit pas.' },
  { id: 'sans-entete', titre: 'Sans en-tête (name + description)', ids: ['entete-nom'], attendu: 'Codex ne découvre pas le skill : il improvise sans méthode, sans format et sans verify.' },
];
