import { useEffect, useRef, useState } from 'react';
import { CONTRAINTES_PREDEFINIES, LIMITES, OBJECTIFS_PREDEFINIS, type ObjectifSaisi, type Saisie } from '@pv/schemas/saisie';
import { messageErreur, patch } from '../api.ts';
import { useToast } from '../composants/Toasts.tsx';
import { Bouton, Modale } from '../composants/ui.tsx';
import { categorie } from '../categories.ts';
import type { DetailPlan } from '../types.ts';

type Action = (url: string, corps?: unknown, succes?: string) => Promise<boolean>;

const idObjectif = (type: string, existants: ObjectifSaisi[]) => {
  let base = `goal-${type}`;
  let n = 2;
  while (existants.some((o) => o.id === base)) base = `goal-${type}-${n++}`;
  return base;
};

export function EtapeEnvies({ d, action, recharger }: { d: DetailPlan; action: Action; recharger: () => Promise<void> }) {
  const toast = useToast();
  const modifiable = d.plan.etat === 'brouillon';
  const [s, setS] = useState<Saisie>(d.saisie);
  const [statut, setStatut] = useState<'' | 'enregistrement' | 'enregistre'>('');
  const [confirmer, setConfirmer] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const premier = useRef(true);
  const derniereCarte = useRef<HTMLInputElement>(null);

  // Sauvegarde automatique du brouillon (800 ms après la dernière frappe).
  useEffect(() => {
    if (premier.current || !modifiable) {
      premier.current = false;
      return;
    }
    setStatut('enregistrement');
    const t = setTimeout(async () => {
      try {
        await patch(`/api/plans/${d.plan.id}`, { saisie: s });
        setStatut('enregistre');
      } catch (e) {
        setStatut('');
        toast(messageErreur(e), 'erreur');
      }
    }, 800);
    return () => clearTimeout(t);
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps

  const ajouterObjectif = (type: string) => {
    const p = OBJECTIFS_PREDEFINIS.find((x) => x.type === type)!;
    setS((x) => ({ ...x, objectifs: [...x.objectifs, { id: idObjectif(type, x.objectifs), type, label: p.label.split(' / ')[0], details: '', dureeTotaleMinutes: null, nombreDeFois: null, echeance: null }] }));
    setTimeout(() => derniereCarte.current?.focus(), 50);
  };
  const majObjectif = (id: string, patchO: Partial<ObjectifSaisi>) => setS((x) => ({ ...x, objectifs: x.objectifs.map((o) => (o.id === id ? { ...o, ...patchO } : o)) }));
  const basculerContrainte = (type: string) => {
    const p = CONTRAINTES_PREDEFINIES.find((x) => x.type === type)!;
    setS((x) => x.contraintes.some((c) => c.type === type && !p.avecDates)
      ? { ...x, contraintes: x.contraintes.filter((c) => c.type !== type) }
      : { ...x, contraintes: [...x.contraintes, { id: `c-${Date.now()}`, type, label: p.avecDates ? 'Je suis absent' : p.label, debut: p.avecDates ? d.plan.debut : null, fin: p.avecDates ? d.plan.debut : null }] });
  };

  const valider = async () => {
    setEnvoi(true);
    try {
      await patch(`/api/plans/${d.plan.id}`, { saisie: s });
      await action('envies/valider');
    } catch (e) {
      toast(messageErreur(e), 'erreur');
    } finally {
      setEnvoi(false);
    }
  };

  if (!modifiable) {
    return (
      <section className="pile" style={{ '--g': '16px' } as React.CSSProperties}>
        <div className="carte pile">
          <h2>Tes envies</h2>
          {d.saisie.texteLibre && <blockquote className="citation">{d.saisie.texteLibre}</blockquote>}
          <div className="rangee">
            {d.saisie.objectifs.map((o) => (
              <span key={o.id} className="badge sans-point">{OBJECTIFS_PREDEFINIS.find((p) => p.type === o.type)?.emoji} {o.label}{o.details ? ` — ${o.details}` : ''}</span>
            ))}
            {d.saisie.contraintes.map((c) => <span key={c.id} className="badge sans-point">{c.label}{c.debut ? ` (${c.debut} → ${c.fin})` : ''}</span>)}
          </div>
          <div><Bouton onClick={() => setConfirmer(true)}>Modifier mes envies</Bouton></div>
        </div>
        {confirmer && (
          <Modale titre="Modifier tes envies ?" onFermer={() => setConfirmer(false)}>
            <p>On revient à l'étape « Envies ». Tes réponses et tes plannings précédents sont conservés dans l'historique ; l'IA te reposera seulement les questions utiles.</p>
            <div className="rangee" style={{ justifyContent: 'flex-end' }}>
              <Bouton onClick={() => setConfirmer(false)}>Annuler</Bouton>
              <Bouton variante="primaire" onClick={async () => { setConfirmer(false); await action('retour-envies'); await recharger(); }}>Modifier</Bouton>
            </div>
          </Modale>
        )}
      </section>
    );
  }

  const vide = !s.objectifs.length && !s.texteLibre.trim();
  return (
    <section className="pile envies" style={{ '--g': '22px' } as React.CSSProperties}>
      <div className="carte pile" style={{ '--g': '10px' } as React.CSSProperties}>
        <label htmlFor="texte-libre"><h2 style={{ margin: 0 }}>Qu'est-ce que tu veux faire de ces vacances ?</h2></label>
        <p className="muet" style={{ margin: 0 }}>Écris comme tu parles. Je te poserai ensuite quelques questions pour bien comprendre.</p>
        <textarea
          id="texte-libre"
          className="zone-texte grande"
          maxLength={LIMITES.texteLibre}
          value={s.texteLibre}
          onChange={(e) => setS({ ...s, texteLibre: e.target.value })}
          placeholder="Ex. : J'ai mes partiels de réseaux et de maths à la rentrée, je veux réviser sans y passer mes journées. Il faut aussi que j'achète les cadeaux avant le 23, et le 24 au soir je suis chez mes parents. J'aimerais voir mes potes au moins deux fois."
        />
        <span className="aide" style={{ textAlign: 'right' }}>{s.texteLibre.length}/{LIMITES.texteLibre}</span>
      </div>

      <div className="pile" style={{ '--g': '10px' } as React.CSSProperties}>
        <h3 style={{ margin: 0 }}>Tes objectifs</h3>
        <p className="muet petit" style={{ margin: 0 }}>Clique pour ajouter un objectif, puis précise-le si tu veux (tout est facultatif).</p>
        <div className="rangee" style={{ '--g': '8px' } as React.CSSProperties}>
          {OBJECTIFS_PREDEFINIS.map((o) => (
            <button key={o.type} type="button" className="pastille" onClick={() => ajouterObjectif(o.type)}>
              <span aria-hidden>{o.emoji}</span> {o.label}
            </button>
          ))}
        </div>
        {!!s.objectifs.length && (
          <div className="grille-objectifs">
            {s.objectifs.map((o, i) => {
              const p = OBJECTIFS_PREDEFINIS.find((x) => x.type === o.type);
              const couleur = categorie(p?.categorie ?? 'autre').couleur;
              const volume = ['reviser', 'projet', 'stage', 'job', 'loisir'].includes(o.type);
              return (
                <div key={o.id} className="carte carte-objectif" style={{ '--c': couleur } as React.CSSProperties}>
                  <div className="rangee" style={{ '--g': '8px' } as React.CSSProperties}>
                    <span className="emoji-obj" aria-hidden>{p?.emoji ?? '📌'}</span>
                    <input ref={i === s.objectifs.length - 1 ? derniereCarte : undefined} className="saisie titre-obj" value={o.label} maxLength={LIMITES.label} onChange={(e) => majObjectif(o.id, { label: e.target.value })} aria-label="Nom de l'objectif" />
                    <button type="button" className="btn btn-fantome btn-icone" aria-label={`Retirer ${o.label}`} onClick={() => setS({ ...s, objectifs: s.objectifs.filter((x) => x.id !== o.id) })}>✕</button>
                  </div>
                  <input className="saisie" value={o.details} maxLength={LIMITES.details} placeholder={p?.exemple ? `Détails, ex. : ${p.exemple}` : 'Détails'} onChange={(e) => majObjectif(o.id, { details: e.target.value })} aria-label={`Détails de ${o.label}`} />
                  <div className="rangee petit" style={{ '--g': '10px' } as React.CSSProperties}>
                    {volume ? (
                      <label className="mini-champ">Durée totale
                        <span className="rangee" style={{ '--g': '4px' } as React.CSSProperties}>
                          <input type="number" min={1} max={300} className="saisie" value={o.dureeTotaleMinutes ? o.dureeTotaleMinutes / 60 : ''} onChange={(e) => majObjectif(o.id, { dureeTotaleMinutes: e.target.value ? Math.round(Number(e.target.value) * 60) : null })} />h
                        </span>
                      </label>
                    ) : (
                      <label className="mini-champ">Nombre de fois
                        <input type="number" min={1} max={50} className="saisie" value={o.nombreDeFois ?? ''} onChange={(e) => majObjectif(o.id, { nombreDeFois: e.target.value ? Number(e.target.value) : null })} />
                      </label>
                    )}
                    <label className="mini-champ">Avant le
                      <input type="date" className="saisie" min={d.plan.debut} max={d.plan.fin} value={o.echeance ?? ''} onChange={(e) => majObjectif(o.id, { echeance: e.target.value || null })} />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="pile" style={{ '--g': '10px' } as React.CSSProperties}>
        <h3 style={{ margin: 0 }}>Tes contraintes</h3>
        <div className="rangee" style={{ '--g': '8px' } as React.CSSProperties}>
          {CONTRAINTES_PREDEFINIES.map((c) => {
            const actif = s.contraintes.some((x) => x.type === c.type);
            return (
              <button key={c.type} type="button" className="pastille" aria-pressed={!c.avecDates && actif} onClick={() => basculerContrainte(c.type)}>
                <span aria-hidden>{c.emoji}</span> {c.label}{!c.avecDates && actif ? <span className="x" aria-hidden>✕</span> : null}
              </button>
            );
          })}
        </div>
        {s.contraintes.filter((c) => c.type === 'absent').map((c) => (
          <div key={c.id} className="rangee carte absence" style={{ '--g': '10px', padding: '10px 14px' } as React.CSSProperties}>
            <span aria-hidden>🧳</span><span className="petit">Je suis absent du</span>
            <input type="date" className="saisie court" min={d.plan.debut} max={d.plan.fin} value={c.debut ?? ''} aria-label="Début de l'absence" onChange={(e) => setS({ ...s, contraintes: s.contraintes.map((x) => (x.id === c.id ? { ...x, debut: e.target.value, fin: x.fin && x.fin < e.target.value ? e.target.value : x.fin } : x)) })} />
            <span className="petit">au</span>
            <input type="date" className="saisie court" min={c.debut ?? d.plan.debut} max={d.plan.fin} value={c.fin ?? ''} aria-label="Fin de l'absence" onChange={(e) => setS({ ...s, contraintes: s.contraintes.map((x) => (x.id === c.id ? { ...x, fin: e.target.value } : x)) })} />
            <span className="espace" />
            <button type="button" className="btn btn-fantome btn-icone" aria-label="Retirer cette absence" onClick={() => setS({ ...s, contraintes: s.contraintes.filter((x) => x.id !== c.id) })}>✕</button>
          </div>
        ))}
      </div>

      <div className="barre-actions">
        <span className="petit muet" aria-live="polite">{statut === 'enregistrement' ? 'Enregistrement…' : statut === 'enregistre' ? 'Brouillon enregistré ✓' : ''}</span>
        <span className="espace" />
        {vide && <span className="petit muet">Ajoute au moins un objectif ou quelques mots.</span>}
        <Bouton variante="primaire" taille="grand" disabled={vide} charge={envoi} onClick={() => void valider()}>Continuer →</Bouton>
      </div>
    </section>
  );
}
