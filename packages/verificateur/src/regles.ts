/**
 * Un vérificateur par type de règle (ensemble fermé). Chaque fonction est pure :
 * elle reçoit le contexte (planning lu) et la règle, et renvoie la liste des problèmes.
 */
import { DateTime } from 'luxon';
import type { Probleme, RegleDe, TypeRegle, Categorie } from '@pv/schemas/types';
import { CATEGORIES_TRAVAIL } from '@pv/schemas/types';
import { dansCategories, normaliser, probleme, titre, type Contexte, type EvenementLu } from './contexte.ts';
import {
  debutJour, fmtDuree, fmtHeure, fmtHeureMinutes, fmtIntervalle, fmtJour, fmtJourLong,
  joursEntre, lireInstant, minutesDe,
} from './temps.ts';

type V<T extends TypeRegle> = (ctx: Contexte, r: RegleDe<T>) => Probleme[];

const LIBELLES: Record<Categorie, string> = {
  revision: 'révisions', projet: 'projet', stage: 'stage / alternance', famille: 'famille', amis: 'amis',
  shopping: 'shopping', sport: 'sport', repos: 'repos', voyage: 'voyage', administratif: 'démarches',
  job: 'job', loisir: 'loisirs', repas: 'repas', autre: 'autre',
};
export const libelleCategorie = (c: Categorie) => LIBELLES[c] ?? c;

const COMPLEMENTS: Record<Categorie, string> = {
  revision: 'de révisions', projet: 'de projet', stage: 'de stage', famille: 'en famille', amis: 'entre amis',
  shopping: 'de shopping', sport: 'de sport', repos: 'de repos', voyage: 'de voyage', administratif: 'de démarches',
  job: 'de job', loisir: 'de loisirs', repas: 'de repas', autre: '« autre »',
};
/** « de révisions », « entre amis », « en famille »… */
export const complementCategorie = (c: Categorie) => COMPLEMENTS[c] ?? `« ${c} »`;
const maj = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ periode
const periode: V<'periode'> = (ctx, r) =>
  ctx.evenements
    .filter((e) => +e.debut < +ctx.debutPeriode || +e.fin > +ctx.finPeriode)
    .map((e) =>
      probleme(r, 'HORS_PERIODE',
        `${titre(e)} (${fmtIntervalle(e.debut, e.fin)}) sort de la période des vacances (du ${fmtJourLong(ctx.contraintes.period.start)} au ${fmtJourLong(ctx.contraintes.period.end)} inclus). Déplace-le à l'intérieur.`,
        [e.ev.id]));

// ------------------------------------------------------------------ pas_de_chevauchement
const pasDeChevauchement: V<'pas_de_chevauchement'> = (ctx, r) => {
  const out: Probleme[] = [];
  const evs = ctx.evenements;
  for (let i = 0; i < evs.length; i++) {
    for (let j = i + 1; j < evs.length && +evs[j].debut < +evs[i].fin; j++) {
      const a = evs[i];
      const b = evs[j];
      const debut = +a.debut > +b.debut ? a.debut : b.debut;
      const fin = +a.fin < +b.fin ? a.fin : b.fin;
      out.push(probleme(r, 'CHEVAUCHEMENT',
        `${titre(a)} et ${titre(b)} se chevauchent ${fmtIntervalle(debut, fin)}. Décale l'un des deux ou raccourcis-le.`,
        [a.ev.id, b.ev.id]));
    }
  }
  return out;
};

// ------------------------------------------------------------------ fenêtres
function horsFenetre(e: EvenementLu, debut: number, fin: number) {
  return e.segments.find((s) => s.debut < debut || s.fin > fin);
}

const fenetreJournaliere: V<'fenetre_journaliere'> = (ctx, r) => {
  const { debut, fin, categories, saufCategories } = r.params;
  const d = minutesDe(debut);
  const f = minutesDe(fin);
  return ctx.evenements
    .filter((e) => !e.fixeDeclare)
    .filter((e) => (!categories?.length || categories.includes(e.ev.category)) && !saufCategories?.includes(e.ev.category))
    .filter((e) => horsFenetre(e, d, f))
    .map((e) => probleme(r, 'HORS_FENETRE',
      `${titre(e)} (${fmtIntervalle(e.debut, e.fin)}) sort de la plage autorisée ${fmtHeureMinutes(d)}–${fmtHeureMinutes(f)}. Place-le entre ${fmtHeureMinutes(d)} et ${fmtHeureMinutes(f)}.`,
      [e.ev.id]));
};

const fenetreCategorie: V<'fenetre_categorie'> = (ctx, r) => {
  const { categorie, debut, fin, joursInterdits } = r.params;
  const d = minutesDe(debut);
  const f = minutesDe(fin);
  const out: Probleme[] = [];
  for (const e of ctx.evenements) {
    if (e.fixeDeclare || e.ev.category !== categorie) continue;
    if (horsFenetre(e, d, f)) {
      out.push(probleme(r, 'HORS_FENETRE_CATEGORIE',
        `${titre(e)} (${fmtIntervalle(e.debut, e.fin)}) : ${maj(libelleCategorie(categorie))} uniquement entre ${fmtHeureMinutes(d)} et ${fmtHeureMinutes(f)}. Déplace-le dans cette plage.`,
        [e.ev.id]));
    }
    const interdit = e.segments.find((s) => joursInterdits?.includes(s.jourSemaine));
    if (interdit) {
      out.push(probleme(r, 'JOUR_INTERDIT',
        `${titre(e)} tombe un ${interdit.jourSemaine} (${fmtJour(interdit.jour)}) : rien ${complementCategorie(categorie)} le ${interdit.jourSemaine}. Choisis un autre jour.`,
        [e.ev.id]));
    }
  }
  return out;
};

// ------------------------------------------------------------------ duree_bloc
const dureeBloc: V<'duree_bloc'> = (ctx, r) => {
  const { categorie, min, max } = r.params;
  const out: Probleme[] = [];
  for (const e of ctx.evenements) {
    if (e.fixeDeclare || e.ev.category !== categorie) continue;
    if (min !== undefined && e.duree < min) {
      out.push(probleme(r, 'BLOC_TROP_COURT',
        `${titre(e)} dure ${fmtDuree(e.duree)} (${fmtIntervalle(e.debut, e.fin)}) : un bloc ${complementCategorie(categorie)} doit durer au moins ${fmtDuree(min)}.`,
        [e.ev.id]));
    }
    if (max !== undefined && e.duree > max) {
      out.push(probleme(r, 'BLOC_TROP_LONG',
        `${titre(e)} dure ${fmtDuree(e.duree)} (${fmtIntervalle(e.debut, e.fin)}) : un bloc ${complementCategorie(categorie)} ne doit pas dépasser ${fmtDuree(max)}. Coupe-le en deux avec une pause.`,
        [e.ev.id]));
    }
  }
  return out;
};

// ------------------------------------------------------------------ jours_feries
const joursFeries: V<'jours_feries'> = (ctx, r) => {
  if (r.params.travailAutorise) return [];
  const out: Probleme[] = [];
  for (const e of ctx.evenements) {
    if (e.fixeDeclare || !dansCategories(e.ev.category, r.params.categoriesTravail)) continue;
    const s = e.segments.find((seg) => ctx.joursFeries.has(seg.jour));
    if (s) {
      out.push(probleme(r, 'TRAVAIL_JOUR_FERIE',
        `${titre(e)} tombe le ${fmtJourLong(s.jour)}, jour férié (${ctx.joursFeries.get(s.jour)}) : pas de travail ce jour-là. Déplace-le sur un autre jour.`,
        [e.ev.id]));
    }
  }
  return out;
};

// ------------------------------------------------------------------ volume_objectif
const volumeObjectif: V<'volume_objectif'> = (ctx, r) => {
  const { goalId, totalMinutes, occurrences } = r.params;
  const evs = ctx.evenements.filter((e) => e.ev.goalId === goalId);
  const label = ctx.labelObjectif(goalId);
  const out: Probleme[] = [];
  if (totalMinutes !== undefined) {
    const planned = evs.reduce((s, e) => s + e.duree, 0);
    if (planned < totalMinutes) {
      out.push(probleme(r, 'VOLUME_INSUFFISANT',
        `Objectif « ${label} » : ${fmtDuree(planned)} prévues sur ${fmtDuree(totalMinutes)} demandées. Il manque ${fmtDuree(totalMinutes - planned)} (rattache les événements avec goalId « ${goalId} »).`,
        evs.map((e) => e.ev.id)));
    } else if (planned > totalMinutes * 1.25) {
      out.push(probleme(r, 'VOLUME_EXCESSIF',
        `Objectif « ${label} » : ${fmtDuree(planned)} prévues pour ${fmtDuree(totalMinutes)} demandées, c'est beaucoup plus que nécessaire.`,
        evs.map((e) => e.ev.id)));
    }
  }
  if (occurrences !== undefined && evs.length < occurrences) {
    out.push(probleme(r, 'OCCURRENCES_INSUFFISANTES',
      `Objectif « ${label} » : ${evs.length} fois sur ${occurrences} demandées. Ajoute ${occurrences - evs.length} événement(s) avec goalId « ${goalId} ».`,
      evs.map((e) => e.ev.id)));
  }
  return out;
};

// ------------------------------------------------------------------ max_par_jour
const maxParJour: V<'max_par_jour'> = (ctx, r) => {
  const { categories, minutes } = r.params;
  const parJour = new Map<string, { total: number; ids: Set<string> }>();
  for (const e of ctx.evenements) {
    if (!categories.includes(e.ev.category)) continue;
    for (const s of e.segments) {
      const j = parJour.get(s.jour) ?? { total: 0, ids: new Set() };
      j.total += s.duree;
      j.ids.add(e.ev.id);
      parJour.set(s.jour, j);
    }
  }
  const out: Probleme[] = [];
  for (const [jour, { total, ids }] of [...parJour].sort()) {
    if (total > minutes) {
      out.push(probleme(r, 'MAX_JOUR_DEPASSE',
        `Le ${fmtJourLong(jour)}, ${fmtDuree(total)} de ${categories.map(libelleCategorie).join(' + ')} : c'est plus que le maximum de ${fmtDuree(minutes)} par jour. Retire ${fmtDuree(total - minutes)} ou déplace-les sur un jour plus léger.`,
        [...ids]));
    }
  }
  return out;
};

// ------------------------------------------------------------------ echeance
const echeance: V<'echeance'> = (ctx, r) => {
  const { goalId, avant } = r.params;
  const limite = lireInstant(avant);
  const label = ctx.labelObjectif(goalId);
  const evs = ctx.evenements.filter((e) => e.ev.goalId === goalId);
  if (!limite) return [probleme(r, 'PARAMS_INVALIDES', `Échéance illisible pour « ${label} ».`)];
  if (!evs.length) {
    return [probleme(r, 'ECHEANCE_SANS_EVENEMENT',
      `Objectif « ${label} » : aucun événement prévu alors qu'il doit être fait avant le ${fmtJourLong(limite)} à ${fmtHeure(limite)}.`)];
  }
  return evs
    .filter((e) => +e.fin > +limite)
    .map((e) => probleme(r, 'ECHEANCE_DEPASSEE',
      `${titre(e)} (${fmtIntervalle(e.debut, e.fin)}) finit après l'échéance de « ${label} » (le ${fmtJourLong(limite)} à ${fmtHeure(limite)}). Avance-le.`,
      [e.ev.id]));
};

// ------------------------------------------------------------------ evenement_fixe
export function correspondFixe(e: EvenementLu, debut: DateTime, fin: DateTime): boolean {
  return +e.debut === +debut && +e.fin === +fin;
}

function titresProches(a: string, b: string): boolean {
  const x = normaliser(a);
  const y = normaliser(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}

const evenementFixe: V<'evenement_fixe'> = (ctx, r) => {
  const { titre: t, start, end } = r.params;
  const debut = lireInstant(start);
  const fin = lireInstant(end);
  if (!debut || !fin) return [probleme(r, 'PARAMS_INVALIDES', `Horaires illisibles pour l'événement fixe « ${t} ».`)];
  const exact = ctx.evenements.find((e) => correspondFixe(e, debut, fin) && titresProches(e.ev.title, t));
  if (exact) return [];
  const deplace = ctx.evenements.find((e) => titresProches(e.ev.title, t));
  if (deplace) {
    return [probleme(r, 'EVENEMENT_FIXE_MODIFIE',
      `L'événement fixe « ${t} » doit être ${fmtIntervalle(debut, fin)}, mais il est placé ${fmtIntervalle(deplace.debut, deplace.fin)}. Remets-le exactement à son horaire.`,
      [deplace.ev.id])];
  }
  return [probleme(r, 'EVENEMENT_FIXE_MANQUANT',
    `L'événement fixe « ${t} » (${fmtIntervalle(debut, fin)}) est absent du planning. Ajoute-le tel quel, avec "fixed": true.`)];
};

// ------------------------------------------------------------------ indisponibilite
const indisponibilite: V<'indisponibilite'> = (ctx, r) => {
  const debut = lireInstant(r.params.start);
  const fin = lireInstant(r.params.end);
  if (!debut || !fin) return [probleme(r, 'PARAMS_INVALIDES', 'Horaires d\'indisponibilité illisibles.')];
  const motif = r.params.motif ? ` (${r.params.motif})` : '';
  return ctx.evenements
    .filter((e) => !e.fixeDeclare && !r.params.saufCategories?.includes(e.ev.category))
    .filter((e) => +e.debut < +fin && +e.fin > +debut)
    .map((e) => probleme(r, 'PENDANT_INDISPONIBILITE',
      `${titre(e)} (${fmtIntervalle(e.debut, e.fin)}) tombe pendant une indisponibilité${motif} ${fmtIntervalle(debut, fin)}. Place-le en dehors.`,
      [e.ev.id]));
};

// ------------------------------------------------------------------ pause_apres_travail
const finMax = (evs: EvenementLu[]): DateTime => evs.reduce((m, e) => (+e.fin > +m ? e.fin : m), evs[0].fin);

const pauseApresTravail: V<'pause_apres_travail'> = (ctx, r) => {
  const { maxContinuMinutes, pauseMinutes, categories } = r.params;
  const travail = ctx.evenements.filter((e) => !e.fixeDeclare && dansCategories(e.ev.category, categories));
  const out: Probleme[] = [];
  let chaine: EvenementLu[] = [];
  const cloturer = () => {
    if (!chaine.length) return;
    const debut = chaine[0].debut;
    const fin = finMax(chaine);
    const duree = Math.round((+fin - +debut) / 60000);
    if (duree > maxContinuMinutes) {
      out.push(probleme(r, 'PAUSE_MANQUANTE',
        `${fmtDuree(duree)} de travail sans vraie pause ${fmtIntervalle(debut, fin)} (${chaine.map(titre).join(', ')}). Après ${fmtDuree(maxContinuMinutes)}, prévois au moins ${pauseMinutes} min de pause.`,
        chaine.map((e) => e.ev.id)));
    }
    chaine = [];
  };
  for (const e of travail) {
    if (chaine.length) {
      const finChaine = finMax(chaine);
      if ((+e.debut - +finChaine) / 60000 >= pauseMinutes) cloturer();
    }
    chaine.push(e);
  }
  cloturer();
  return out;
};

// ------------------------------------------------------------------ repas_proteges
const REPAS_SAUF_DEFAUT: Categorie[] = ['famille', 'amis', 'repas', 'voyage'];

const repasProteges: V<'repas_proteges'> = (ctx, r) => {
  const { creneaux, saufCategories = REPAS_SAUF_DEFAUT, minutesLibres = 30 } = r.params;
  const concernes = ctx.evenements.filter((e) => !e.fixeDeclare && !saufCategories.includes(e.ev.category));
  const out: Probleme[] = [];
  for (const jour of joursEntre(ctx.contraintes.period.start, ctx.contraintes.period.end)) {
    for (const [cd, cf] of creneaux) {
      const d = minutesDe(cd);
      const f = minutesDe(cf);
      const occupes: { debut: number; fin: number; e: EvenementLu }[] = [];
      for (const e of concernes) {
        for (const s of e.segments) {
          if (s.jour === jour && s.debut < f && s.fin > d) occupes.push({ debut: Math.max(s.debut, d), fin: Math.min(s.fin, f), e });
        }
      }
      if (!occupes.length) continue;
      occupes.sort((a, b) => a.debut - b.debut);
      let curseur = d;
      let plusGrandTrou = 0;
      for (const o of occupes) {
        plusGrandTrou = Math.max(plusGrandTrou, o.debut - curseur);
        curseur = Math.max(curseur, o.fin);
      }
      plusGrandTrou = Math.max(plusGrandTrou, f - curseur);
      const libre = Math.min(minutesLibres, f - d);
      if (plusGrandTrou < libre) {
        const ids = [...new Set(occupes.map((o) => o.e.ev.id))];
        out.push(probleme(r, 'REPAS_NON_PROTEGE',
          `Le ${fmtJourLong(jour)}, pas de vraie pause repas entre ${fmtHeureMinutes(d)} et ${fmtHeureMinutes(f)} (${[...new Set(occupes.map((o) => titre(o.e)))].join(', ')}). Laisse au moins ${libre} min libres d'affilée dans ce créneau.`,
          ids));
      }
    }
  }
  return out;
};

// ------------------------------------------------------------------ jours_off
const joursOff: V<'jours_off'> = (ctx, r) => {
  const { minParSemaine, categoriesTravail } = r.params;
  const joursTravailles = new Set<string>();
  for (const e of ctx.evenements) {
    if (!dansCategories(e.ev.category, categoriesTravail, CATEGORIES_TRAVAIL)) continue;
    for (const s of e.segments) joursTravailles.add(s.jour);
  }
  const semaines = new Map<string, string[]>();
  for (const jour of joursEntre(ctx.contraintes.period.start, ctx.contraintes.period.end)) {
    const d = debutJour(jour);
    const cle = `${d.weekYear}-S${d.weekNumber}`;
    semaines.set(cle, [...(semaines.get(cle) ?? []), jour]);
  }
  const out: Probleme[] = [];
  for (const jours of semaines.values()) {
    // Les semaines de moins de 4 jours dans la période (début ou fin de vacances) ne sont pas comptées.
    if (jours.length < 4) continue;
    const off = jours.filter((j) => !joursTravailles.has(j)).length;
    if (off < minParSemaine) {
      out.push(probleme(r, 'JOURS_OFF_INSUFFISANTS',
        `Semaine du ${fmtJourLong(jours[0])} au ${fmtJourLong(jours[jours.length - 1])} : ${off} journée(s) sans travail, il en faut au moins ${minParSemaine}. Libère complètement un jour (aucun bloc de ${(categoriesTravail?.length ? categoriesTravail : CATEGORIES_TRAVAIL).map(libelleCategorie).join(', ')}).`,
        []));
    }
  }
  return out;
};

// ------------------------------------------------------------------ trajet_entre_lieux
const trajetEntreLieux: V<'trajet_entre_lieux'> = (ctx, r) => {
  const out: Probleme[] = [];
  const avecLieu = ctx.evenements.filter((e) => normaliser(e.ev.location));
  for (let i = 0; i + 1 < avecLieu.length; i++) {
    const a = avecLieu[i];
    const b = avecLieu[i + 1];
    if (normaliser(a.ev.location) === normaliser(b.ev.location)) continue;
    const ecart = (+b.debut - +a.fin) / 60000;
    if (ecart >= 0 && ecart < r.params.minutes) {
      out.push(probleme(r, 'TRAJET_INSUFFISANT',
        `Entre ${titre(a)} (${a.ev.location}) qui finit à ${fmtHeure(a.fin)} et ${titre(b)} (${b.ev.location}) qui commence à ${fmtHeure(b.debut)} le ${fmtJour(b.debut)}, il n'y a que ${Math.round(ecart)} min : prévois au moins ${r.params.minutes} min de trajet.`,
        [a.ev.id, b.ev.id]));
    }
  }
  return out;
};

export const VERIFICATEURS: { [T in TypeRegle]: V<T> } = {
  periode,
  pas_de_chevauchement: pasDeChevauchement,
  fenetre_journaliere: fenetreJournaliere,
  fenetre_categorie: fenetreCategorie,
  duree_bloc: dureeBloc,
  jours_feries: joursFeries,
  volume_objectif: volumeObjectif,
  max_par_jour: maxParJour,
  echeance,
  evenement_fixe: evenementFixe,
  indisponibilite,
  pause_apres_travail: pauseApresTravail,
  repas_proteges: repasProteges,
  jours_off: joursOff,
  trajet_entre_lieux: trajetEntreLieux,
};

