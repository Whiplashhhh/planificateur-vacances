/**
 * Traduit le flux d'événements JSON de Codex (`codex exec --json`) en étapes lisibles
 * (« Je lis tes règles… », « Vérification : 2 chevauchements trouvés, je corrige… »).
 */

export interface Etape {
  message: string;
  niveau: 'info' | 'verification' | 'succes' | 'alerte';
}

const NOMS_CODES: Record<string, [string, string]> = {
  CHEVAUCHEMENT: ['chevauchement', 'chevauchements'],
  HORS_PERIODE: ['événement hors période', 'événements hors période'],
  HORS_FENETRE: ['horaire hors plage', 'horaires hors plage'],
  HORS_FENETRE_CATEGORIE: ['horaire hors plage', 'horaires hors plage'],
  JOUR_INTERDIT: ['jour interdit', 'jours interdits'],
  BLOC_TROP_COURT: ['bloc trop court', 'blocs trop courts'],
  BLOC_TROP_LONG: ['bloc trop long', 'blocs trop longs'],
  TRAVAIL_JOUR_FERIE: ['travail un jour férié', 'travaux un jour férié'],
  VOLUME_INSUFFISANT: ['objectif pas assez couvert', 'objectifs pas assez couverts'],
  OCCURRENCES_INSUFFISANTES: ['objectif pas assez couvert', 'objectifs pas assez couverts'],
  MAX_JOUR_DEPASSE: ['journée trop chargée', 'journées trop chargées'],
  ECHEANCE_DEPASSEE: ['échéance dépassée', 'échéances dépassées'],
  ECHEANCE_SANS_EVENEMENT: ['échéance oubliée', 'échéances oubliées'],
  EVENEMENT_FIXE_MANQUANT: ['événement fixe oublié', 'événements fixes oubliés'],
  EVENEMENT_FIXE_MODIFIE: ['événement fixe déplacé', 'événements fixes déplacés'],
  PENDANT_INDISPONIBILITE: ['activité pendant une absence', 'activités pendant une absence'],
  PAUSE_MANQUANTE: ['pause manquante', 'pauses manquantes'],
  REPAS_NON_PROTEGE: ['repas pas protégé', 'repas pas protégés'],
  JOURS_OFF_INSUFFISANTS: ['semaine sans jour off', 'semaines sans jour off'],
  TRAJET_INSUFFISANT: ['trajet trop court', 'trajets trop courts'],
  DECALAGE_HORAIRE: ['erreur de fuseau horaire', 'erreurs de fuseau horaire'],
};

export function resumerErreurs(errors: { code: string }[]): string {
  const compte = new Map<string, number>();
  for (const e of errors) compte.set(e.code, (compte.get(e.code) ?? 0) + 1);
  const parties = [...compte]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([code, n]) => {
      const [s, p] = NOMS_CODES[code] ?? ['point à corriger', 'points à corriger'];
      return `${n} ${n > 1 ? p : s}`;
    });
  return parties.join(', ');
}

type Item = { type?: string; command?: string; aggregated_output?: string; exit_code?: number | null; changes?: { path?: string }[]; status?: string };

function rapportDepuisSortie(sortie: string | undefined): { ok: boolean; errors: { code: string }[] } | null {
  if (!sortie) return null;
  const debut = sortie.indexOf('{');
  if (debut < 0) return null;
  try {
    const r = JSON.parse(sortie.slice(debut));
    if (typeof r.ok === 'boolean' && Array.isArray(r.errors)) return r;
  } catch {
    /* sortie partielle */
  }
  return null;
}

/** Renvoie l'étape lisible correspondant à un événement, ou null s'il n'y a rien à montrer. */
export function traduireEvenement(ev: Record<string, unknown>, typeAppel: string): Etape | null {
  const type = ev.type as string | undefined;
  if (type === 'thread.started') {
    return {
      niveau: 'info',
      message: typeAppel === 'questions' ? 'Je lis ta demande…'
        : typeAppel === 'formalisation' ? 'Je rassemble tout ce que tu m\'as dit…'
        : typeAppel === 'lecon' ? 'Je lis ton retour…'
        : typeAppel === 'relance' ? 'Je reprends le planning pour corriger les erreurs…'
        : 'Je lis tes règles…',
    };
  }
  const item = ev.item as Item | undefined;
  if (!item) return null;
  if (item.type === 'command_execution') {
    const cmd = item.command ?? '';
    const estVerif = /scripts\/verify|verify\.mjs/.test(cmd);
    if (type === 'item.started') {
      if (estVerif) return { niveau: 'verification', message: typeAppel === 'formalisation' ? 'Vérification de tes règles…' : 'Vérification du planning…' };
      if (/lecons/.test(cmd)) return { niveau: 'info', message: 'Je relis tes retours précédents…' };
      if (/SKILL\.md|references/.test(cmd)) return { niveau: 'info', message: 'Je relis ma méthode…' };
      if (/contraintes\.json/.test(cmd)) return { niveau: 'info', message: 'Je lis tes règles…' };
      if (/demande\.json/.test(cmd)) return { niveau: 'info', message: 'Je lis ta demande…' };
      return null;
    }
    if (type === 'item.completed' && estVerif) {
      const r = rapportDepuisSortie(item.aggregated_output);
      if (!r) return null;
      if (r.ok) return { niveau: 'succes', message: typeAppel === 'formalisation' ? 'Règles valides ✓' : 'Vérification : tout est bon ✓' };
      return { niveau: 'alerte', message: `Vérification : ${resumerErreurs(r.errors)} — je corrige…` };
    }
    return null;
  }
  if (item.type === 'file_change' && type === 'item.started') {
    const chemins = (item.changes ?? []).map((c) => c.path ?? '').join(' ');
    if (chemins.includes('planning.json')) return { niveau: 'info', message: 'Je place les activités dans ton agenda…' };
    if (chemins.includes('contraintes.json')) return { niveau: 'info', message: 'Je mets tes règles au propre…' };
    return null;
  }
  return null;
}
