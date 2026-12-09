import { useEffect, useMemo, useRef, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import dayGridPlugin from '@fullcalendar/daygrid';
import listPlugin from '@fullcalendar/list';
import interactionPlugin from '@fullcalendar/interaction';
import frLocale from '@fullcalendar/core/locales/fr';
import luxonPlugin from '@fullcalendar/luxon3';
import type { EventClickArg, EventDropArg, EventInput } from '@fullcalendar/core';
import type { EventResizeDoneArg } from '@fullcalendar/interaction';
import { DateTime } from 'luxon';
import { categorie } from '../categories.ts';
import type { Contraintes, JourFerie, Planning } from '../types.ts';

type Evt = Planning['events'][number];

export function Calendrier({ planning, contraintes, joursFeries, editable, surSelection, surDeplacement, selection }: {
  planning: Planning;
  contraintes: Contraintes | null;
  joursFeries: JourFerie[];
  editable: boolean;
  selection: string | null;
  surSelection: (e: Evt | null) => void;
  surDeplacement: (id: string, start: string, end: string, annuler: () => void) => void;
}) {
  const ref = useRef<FullCalendar>(null);
  const etroit = typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches;
  const [vue, setVue] = useState(etroit ? 'listePeriode' : 'timeGridWeek');

  const fin = DateTime.fromISO(planning.period.end).plus({ days: 1 }).toISODate()!;
  // Semaines des vacances (tranches de 7 jours depuis le premier jour), pour sauter directement de l'une à l'autre.
  const semaines = useMemo(() => {
    const out: { debut: string; libelle: string; detail: string }[] = [];
    const d0 = DateTime.fromISO(planning.period.start);
    const dFin = DateTime.fromISO(planning.period.end);
    for (let d = d0, i = 1; d <= dFin; d = d.plus({ days: 7 }), i++) {
      const f = DateTime.min(d.plus({ days: 6 }), dFin);
      out.push({ debut: d.toISODate()!, libelle: `Semaine ${i}`, detail: `${d.toFormat('dd/MM')} → ${f.toFormat('dd/MM')}` });
    }
    return out;
  }, [planning.period.start, planning.period.end]);
  const [dateVue, setDateVue] = useState(planning.period.start);
  const semaineCourante = semaines.reduce((acc, s, i) => (s.debut <= dateVue ? i : acc), 0);
  const allerSemaine = (i: number) => {
    const s = semaines[Math.max(0, Math.min(semaines.length - 1, i))];
    const api = ref.current?.getApi();
    if (!api || !s) return;
    // La liste et le mois montrent déjà toute la période : on passe en vue semaine.
    if (vue === 'listePeriode' || vue === 'dayGridMonth') setVue('timeGridWeek');
    api.gotoDate(s.debut);
  };
  /** ±7 jours dans n'importe quelle vue (en vue jour : le même jour de la semaine d'après). */
  const sauter = (jours: number) => {
    const cible = DateTime.fromISO(dateVue).plus({ days: jours });
    const borne = jours < 0 ? DateTime.max(cible, DateTime.fromISO(planning.period.start)) : DateTime.min(cible, DateTime.fromISO(planning.period.end));
    ref.current?.getApi().gotoDate(borne.toISODate()!);
  };
  const evenements = useMemo<EventInput[]>(() => {
    const out: EventInput[] = planning.events.map((e) => {
      const c = categorie(e.category);
      return {
        id: e.id, title: e.title, start: e.start, end: e.end, backgroundColor: c.couleur, borderColor: c.couleur, textColor: '#ffffff',
        classNames: [`cat-${e.category}`, e.id === selection ? 'selectionne' : '', e.fixed ? 'fixe' : ''],
        editable: editable && !e.fixed,
        extendedProps: { emoji: c.emoji, lieu: e.location },
      };
    });
    for (const j of joursFeries) out.push({ start: j.date, allDay: true, display: 'background', classNames: ['fond-ferie'], title: `🎌 ${j.nom}` });
    for (const j of joursFeries) out.push({ start: j.date, allDay: true, title: `🎌 ${j.nom}`, classNames: ['etiquette-ferie'], editable: false, display: 'block', backgroundColor: 'transparent', borderColor: 'transparent', textColor: 'inherit', extendedProps: { ferie: true } });
    for (const r of contraintes?.regles ?? []) {
      if (r.type === 'indisponibilite') out.push({ start: r.params.start, end: r.params.end, display: 'background', classNames: ['fond-absence'], title: r.params.motif ?? 'Indisponible' });
    }
    return out;
  }, [planning, contraintes, joursFeries, selection, editable]);

  useEffect(() => {
    ref.current?.getApi().changeView(vue);
  }, [vue]);

  const deplacer = (a: EventDropArg | EventResizeDoneArg) => {
    const iso = (d: Date | null) => DateTime.fromJSDate(d!).setZone('Europe/Paris').toISO({ suppressMilliseconds: true })!;
    surDeplacement(a.event.id, iso(a.event.start), iso(a.event.end), a.revert);
  };

  const vues = [
    ['timeGridWeek', 'Semaine'], ['timeGridDay', 'Jour'], ['dayGridMonth', 'Mois'], ['listePeriode', 'Liste'],
  ] as const;

  return (
    <div className="calendrier">
      <div className="rangee barre-calendrier" style={{ '--g': '8px' } as React.CSSProperties}>
        <div className="rangee" style={{ '--g': '4px' } as React.CSSProperties}>
          {semaines.length > 1 && (
            <button type="button" className="btn btn-petit" onClick={() => sauter(-7)} disabled={dateVue <= planning.period.start} aria-label="Une semaine en arrière" title="Une semaine en arrière">«</button>
          )}
          <button type="button" className="btn btn-petit" onClick={() => ref.current?.getApi().prev()} aria-label={vue === 'timeGridDay' ? 'Jour précédent' : 'Période précédente'} title={vue === 'timeGridDay' ? 'Jour précédent' : 'Période précédente'}>‹</button>
          <button type="button" className="btn btn-petit" onClick={() => ref.current?.getApi().gotoDate(planning.period.start)}>Début</button>
          <button type="button" className="btn btn-petit" onClick={() => ref.current?.getApi().next()} aria-label={vue === 'timeGridDay' ? 'Jour suivant' : 'Période suivante'} title={vue === 'timeGridDay' ? 'Jour suivant' : 'Période suivante'}>›</button>
          {semaines.length > 1 && (
            <button type="button" className="btn btn-petit" onClick={() => sauter(7)} disabled={DateTime.fromISO(dateVue).plus({ days: 7 }).toISODate()! > planning.period.end} aria-label="Une semaine en avant" title="Une semaine en avant">»</button>
          )}
        </div>
        <span className="espace" />
        <div className="segmente" role="group" aria-label="Vue du calendrier">
          {vues.map(([v, l]) => <button key={v} type="button" aria-pressed={vue === v} onClick={() => setVue(v)}>{l}</button>)}
        </div>
      </div>
      {semaines.length > 1 && (
        <div className="semaines" role="group" aria-label="Aller à une semaine">
          {semaines.map((s, i) => (
            <button key={s.debut} type="button" className="puce-semaine" aria-pressed={vue !== 'listePeriode' && vue !== 'dayGridMonth' && i === semaineCourante} onClick={() => allerSemaine(i)}>
              <strong>{s.libelle}</strong> <span>{s.detail}</span>
            </button>
          ))}
        </div>
      )}
      <FullCalendar
        ref={ref}
        datesSet={(a) => setDateVue(DateTime.fromJSDate(a.start).setZone('Europe/Paris').toISODate()!)}
        plugins={[luxonPlugin, timeGridPlugin, dayGridPlugin, listPlugin, interactionPlugin]}
        locale={frLocale}
        timeZone="Europe/Paris"
        initialView={vue}
        initialDate={planning.period.start}
        validRange={{ start: planning.period.start, end: fin }}
        views={{
          // Semaine glissante qui commence au premier jour des vacances (pas de jours grisés avant).
          timeGridWeek: { type: 'timeGrid', duration: { days: 7 }, dateAlignment: 'day' },
          listePeriode: { type: 'list', visibleRange: { start: planning.period.start, end: fin } },
        }}
        headerToolbar={{ left: '', center: 'title', right: '' }}
        height="auto"
        slotMinTime="08:00:00"
        slotMaxTime="24:00:00"
        scrollTime="08:30:00"
        allDaySlot
        allDayText="Jour"
        nowIndicator
        expandRows
        dayMaxEvents={4}
        firstDay={1}
        slotLabelFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
        eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
        events={evenements}
        editable={editable}
        eventDurationEditable={editable}
        snapDuration="00:15:00"
        eventDrop={deplacer}
        eventResize={deplacer}
        eventClick={(a: EventClickArg) => {
          if (a.event.extendedProps.ferie) return;
          surSelection(planning.events.find((e) => e.id === a.event.id) ?? null);
        }}
        eventContent={(a) => {
          if (a.event.display === 'background' || a.event.extendedProps.ferie) return <span className="txt-ferie">{a.event.title}</span>;
          return (
            <div className="contenu-evt">
              <span className="titre-evt"><span aria-hidden>{a.event.extendedProps.emoji} </span>{a.event.title}</span>
              {a.timeText && <span className="heure-evt">{a.timeText}</span>}
              {a.event.extendedProps.lieu && <span className="lieu-evt">📍 {a.event.extendedProps.lieu}</span>}
            </div>
          );
        }}
        eventDidMount={(a) => {
          if (a.event.display !== 'background' && !a.event.extendedProps.ferie) {
            a.el.setAttribute('aria-label', `${a.event.title}, ${a.timeText}`);
            a.el.setAttribute('tabindex', '0');
            a.el.addEventListener('keydown', (k) => {
              if (k.key === 'Enter' || k.key === ' ') {
                k.preventDefault();
                surSelection(planning.events.find((e) => e.id === a.event.id) ?? null);
              }
            });
          }
        }}
      />
    </div>
  );
}
