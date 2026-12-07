/**
 * Traduit une règle typée en phrase lisible. C'est CE texte qui est affiché à l'utilisateur
 * (et pas un texte rédigé par l'IA) : ce qui est affiché est exactement ce qui est vérifié.
 */
import type { Categorie, Contraintes, Regle } from '@pv/schemas/types';
import { CATEGORIES_TRAVAIL } from '@pv/schemas/types';
import { complementCategorie, libelleCategorie } from './regles.ts';
import { fmtDuree, fmtHeure, fmtHeureMinutes, fmtIntervalle, fmtJour, fmtJourLong, lireInstant, minutesDe } from './temps.ts';

const h = (hhmm: string) => fmtHeureMinutes(minutesDe(hhmm)).replace(/h00$/, 'h').replace(/^0(?=\d)/, '');

function liste(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`;
}

const cats = (c: Categorie[] | undefined, defaut = CATEGORIES_TRAVAIL) => liste((c?.length ? c : defaut).map(libelleCategorie));

function maj(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function decrireRegle(regle: Regle, contraintes?: Pick<Contraintes, 'goals' | 'joursFeries' | 'period'>): string {
  const objectif = (id: string) => contraintes?.goals.find((g) => g.id === id)?.label ?? id;
  switch (regle.type) {
    case 'periode':
      return contraintes
        ? `Tout se passe entre le ${fmtJourLong(contraintes.period.start)} et le ${fmtJourLong(contraintes.period.end)}`
        : 'Tout se passe pendant les vacances';
    case 'pas_de_chevauchement':
      return 'Jamais deux activités en même temps';
    case 'fenetre_journaliere': {
      const p = regle.params;
      const sujet = p.categories?.length ? maj(cats(p.categories)) : 'Rien';
      const sauf = p.saufCategories?.length ? ` (sauf ${cats(p.saufCategories)})` : '';
      if (p.categories?.length) return `${sujet} uniquement entre ${h(p.debut)} et ${h(p.fin)}${sauf}`;
      if (p.debut === '00:00') return `Rien après ${h(p.fin)}${sauf}`;
      if (p.fin === '24:00') return `Rien avant ${h(p.debut)}${sauf}`;
      return `Rien avant ${h(p.debut)} ni après ${h(p.fin)}${sauf}`;
    }
    case 'fenetre_categorie': {
      const p = regle.params;
      const jours = p.joursInterdits?.length ? `, jamais le ${liste(p.joursInterdits)}` : '';
      return `${maj(libelleCategorie(p.categorie))} entre ${h(p.debut)} et ${h(p.fin)}${jours}`;
    }
    case 'duree_bloc': {
      const p = regle.params;
      const c = complementCategorie(p.categorie);
      if (p.min !== undefined && p.max !== undefined) return `Chaque bloc ${c} dure entre ${fmtDuree(p.min)} et ${fmtDuree(p.max)}`;
      if (p.min !== undefined) return `Chaque bloc ${c} dure au moins ${fmtDuree(p.min)}`;
      return `Chaque bloc ${c} dure au plus ${fmtDuree(p.max!)}`;
    }
    case 'jours_feries': {
      const jours = contraintes?.joursFeries.length ? ` (${contraintes.joursFeries.map((j) => fmtJour(j.date)).join(', ')})` : '';
      return regle.params.travailAutorise
        ? `Travail autorisé les jours fériés${jours}`
        : `Pas de ${cats(regle.params.categoriesTravail)} les jours fériés${jours}`;
    }
    case 'volume_objectif': {
      const p = regle.params;
      if (p.totalMinutes !== undefined) return `${objectif(p.goalId)} : ${fmtDuree(p.totalMinutes)} au total`;
      return `${objectif(p.goalId)} : ${p.occurrences} fois`;
    }
    case 'max_par_jour':
      return `Au plus ${fmtDuree(regle.params.minutes)} par jour de ${cats(regle.params.categories)}`;
    case 'echeance': {
      const d = lireInstant(regle.params.avant);
      return d ? `${objectif(regle.params.goalId)} : terminé avant le ${fmtJourLong(d)} à ${fmtHeure(d)}` : `${objectif(regle.params.goalId)} : avec échéance`;
    }
    case 'evenement_fixe': {
      const a = lireInstant(regle.params.start);
      const b = lireInstant(regle.params.end);
      return a && b ? `« ${regle.params.titre} » ${fmtIntervalle(a, b)} (fixe)` : `« ${regle.params.titre} » (fixe)`;
    }
    case 'indisponibilite': {
      const a = lireInstant(regle.params.start);
      const b = lireInstant(regle.params.end);
      const motif = regle.params.motif ? ` (${regle.params.motif})` : '';
      return a && b ? `Indisponible ${fmtIntervalle(a, b)}${motif}` : `Indisponible${motif}`;
    }
    case 'pause_apres_travail':
      return `Pause d'au moins ${regle.params.pauseMinutes} min après ${fmtDuree(regle.params.maxContinuMinutes)} de travail d'affilée`;
    case 'repas_proteges':
      return `Repas protégés : ${liste(regle.params.creneaux.map(([a, b]) => `${h(a)}–${h(b)}`))}`;
    case 'jours_off':
      return regle.params.minParSemaine === 1
        ? 'Au moins une journée sans travail par semaine'
        : `Au moins ${regle.params.minParSemaine} journées sans travail par semaine`;
    case 'trajet_entre_lieux':
      return `${regle.params.minutes} min de trajet entre deux lieux différents`;
  }
}
