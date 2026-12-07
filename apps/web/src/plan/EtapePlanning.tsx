import { useMemo, useState } from 'react';
import { DateTime } from 'luxon';
import { LIMITES } from '@pv/schemas/saisie';
import { messageErreur, post } from '../api.ts';
import { useToast } from '../composants/Toasts.tsx';
import { Alerte, Bouton, Modale } from '../composants/ui.tsx';
import { CATEGORIES, categorie } from '../categories.ts';
import type { DetailPlan, Planning, Rapport } from '../types.ts';
import { Calendrier } from './Calendrier.tsx';

type Action = (url: string, corps?: unknown, succes?: string) => Promise<boolean>;
type Evt = Planning['events'][number];

const duree = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`);
const heure = (iso: string) => DateTime.fromISO(iso, { setZone: true }).setZone('Europe/Paris').toFormat('HH:mm');
const jourLong = (iso: string) => DateTime.fromISO(iso, { setZone: true }).setZone('Europe/Paris').setLocale('fr').toFormat('cccc d LLLL');

function Bilan({ rapport, planning, d }: { rapport: Rapport; planning: Planning; d: DetailPlan }) {
  const nonVerif = d.regles?.contraintes.nonVerifiable ?? [];
  return (
    <aside className="bilan pile" style={{ '--g': '14px' } as React.CSSProperties} aria-label="Bilan du planning">
      <div className="badge-verifie" role="status">
        <span className="gros" aria-hidden>✓</span>
        <div><strong>{rapport.checkedRules} règles vérifiées</strong><div className="tres-petit">par le vérificateur, pas par l'IA</div></div>
      </div>
      {!!rapport.coverage.length && (
        <div className="pile" style={{ '--g': '8px' } as React.CSSProperties}>
          <h3 style={{ margin: 0 }}>Tes objectifs</h3>
          {rapport.coverage.map((c) => {
            const pct = c.target ? Math.min(100, Math.round((c.planned / c.target) * 100)) : 100;
            const valeur = c.unit === 'minutes' ? `${duree(c.planned)}${c.target ? ` / ${duree(c.target)}` : ''}` : `${c.planned}${c.target ? ` / ${c.target}` : ''} fois`;
            return (
              <div key={c.goalId} className="couverture">
                <div className="rangee petit" style={{ '--g': '6px' } as React.CSSProperties}>
                  <span>{c.ok ? '✅' : '⚠️'}</span><strong>{c.label}</strong><span className="espace" /><span className="muet">{valeur}</span>
                </div>
                {c.target !== null && <div className="jauge" aria-hidden><div style={{ width: `${pct}%` }} /></div>}
                {c.echeance && <span className="tres-petit muet">Avant le {jourLong(c.echeance)} à {heure(c.echeance)} {c.ok ? '✓' : ''}</span>}
              </div>
            );
          })}
        </div>
      )}
      {!!rapport.warnings.length && (
        <details className="details">
          <summary>{rapport.warnings.length} remarque{rapport.warnings.length > 1 ? 's' : ''} (non bloquantes)</summary>
          <ul>{rapport.warnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul>
        </details>
      )}
      {!!planning.assumptions.length && (
        <details className="details" open>
          <summary>Ce que l'IA a supposé</summary>
          <ul>{planning.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </details>
      )}
      {!!nonVerif.length && (
        <details className="details">
          <summary>À respecter au mieux (non vérifié)</summary>
          <ul>{nonVerif.map((n, i) => <li key={i}>{n.texte}</li>)}</ul>
        </details>
      )}
      <div className="legende" aria-label="Légende des couleurs">
        {[...new Set(planning.events.map((e) => e.category))].map((c) => (
          <span key={c} className="rangee tres-petit" style={{ '--g': '6px' } as React.CSSProperties}><span className="puce" style={{ background: categorie(c).couleur }} />{CATEGORIES[c].label}</span>
        ))}
        {!!d.plan.joursFeries.length && <span className="rangee tres-petit" style={{ '--g': '6px' } as React.CSSProperties}><span className="puce ferie" />Jour férié</span>}
      </div>
    </aside>
  );
}

function Detail({ e, d, onFermer }: { e: Evt; d: DetailPlan; onFermer: () => void }) {
  const c = categorie(e.category);
  const objectif = d.regles?.contraintes.goals.find((g) => g.id === e.goalId);
  const minutes = Math.round((+new Date(e.end) - +new Date(e.start)) / 60000);
  return (
    <div className="detail-evt carte" style={{ '--c': c.couleur } as React.CSSProperties} role="region" aria-label="Détail de l'activité">
      <div className="rangee">
        <span className="badge sans-point" style={{ background: c.couleur, color: '#fff' }}>{c.emoji} {c.label}</span>
        {e.fixed && <span className="badge sans-point">📌 Fixe</span>}
        <span className="espace" />
        <button type="button" className="btn btn-fantome btn-icone" onClick={onFermer} aria-label="Fermer le détail">✕</button>
      </div>
      <h3 style={{ margin: '10px 0 4px' }}>{e.title}</h3>
      <p className="muet" style={{ margin: 0 }}>{jourLong(e.start)}, {heure(e.start)} – {heure(e.end)} ({duree(minutes)})</p>
      {objectif && <p className="petit" style={{ margin: '8px 0 0' }}>🎯 Objectif : {objectif.label}</p>}
      {e.location && <p className="petit" style={{ margin: '4px 0 0' }}>📍 {e.location}</p>}
      {e.notes && <p className="petit notes">{e.notes}</p>}
    </div>
  );
}

export function EtapePlanning({ d, action, recharger }: { d: DetailPlan; action: Action; recharger: () => Promise<void> }) {
  const toast = useToast();
  const [selection, setSelection] = useState<Evt | null>(null);
  const [refus, setRefus] = useState(false);
  const [texteRefus, setTexteRefus] = useState('');
  const [aide, setAide] = useState(false);
  const [brouillon, setBrouillon] = useState<{ planning: Planning; rapport: Rapport; annuler: () => void } | null>(null);
  const v = d.version;
  const derniereLecon = useMemo(() => [...d.messages].reverse().find((m) => m.type === 'lecon'), [d.messages]);

  if (d.plan.etat === 'impossible' && v?.impossible) {
    return (
      <section className="pile" style={{ '--g': '18px' } as React.CSSProperties}>
        <div className="carte pile impossible">
          <div className="illustration" aria-hidden>🧩</div>
          <h2>Ça ne rentre pas tout à fait…</h2>
          <p>{v.impossible.explication}</p>
          {!!v.impossible.assouplissements.length && (
            <>
              <h3 style={{ margin: '6px 0 0' }}>Je te propose :</h3>
              <div className="pile" style={{ '--g': '10px' } as React.CSSProperties}>
                {v.impossible.assouplissements.map((a, i) => (
                  <button key={i} type="button" className="carte carte-interactive assouplissement" onClick={() => void action('assouplir', { index: i }, 'C\'est reparti avec cette règle assouplie')}>
                    <strong>{a.label}</strong><span className="petit muet">{a.description}</span><span className="fleche" aria-hidden>→</span>
                  </button>
                ))}
              </div>
            </>
          )}
          <p className="petit muet" style={{ margin: 0 }}>Ou ajuste toi-même tes règles en cliquant sur l'étape « Règles » ci-dessus.</p>
        </div>
      </section>
    );
  }

  if (!v?.planning || v.statut !== 'valide' || !v.rapport) {
    return (
      <section className="carte etat-vide">
        <div className="illustration" aria-hidden>📅</div>
        <h2>Pas encore de planning vérifié</h2>
        <p className="muet">Lance la génération depuis tes règles.</p>
        <Bouton variante="primaire" onClick={() => void action('generer')}>Générer mon planning</Bouton>
      </section>
    );
  }

  const planning = brouillon?.planning ?? v.planning;
  const deplacer = async (id: string, start: string, end: string, annuler: () => void) => {
    const nouveau: Planning = { ...planning, events: planning.events.map((e) => (e.id === id ? { ...e, start, end } : e)) };
    try {
      const { rapport } = await post<{ rapport: Rapport }>(`/api/plans/${d.plan.id}/modifier-planning`, { planning: nouveau });
      setBrouillon({ planning: nouveau, rapport, annuler: () => { annuler(); setBrouillon(null); } });
    } catch (e) {
      annuler();
      toast(messageErreur(e), 'erreur');
    }
  };
  const enregistrerBrouillon = async () => {
    if (!brouillon) return;
    try {
      await post(`/api/plans/${d.plan.id}/modifier-planning`, { planning: brouillon.planning, enregistrer: true });
      setBrouillon(null);
      toast('Nouvelle version enregistrée');
      await recharger();
    } catch (e) {
      toast(messageErreur(e), 'erreur');
    }
  };

  const versionsValides = d.versions.filter((x) => x.statut === 'valide');
  const urlIcs = `/api/plans/${d.plan.id}/export.ics?version=${v.numero}`;

  return (
    <section className="pile" style={{ '--g': '16px' } as React.CSSProperties}>
      {d.plan.etat === 'refuse' && derniereLecon && (
        <Alerte type="info" ico="🧠" titre="C'est noté pour la suite">
          <p style={{ margin: '0 0 10px' }}>{String(derniereLecon.contenu.regle)}</p>
          <Bouton variante="primaire" taille="petit" onClick={() => void action('generer')}>Générer une nouvelle version qui en tient compte</Bouton>
        </Alerte>
      )}
      {d.plan.etat === 'accepte' && (
        <Alerte type="succes" titre="Planning validé 🎉">Il ne te reste plus qu'à l'ajouter à ton agenda.</Alerte>
      )}

      <div className="rangee resume-planning">
        <div style={{ flex: 1, minWidth: 240 }}>
          <p className="resume">{v.resume || planning.summary}</p>
          <p className="tres-petit muet" style={{ margin: 0 }}>Version {v.numero}{v.relances ? ` · corrigée ${v.relances} fois par le contrôle final` : ''} · {planning.events.length} activités</p>
        </div>
        {versionsValides.length > 1 && (
          <label className="mini-champ">Version
            <select className="saisie" value={v.numero} onChange={(e) => void action(`versions/${e.target.value}/restaurer`, {}, 'Version restaurée')}>
              {versionsValides.map((x) => <option key={x.numero} value={x.numero}>v{x.numero}{x.decision === 'accepte' ? ' ✓' : x.decision === 'refuse' ? ' ✗' : ''} — {new Date(x.cree_le).toLocaleDateString('fr-FR')}</option>)}
            </select>
          </label>
        )}
      </div>

      {brouillon && (
        <Alerte type={brouillon.rapport.ok ? 'succes' : 'attention'} titre={brouillon.rapport.ok ? 'Modification vérifiée ✓' : `Cette modification enfreint ${brouillon.rapport.errors.length} règle${brouillon.rapport.errors.length > 1 ? 's' : ''}`}>
          {!brouillon.rapport.ok && <ul style={{ margin: '0 0 8px', paddingLeft: 18 }}>{brouillon.rapport.errors.slice(0, 5).map((e, i) => <li key={i}>{e.message}</li>)}</ul>}
          <div className="rangee" style={{ '--g': '8px' } as React.CSSProperties}>
            {brouillon.rapport.ok && <Bouton variante="primaire" taille="petit" onClick={() => void enregistrerBrouillon()}>Enregistrer comme nouvelle version</Bouton>}
            <Bouton taille="petit" onClick={brouillon.annuler}>Annuler</Bouton>
          </div>
        </Alerte>
      )}

      <div className="mise-en-page-planning">
        <div className="pile" style={{ '--g': '12px', minWidth: 0 } as React.CSSProperties}>
          <div className="carte carte-calendrier">
            <Calendrier
              planning={planning}
              contraintes={d.regles?.contraintes ?? null}
              joursFeries={d.plan.joursFeries}
              editable={!d.plan.tache}
              selection={selection?.id ?? null}
              surSelection={setSelection}
              surDeplacement={(id, s, e, annuler) => void deplacer(id, s, e, annuler)}
            />
          </div>
          <p className="tres-petit muet" style={{ margin: 0 }}>Astuce : déplace ou étire une activité à la souris, je revérifie toutes les règles aussitôt.</p>
        </div>
        <div className="pile colonne-bilan" style={{ '--g': '14px' } as React.CSSProperties}>
          {selection && <Detail e={selection} d={d} onFermer={() => setSelection(null)} />}
          {d.plan.etat !== 'accepte' && (
            <div className="decision carte pile" style={{ '--g': '10px' } as React.CSSProperties}>
              <h3 style={{ margin: 0 }}>Alors, ce planning ?</h3>
              <Bouton variante="succes" taille="grand" onClick={() => void action('accepter', {}, 'Super, planning validé !')}>👍 Ça me va</Bouton>
              <Bouton taille="grand" onClick={() => setRefus(true)}>🤔 Pas convaincu</Bouton>
            </div>
          )}
          <div className="carte pile export" style={{ '--g': '8px' } as React.CSSProperties}>
            <a className="btn btn-primaire" href={urlIcs} download>📥 Ajouter à mon agenda (.ics)</a>
            <button type="button" className="btn btn-fantome btn-petit" aria-expanded={aide} onClick={() => setAide(!aide)}>Comment l'importer ?</button>
            {aide && (
              <div className="petit aide-import">
                <p><strong>Google Agenda</strong> : sur ordinateur, ⚙️ Paramètres → Importer et exporter → Importer, choisis le fichier.</p>
                <p><strong>Apple Calendrier</strong> : ouvre le fichier (double-clic sur Mac, ou depuis Fichiers sur iPhone) puis choisis le calendrier.</p>
                <p><strong>Outlook</strong> : Calendrier → Ajouter un calendrier → Charger à partir d'un fichier.</p>
                <p className="muet">Réimporter une nouvelle version met à jour les activités au lieu de les dupliquer.</p>
              </div>
            )}
          </div>
          <Bilan rapport={v.rapport} planning={planning} d={d} />
          <div className="rangee" style={{ '--g': '6px' } as React.CSSProperties}>
            <Bouton variante="fantome" taille="petit" onClick={() => void action('generer')}>↻ Régénérer</Bouton>
          </div>
        </div>
      </div>

      {refus && (
        <Modale titre="Qu'est-ce qui ne va pas ?" onFermer={() => setRefus(false)}>
          <p className="muet petit">Dis-le avec tes mots. J'en tire une leçon que je relirai à chaque prochain planning.</p>
          <form className="pile" onSubmit={async (e) => { e.preventDefault(); if (await action('refuser', { texte: texteRefus })) { setRefus(false); setTexteRefus(''); } }}>
            <label htmlFor="texte-refus" className="sr-only">Ton retour</label>
            <textarea id="texte-refus" className="zone-texte" rows={5} maxLength={LIMITES.retour} value={texteRefus} onChange={(e) => setTexteRefus(e.target.value)} placeholder="Ex. : trop de révisions le soir, je suis cuit après 18h. Et je préfère faire du sport le matin." />
            <div className="rangee" style={{ justifyContent: 'flex-end' }}>
              <Bouton onClick={() => setRefus(false)}>Annuler</Bouton>
              <Bouton type="submit" variante="primaire" disabled={texteRefus.trim().length < 3}>Envoyer mon retour</Bouton>
            </div>
          </form>
        </Modale>
      )}
    </section>
  );
}
