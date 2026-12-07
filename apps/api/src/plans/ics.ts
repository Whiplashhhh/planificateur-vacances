/**
 * Export iCalendar (RFC 5545) : UID stable par événement, DTSTAMP, TZID=Europe/Paris avec VTIMEZONE
 * (passage à l'heure d'été géré par le calendrier du client), SUMMARY, DESCRIPTION, CATEGORIES.
 */
import { ICalCalendar, ICalCalendarMethod } from 'ical-generator';
import { tzlib_get_ical_block } from 'timezones-ical-library';
import { DateTime } from 'luxon';
import type { Planning } from '@pv/schemas';
import { libelleCategorie } from '@pv/verificateur';

const ZONE = 'Europe/Paris';

export function genererIcs(opts: {
  planId: string;
  titre: string;
  version: number;
  planning: Planning;
  objectifs: Map<string, string>;
  domaine: string;
  dtstamp?: Date;
}): string {
  const cal = new ICalCalendar({
    name: opts.titre,
    prodId: { company: 'Planificateur de vacances', product: 'planificateur-vacances', language: 'FR' },
    method: ICalCalendarMethod.PUBLISH,
    timezone: { name: ZONE, generator: (tz: string) => tzlib_get_ical_block(tz)[0] },
  });
  const stamp = opts.dtstamp ?? new Date();
  for (const ev of opts.planning.events) {
    const lignes = [
      ev.notes?.trim(),
      ev.goalId && opts.objectifs.get(ev.goalId) ? `Objectif : ${opts.objectifs.get(ev.goalId)}` : null,
      'Planifié avec le Planificateur de vacances.',
    ].filter(Boolean);
    cal.createEvent({
      // UID stable : même planning + même id d'événement → un réimport met à jour au lieu de dupliquer.
      id: `${opts.planId}-${ev.id}@${opts.domaine}`,
      sequence: opts.version,
      stamp,
      start: DateTime.fromISO(ev.start, { setZone: true }).setZone(ZONE),
      end: DateTime.fromISO(ev.end, { setZone: true }).setZone(ZONE),
      timezone: ZONE,
      summary: ev.title,
      description: lignes.join('\n'),
      location: ev.location ?? undefined,
      categories: [{ name: majuscule(libelleCategorie(ev.category)) }],
    });
  }
  // RFC 5545 : DTSTAMP est toujours en UTC (suffixe Z), même quand le calendrier a un fuseau.
  const utc = DateTime.fromJSDate(stamp).toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'");
  return cal.toString().replace(/^DTSTAMP:.*$/gm, `DTSTAMP:${utc}`);
}

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function nomFichierIcs(titre: string): string {
  const base = titre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  return `${base || 'planning'}.ics`;
}
