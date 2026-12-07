/**
 * Planificateur glouton utilisé par le faux Codex : il place les activités créneau par créneau
 * et n'accepte un créneau que s'il n'ajoute aucune erreur « locale » au rapport du vrai vérificateur.
 */
import { DateTime } from 'luxon';
import type { Categorie, Contraintes, Evenement, Planning } from '@pv/schemas';
import { verifier } from '@pv/verificateur';

const ZONE = 'Europe/Paris';
// Erreurs « globales » qui disparaissent au fur et à mesure du remplissage : ignorées pendant le placement.
const GLOBALES = new Set(['VOLUME_INSUFFISANT', 'OCCURRENCES_INSUFFISANTES', 'ECHEANCE_SANS_EVENEMENT', 'EVENEMENT_FIXE_MANQUANT']);

const TITRES: Record<Categorie, string[]> = {
  revision: ['Révisions', 'Révisions : fiches', 'Révisions : exercices', 'Révisions : annales'],
  projet: ['Projet', 'Projet : avancer', 'Projet : finitions'],
  stage: ['Candidatures de stage', 'CV et lettres', 'Recherche d\'offres'],
  famille: ['Moment en famille', 'Déjeuner en famille'],
  amis: ['Sortie avec les amis', 'Ciné entre amis', 'Soirée jeux'],
  shopping: ['Achat des cadeaux', 'Shopping en ville'],
  sport: ['Footing', 'Séance de sport', 'Piscine'],
  repos: ['Grasse matinée et balade', 'Après-midi détente'],
  voyage: ['Voyage'],
  administratif: ['Démarches administratives'],
  job: ['Job'],
  loisir: ['Lecture', 'Musique', 'Jeux'],
  repas: ['Repas'],
  autre: ['Activité'],
};

interface Besoin { goalId: string; label: string; categorie: Categorie; minutes?: number; fois?: number; avant?: DateTime }

function iso(d: DateTime): string {
  return d.setZone(ZONE).toISO({ suppressMilliseconds: true })!;
}

export interface ResultatPlanificateur { planning: Planning; manque: { goalId: string; label: string; minutesPlacees: number; minutesVoulues: number }[] }

export function planifier(c: Contraintes, opts: { summary?: string } = {}): ResultatPlanificateur {
  const events: Evenement[] = [];
  let n = 0;
  const id = () => `evt-${String(++n).padStart(3, '0')}`;
  const planning = (): Planning => ({ schemaVersion: 1, timezone: 'Europe/Paris', period: c.period, events: [...events], assumptions: [], summary: '' });
  const erreursLocales = () => new Set(verifier(planning(), c).errors.filter((e) => !GLOBALES.has(e.code)).map((e) => `${e.code}|${e.message}`));

  // 1. Événements fixes, tels quels.
  for (const r of c.regles) {
    if (r.type !== 'evenement_fixe') continue;
    events.push({ id: id(), title: r.params.titre, category: r.params.categorie ?? 'famille', goalId: c.goals.find((g) => g.category === (r.params.categorie ?? 'famille'))?.id ?? null, start: r.params.start, end: r.params.end, location: r.params.lieu ?? null, fixed: true, notes: null });
  }

  // 2. Besoins par objectif.
  const besoins: Besoin[] = c.goals.map((g) => {
    const vol = c.regles.find((r) => r.type === 'volume_objectif' && r.params.goalId === g.id);
    const ech = c.regles.find((r) => r.type === 'echeance' && r.params.goalId === g.id);
    const b: Besoin = { goalId: g.id, label: g.label, categorie: g.category };
    if (vol?.type === 'volume_objectif') {
      b.minutes = vol.params.totalMinutes;
      b.fois = vol.params.occurrences;
    }
    if (ech?.type === 'echeance') b.avant = DateTime.fromISO(ech.params.avant, { setZone: true });
    if (!b.minutes && !b.fois) b.fois = events.some((e) => e.goalId === g.id) ? 0 : 1;
    return b;
  });
  // Les objectifs avec échéance d'abord, puis les volumes.
  besoins.sort((a, b) => Number(!!b.avant) - Number(!!a.avant));

  const jours: DateTime[] = [];
  for (let d = DateTime.fromISO(c.period.start, { zone: ZONE }); d <= DateTime.fromISO(c.period.end, { zone: ZONE }); d = d.plus({ days: 1 })) jours.push(d);
  const travail = ['revision', 'projet', 'stage', 'job', 'administratif'];
  const creneaux = (cat: Categorie) =>
    travail.includes(cat) ? ['09:30', '10:00', '14:00', '14:30', '16:30', '11:00']
    : cat === 'sport' ? ['17:00', '10:30', '16:00', '18:00']
    : cat === 'amis' ? ['15:00', '14:30', '16:00', '20:30']
    : cat === 'shopping' ? ['14:00', '10:30', '15:30']
    : ['15:00', '10:30', '17:00'];
  const dureeBloc = (cat: Categorie, voulu: number) => {
    const r = c.regles.find((x) => x.type === 'duree_bloc' && x.params.categorie === cat);
    let d = voulu;
    if (r?.type === 'duree_bloc') {
      if (r.params.min) d = Math.max(d, r.params.min);
      if (r.params.max) d = Math.min(d, r.params.max);
    }
    return d;
  };

  const manque: ResultatPlanificateur['manque'] = [];
  for (const [ib, b] of besoins.entries()) {
    const titres = TITRES[b.categorie] ?? ['Activité'];
    let restantMin = b.minutes ?? 0;
    let restantFois = b.fois ?? 0;
    const placesJours = new Set<string>();
    // Ordre des jours : on répartit en commençant à un décalage différent pour chaque objectif.
    const ordre = jours.map((_, i) => jours[(i * 3 + 1 + ib) % jours.length]);
    const dejaVus = new Set<string>();
    const ordreUnique = [...ordre, ...jours].filter((d) => (dejaVus.has(d.toISODate()!) ? false : (dejaVus.add(d.toISODate()!), true)));
    for (let passe = 0; passe < 2 && (restantMin > 0 || restantFois > 0); passe++) {
      for (const jour of ordreUnique) {
        if (restantMin <= 0 && restantFois <= 0) break;
        if (passe === 0 && placesJours.has(jour.toISODate()!)) continue;
        const duree = restantMin > 0 ? dureeBloc(b.categorie, Math.min(120, Math.max(restantMin, 60))) : dureeBloc(b.categorie, b.categorie === 'amis' ? 150 : 90);
        for (const h of creneaux(b.categorie)) {
          const [hh, mm] = h.split(':').map(Number);
          const debut = jour.set({ hour: hh, minute: mm });
          const fin = debut.plus({ minutes: duree });
          if (b.avant && fin > b.avant) continue;
          const avant = erreursLocales();
          const ev: Evenement = {
            id: id(), title: titres[events.filter((e) => e.goalId === b.goalId).length % titres.length], category: b.categorie, goalId: b.goalId,
            start: iso(debut), end: iso(fin), location: null, fixed: false, notes: null,
          };
          events.push(ev);
          const apres = erreursLocales();
          if ([...apres].some((e) => !avant.has(e))) {
            events.pop();
            n -= 1;
            continue;
          }
          placesJours.add(jour.toISODate()!);
          restantMin -= duree;
          restantFois -= 1;
          break;
        }
      }
    }
    if (restantMin > 0 && b.minutes) manque.push({ goalId: b.goalId, label: b.label, minutesPlacees: b.minutes - restantMin, minutesVoulues: b.minutes });
    if (restantFois > 0 && b.fois) manque.push({ goalId: b.goalId, label: b.label, minutesPlacees: 0, minutesVoulues: 0 });
  }
  events.sort((a, b) => a.start.localeCompare(b.start));
  events.forEach((e, i) => (e.id = `evt-${String(i + 1).padStart(3, '0')}`));
  return {
    planning: { ...planning(), assumptions: ['(Mode factice) Planning construit automatiquement sans IA.'], summary: opts.summary ?? 'Planning équilibré : le travail le matin, du temps pour toi l\'après-midi.' },
    manque,
  };
}
