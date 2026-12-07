import type { Contraintes, Couverture, Planning, Probleme, Rapport, Regle } from '@pv/schemas';
import { validerContraintes, validerParams, validerPlanning } from '@pv/schemas';
import { construireContexte, normaliser, probleme, type Contexte } from './contexte.ts';
import { VERIFICATEURS, correspondFixe, libelleCategorie } from './regles.ts';
import { decalageCorrect, fmtDuree, fmtJourLong, lireInstant } from './temps.ts';

const STRUCTURE = 'structure';

/** Catégories qui ne comptent pas dans la « charge » d'une journée. */
const LEGERES = new Set(['repos', 'repas', 'famille', 'voyage', 'amis', 'loisir']);
const SEUIL_JOURNEE_CHARGEE = 8 * 60;

/** Vérifie que contraintes.json est exploitable (schéma + paramètres de chaque règle). */
export function verifierContraintes(contraintes: unknown): Probleme[] {
  const out: Probleme[] = [];
  const env = validerContraintes(contraintes);
  const brut = contraintes as Partial<Contraintes> | null;
  const regles = Array.isArray(brut?.regles) ? brut!.regles : [];
  // Erreurs par règle d'abord (messages plus précis), puis le reste du schéma.
  const parRegle = new Set<string>();
  regles.forEach((r: Partial<Regle>, i) => {
    const id = typeof r?.id === 'string' ? r.id : `regles[${i}]`;
    const errs = validerParams(String(r?.type), r?.params ?? {});
    if (errs) {
      parRegle.add(`/regles/${i}`);
      const code = errs[0].startsWith('type de règle inconnu') ? 'TYPE_INCONNU' : 'PARAMS_INVALIDES';
      out.push(probleme(id, code, `Règle « ${id} » (${String(r?.type)}) : ${errs.join(' ; ')}.`));
    }
  });
  const ids = new Set<string>();
  for (const r of regles) {
    if (r && typeof r.id === 'string') {
      if (ids.has(r.id)) out.push(probleme(r.id, 'ID_DUPLIQUE', `Deux règles portent l'identifiant « ${r.id} ».`));
      ids.add(r.id);
    }
  }
  if (!env.ok) {
    const reste = env.errors.filter((e) => ![...parRegle].some((p) => e.startsWith(p)));
    if (reste.length) out.push(probleme(STRUCTURE, 'CONTRAINTES_INVALIDES', `contraintes.json ne respecte pas le schéma : ${reste.join(' ; ')}.`));
  }
  const goals = new Set((brut?.goals ?? []).map((g) => g.id));
  for (const r of regles) {
    const goalId = (r?.params as { goalId?: string } | undefined)?.goalId;
    if (goalId && !goals.has(goalId)) {
      out.push(probleme(r.id, 'OBJECTIF_INCONNU', `La règle « ${r.id} » vise l'objectif « ${goalId} », absent de la liste goals.`));
    }
  }
  return out;
}

function verifierStructure(planning: Planning, contraintes: Contraintes): { erreurs: Probleme[]; avertissements: Probleme[]; fixes: Set<string> } {
  const erreurs: Probleme[] = [];
  const avertissements: Probleme[] = [];
  const ids = new Set<string>();
  if (planning.period.start !== contraintes.period.start || planning.period.end !== contraintes.period.end) {
    erreurs.push(probleme(STRUCTURE, 'PERIODE_DIFFERENTE',
      `La période du planning (${planning.period.start} → ${planning.period.end}) doit être exactement celle des règles (${contraintes.period.start} → ${contraintes.period.end}).`));
  }
  const goals = new Set(contraintes.goals.map((g) => g.id));
  const fixesDeclares = contraintes.regles
    .filter((r) => r.type === 'evenement_fixe')
    .map((r) => ({ titre: normaliser(r.params.titre), debut: lireInstant(r.params.start), fin: lireInstant(r.params.end) }));
  const fixes = new Set<string>();
  for (const ev of planning.events) {
    if (ids.has(ev.id)) erreurs.push(probleme(STRUCTURE, 'ID_DUPLIQUE', `Deux événements portent l'identifiant « ${ev.id} ». Chaque id doit être unique.`, [ev.id]));
    ids.add(ev.id);
    const debut = lireInstant(ev.start);
    const fin = lireInstant(ev.end);
    if (!debut || !fin) {
      erreurs.push(probleme(STRUCTURE, 'HORAIRE_INVALIDE', `« ${ev.title} » a un horaire illisible (${ev.start} → ${ev.end}).`, [ev.id]));
      continue;
    }
    for (const [nom, iso] of [['début', ev.start], ['fin', ev.end]] as const) {
      if (!decalageCorrect(iso)) {
        const attendu = lireInstant(iso)!.setZone('Europe/Paris').toFormat('ZZ');
        erreurs.push(probleme(STRUCTURE, 'DECALAGE_HORAIRE',
          `« ${ev.title} » : le décalage horaire de l'heure de ${nom} (${iso}) est faux pour Paris à cette date ; il faut ${attendu} (attention au changement d'heure).`, [ev.id]));
      }
    }
    if (+fin <= +debut) {
      erreurs.push(probleme(STRUCTURE, 'FIN_AVANT_DEBUT', `« ${ev.title} » finit avant d'avoir commencé (${ev.start} → ${ev.end}).`, [ev.id]));
      continue;
    }
    if (ev.goalId && !goals.has(ev.goalId)) {
      avertissements.push(probleme(STRUCTURE, 'OBJECTIF_INCONNU', `« ${ev.title} » est rattaché à l'objectif « ${ev.goalId} », qui n'existe pas.`, [ev.id]));
    }
    if (ev.fixed) {
      const declare = fixesDeclares.some((f) => f.debut && f.fin && +f.debut === +debut && +f.fin === +fin);
      // Un fixe déclaré mais déplacé est signalé par la règle evenement_fixe (EVENEMENT_FIXE_MODIFIE).
      const fixeDeplace = fixesDeclares.some((f) => f.titre && normaliser(ev.title).includes(f.titre));
      if (declare) fixes.add(ev.id);
      else if (!fixeDeplace) erreurs.push(probleme(STRUCTURE, 'FIXE_NON_DECLARE',
        `« ${ev.title} » est marqué "fixed": true sans correspondre à un événement fixe des règles. Seuls les événements imposés par l'utilisateur sont fixes : mets "fixed": false.`, [ev.id]));
    }
  }
  return { erreurs, avertissements, fixes };
}

function avertissementsGeneraux(ctx: Contexte): Probleme[] {
  const out: Probleme[] = [];
  const charge = new Map<string, number>();
  for (const e of ctx.evenements) {
    if (LEGERES.has(e.ev.category)) continue;
    for (const s of e.segments) charge.set(s.jour, (charge.get(s.jour) ?? 0) + s.duree);
  }
  for (const [jour, total] of [...charge].sort()) {
    if (total > SEUIL_JOURNEE_CHARGEE) {
      out.push(probleme('general', 'JOURNEE_CHARGEE', `Le ${fmtJourLong(jour)} est chargé : ${fmtDuree(total)} d'activités prenantes.`));
    }
  }
  for (const g of ctx.contraintes.goals) {
    if (!ctx.evenements.some((e) => e.ev.goalId === g.id)) {
      out.push(probleme('general', 'OBJECTIF_NON_PLANIFIE', `L'objectif « ${g.label} » n'a aucun événement dans le planning.`));
    }
  }
  return out;
}

function couverture(ctx: Contexte, erreurs: Probleme[]): Couverture[] {
  return ctx.contraintes.goals.map((g) => {
    const evs = ctx.evenements.filter((e) => e.ev.goalId === g.id);
    const vol = ctx.contraintes.regles.find((r) => r.type === 'volume_objectif' && r.params.goalId === g.id);
    const ech = ctx.contraintes.regles.find((r) => r.type === 'echeance' && r.params.goalId === g.id);
    const parOccurrences = vol?.type === 'volume_objectif' && vol.params.occurrences !== undefined && vol.params.totalMinutes === undefined;
    const planned = parOccurrences ? evs.length : evs.reduce((s, e) => s + e.duree, 0);
    const target = vol?.type === 'volume_objectif' ? (parOccurrences ? vol.params.occurrences! : vol.params.totalMinutes!) : null;
    const reglesLiees = new Set([vol?.id, ech?.id].filter(Boolean));
    const ok = evs.length > 0 && !erreurs.some((e) => reglesLiees.has(e.ruleId));
    return {
      goalId: g.id,
      label: g.label,
      planned,
      target,
      unit: parOccurrences ? 'occurrences' : 'minutes',
      echeance: ech?.type === 'echeance' ? ech.params.avant : null,
      ok,
    };
  });
}

/**
 * Vérifie un planning contre des contraintes. Fonction pure, sans effet de bord.
 * Les entrées sont `unknown` : elles sont validées par JSON Schema avant tout.
 */
export function verifier(planningBrut: unknown, contraintesBrutes: unknown): Rapport {
  const erreursContraintes = verifierContraintes(contraintesBrutes);
  const vp = validerPlanning(planningBrut);
  const errors: Probleme[] = [...erreursContraintes];
  if (!vp.ok) {
    errors.push(probleme(STRUCTURE, 'SCHEMA_INVALIDE', `planning.json ne respecte pas le schéma : ${vp.errors.join(' ; ')}.`));
  }
  if (!vp.ok || erreursContraintes.some((e) => e.code !== 'OBJECTIF_INCONNU')) {
    const nb = Array.isArray((contraintesBrutes as Contraintes)?.regles) ? (contraintesBrutes as Contraintes).regles.length : 0;
    return { ok: false, checkedRules: nb, errors, warnings: [], coverage: [] };
  }
  const planning = vp.value;
  const contraintes = contraintesBrutes as Contraintes;
  const structure = verifierStructure(planning, contraintes);
  errors.push(...structure.erreurs);
  const warnings: Probleme[] = [...structure.avertissements];
  const ctx = construireContexte(planning, contraintes, structure.fixes);

  for (const regle of contraintes.regles) {
    const verif = VERIFICATEURS[regle.type] as (c: Contexte, r: Regle) => Probleme[];
    const problemes = verif(ctx, regle);
    // VOLUME_EXCESSIF n'est jamais bloquant ; une règle « conseil » ne produit que des avertissements.
    for (const p of problemes) {
      if (regle.severity === 'conseil' || p.code === 'VOLUME_EXCESSIF') warnings.push(p);
      else errors.push(p);
    }
  }
  warnings.push(...avertissementsGeneraux(ctx));
  return {
    ok: errors.length === 0,
    checkedRules: contraintes.regles.length,
    errors,
    warnings,
    coverage: couverture(ctx, errors),
  };
}

export { correspondFixe, libelleCategorie };
