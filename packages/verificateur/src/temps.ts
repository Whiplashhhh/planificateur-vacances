import { DateTime } from 'luxon';
import type { Jour } from '@pv/schemas/types';

export const ZONE = 'Europe/Paris';

/** Lit un horaire ISO 8601 avec décalage ; renvoie null s'il est illisible. */
export function lireInstant(iso: string): DateTime | null {
  const dt = DateTime.fromISO(iso, { setZone: true });
  return dt.isValid ? dt : null;
}

/** Vrai si le décalage écrit (+01:00 / +02:00) est bien celui de Paris à cet instant. */
export function decalageCorrect(iso: string): boolean {
  const dt = lireInstant(iso);
  if (!dt) return false;
  return dt.offset === dt.setZone(ZONE).offset;
}

export function enParis(dt: DateTime): DateTime {
  return dt.setZone(ZONE);
}

/** Minuit (heure de Paris) du jour donné (AAAA-MM-JJ). */
export function debutJour(date: string): DateTime {
  return DateTime.fromISO(date, { zone: ZONE }).startOf('day');
}

/** "09:30" -> 570 ; "24:00" -> 1440. */
export function minutesDe(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesDuJour(dt: DateTime): number {
  return dt.hour * 60 + dt.minute;
}

export interface Segment {
  /** Jour (heure de Paris), AAAA-MM-JJ. */
  jour: string;
  /** Minutes « horloge » depuis minuit au début du segment (0..1439). */
  debut: number;
  /** Minutes « horloge » depuis minuit à la fin du segment (1..1440). */
  fin: number;
  /** Durée réelle en minutes (tient compte du changement d'heure). */
  duree: number;
  /** Jour de la semaine en français. */
  jourSemaine: Jour;
}

const NOMS_JOURS: Jour[] = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

export function jourSemaine(dt: DateTime): Jour {
  return NOMS_JOURS[dt.weekday - 1];
}

/** Découpe un intervalle [debut, fin[ en morceaux par jour (heure de Paris). */
export function segmenter(debut: DateTime, fin: DateTime): Segment[] {
  const out: Segment[] = [];
  let cur = enParis(debut);
  const end = enParis(fin);
  let garde = 0;
  while (cur < end && garde++ < 400) {
    const finJour = cur.startOf('day').plus({ days: 1 });
    const segFin = end < finJour ? end : finJour;
    out.push({
      jour: cur.toISODate()!,
      debut: minutesDuJour(cur),
      fin: +segFin === +finJour ? 1440 : minutesDuJour(segFin),
      duree: Math.round((+segFin - +cur) / 60000),
      jourSemaine: jourSemaine(cur),
    });
    cur = segFin;
  }
  return out;
}

/** Liste des jours AAAA-MM-JJ entre deux dates incluses. */
export function joursEntre(debut: string, fin: string): string[] {
  const out: string[] = [];
  let d = debutJour(debut);
  const f = debutJour(fin);
  let garde = 0;
  while (d <= f && garde++ < 400) {
    out.push(d.toISODate()!);
    d = d.plus({ days: 1 });
  }
  return out;
}

// ---------------------------------------------------------------- Formatage français

export function fmtHeure(dt: DateTime): string {
  const p = enParis(dt);
  return `${String(p.hour).padStart(2, '0')}h${String(p.minute).padStart(2, '0')}`;
}

export function fmtHeureMinutes(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}h${String(min % 60).padStart(2, '0')}`;
}

/** "22/12" */
export function fmtJour(dt: DateTime | string): string {
  const p = typeof dt === 'string' ? debutJour(dt) : enParis(dt);
  return p.toFormat('dd/MM');
}

/** "mardi 22/12" */
export function fmtJourLong(dt: DateTime | string): string {
  const p = typeof dt === 'string' ? debutJour(dt) : enParis(dt);
  return `${jourSemaine(p)} ${p.toFormat('dd/MM')}`;
}

/** "le 22/12 de 14h00 à 14h30" ou "du 22/12 23h00 au 23/12 01h00" */
export function fmtIntervalle(debut: DateTime, fin: DateTime): string {
  const a = enParis(debut);
  const b = enParis(fin);
  const memeJour = a.toISODate() === b.toISODate() || (+b === +a.startOf('day').plus({ days: 1 }) && b.hour === 0);
  if (memeJour) return `le ${fmtJour(a)} de ${fmtHeure(a)} à ${b.hour === 0 && b.minute === 0 && +b !== +a ? '24h00' : fmtHeure(b)}`;
  return `du ${fmtJour(a)} ${fmtHeure(a)} au ${fmtJour(b)} ${fmtHeure(b)}`;
}

/** 90 -> "1 h 30", 240 -> "4 h", 45 -> "45 min" */
export function fmtDuree(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}
