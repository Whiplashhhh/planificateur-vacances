import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { get, messageErreur, post } from '../api.ts';
import { useToast } from '../composants/Toasts.tsx';
import { Bouton, Squelette } from '../composants/ui.tsx';
import { SAISONS } from '../categories.ts';
import type { Periode } from '../types.ts';

interface Reponse { annees: string[]; annee: string; zone: string; periodes: Periode[] }
const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

export function NouveauPlan() {
  const toast = useToast();
  const nav = useNavigate();
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [annee, setAnnee] = useState<string | null>(null);
  const [zone, setZone] = useState('B');
  const [cree, setCree] = useState<string | null>(null);
  const [perso, setPerso] = useState(false);
  const [dates, setDates] = useState({ debut: '', fin: '', titre: '' });

  useEffect(() => {
    setDonnees(null);
    get<Reponse>(`/api/calendrier?zone=${zone}${annee ? `&annee=${annee}` : ''}`)
      .then((d) => {
        setDonnees(d);
        if (!annee) setAnnee(d.annee);
      })
      .catch((e) => toast(messageErreur(e), 'erreur'));
  }, [annee, zone]); // eslint-disable-line react-hooks/exhaustive-deps

  const creer = async (corps: object, cle: string) => {
    setCree(cle);
    try {
      const { id } = await post<{ id: string }>('/api/plans', corps);
      nav(`/plans/${id}`);
    } catch (e) {
      toast(messageErreur(e), 'erreur');
      setCree(null);
    }
  };

  return (
    <div className="conteneur page">
      <p className="muet" style={{ margin: 0 }}>Étape 1 sur 5</p>
      <h1>Quelles vacances veux-tu planifier ?</h1>
      <p className="muet">Les dates viennent du calendrier scolaire officiel, jours fériés compris.</p>

      <div className="rangee" style={{ margin: '18px 0 22px', '--g': '18px' } as React.CSSProperties}>
        <div className="pile" style={{ '--g': '6px' } as React.CSSProperties}>
          <span className="etiquette" id="lab-annee">Année scolaire</span>
          <div className="segmente" role="group" aria-labelledby="lab-annee">
            {(donnees?.annees ?? [annee ?? '…']).map((a) => (
              <button key={a} type="button" aria-pressed={a === annee} onClick={() => setAnnee(a)}>{a.replace('-', '–')}</button>
            ))}
          </div>
        </div>
        <div className="pile" style={{ '--g': '6px' } as React.CSSProperties}>
          <span className="etiquette" id="lab-zone">Zone</span>
          <div className="segmente" role="group" aria-labelledby="lab-zone">
            {['A', 'B', 'C'].map((z) => (
              <button key={z} type="button" aria-pressed={z === zone} onClick={() => setZone(z)}>Zone {z}</button>
            ))}
          </div>
        </div>
        <p className="petit muet" style={{ alignSelf: 'flex-end', margin: 0 }}>Lille, Amiens, Rennes… sont en zone B.</p>
      </div>

      <div className="grille-periodes">
        {!donnees && [0, 1, 2, 3, 4].map((i) => <Squelette key={i} h={190} style={{ borderRadius: 18 }} />)}
        {donnees?.periodes.map((p) => {
          const s = SAISONS[p.code];
          return (
            <button
              key={p.code}
              type="button"
              className={`carte-periode ${p.passee ? 'passee' : ''}`}
              disabled={p.passee || !!cree}
              onClick={() => void creer({ mode: 'officiel', anneeScolaire: p.anneeScolaire, zone, code: p.code }, p.code)}
              aria-label={`${p.libelle} : ${p.texte}, ${p.nbJours} jours${p.passee ? ' (passées)' : ''}`}
            >
              <div className="fond-saison" style={{ background: s.degrade }} aria-hidden>
                <span className="emoji">{s.emoji}</span>
              </div>
              <div className="contenu">
                <div className="rangee" style={{ '--g': '8px' } as React.CSSProperties}>
                  <strong className="nom">{p.libelle}</strong>
                  {p.enCours && <span className="badge badge-accepte">En cours</span>}
                  {p.passee && <span className="badge sans-point">Passées</span>}
                </div>
                <span className="dates">{fmt(p.debut)} → {fmt(p.fin)}</span>
                <span className="petit muet">{p.texte}</span>
                <div className="rangee tres-petit" style={{ '--g': '6px', marginTop: 4 } as React.CSSProperties}>
                  <span className="badge sans-point">{p.nbJours} jours</span>
                  {p.joursFeries.map((j) => <span key={j.date} className="badge sans-point" title={j.nom}>🎌 {fmt(j.date)}</span>)}
                </div>
              </div>
              {cree === p.code && <span className="rond-charge grand" aria-label="Création…" />}
            </button>
          );
        })}
        <div className={`carte-periode perso ${perso ? 'ouverte' : ''}`}>
          <div className="fond-saison" style={{ background: SAISONS.perso.degrade }} aria-hidden><span className="emoji">🗓️</span></div>
          <div className="contenu">
            <strong className="nom">Dates personnalisées</strong>
            <span className="petit muet">Pour la fac, un stage, ou des vacances à toi.</span>
            {!perso ? (
              <Bouton taille="petit" onClick={() => setPerso(true)} style={{ alignSelf: 'flex-start', marginTop: 8 }}>Choisir mes dates</Bouton>
            ) : (
              <form className="pile" style={{ '--g': '8px', marginTop: 8 } as React.CSSProperties} onSubmit={(e) => { e.preventDefault(); void creer({ mode: 'perso', ...dates, titre: dates.titre || undefined }, 'perso'); }}>
                <div className="rangee" style={{ '--g': '8px' } as React.CSSProperties}>
                  <label className="champ" style={{ flex: 1 }}><span className="tres-petit">Du</span><input type="date" className="saisie" required value={dates.debut} onChange={(e) => setDates({ ...dates, debut: e.target.value })} /></label>
                  <label className="champ" style={{ flex: 1 }}><span className="tres-petit">Au (inclus)</span><input type="date" className="saisie" required min={dates.debut} value={dates.fin} onChange={(e) => setDates({ ...dates, fin: e.target.value })} /></label>
                </div>
                <input className="saisie" placeholder="Nom (facultatif) : Vacances de la fac" maxLength={80} value={dates.titre} onChange={(e) => setDates({ ...dates, titre: e.target.value })} aria-label="Nom du planning" />
                <Bouton type="submit" variante="primaire" taille="petit" charge={cree === 'perso'}>Continuer</Bouton>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
