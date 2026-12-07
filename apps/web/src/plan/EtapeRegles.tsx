import { useMemo, useState } from 'react';
import { DateTime } from 'luxon';
import { decrireRegle } from '@pv/verificateur/decrire';
import { LIMITES } from '@pv/schemas/saisie';
import { messageErreur, put } from '../api.ts';
import { useToast } from '../composants/Toasts.tsx';
import { Alerte, Bouton } from '../composants/ui.tsx';
import type { Contraintes, DetailPlan, Regle } from '../types.ts';

type Action = (url: string, corps?: unknown, succes?: string) => Promise<boolean>;

const SOURCES: { cle: Regle['source']; titre: string; ico: string; aide: string }[] = [
  { cle: 'utilisateur', titre: 'Ce que tu m\'as dit', ico: '🙋', aide: '' },
  { cle: 'retour', titre: 'Tiré de tes retours précédents', ico: '🧠', aide: '' },
  { cle: 'defaut', titre: 'Bon sens (règles par défaut)', ico: '🧭', aide: 'Pour un planning réaliste. Retire celles qui ne te conviennent pas.' },
];

interface ChampParam { cle: string; label: string; type: 'heure' | 'minutes' | 'heures' | 'nombre' | 'dateheure' }
function champsDe(r: Regle): ChampParam[] {
  switch (r.type) {
    case 'fenetre_journaliere':
    case 'fenetre_categorie': return [{ cle: 'debut', label: 'De', type: 'heure' }, { cle: 'fin', label: 'à', type: 'heure' }];
    case 'duree_bloc': return [...(r.params.min !== undefined ? [{ cle: 'min', label: 'Minimum', type: 'minutes' as const }] : []), ...(r.params.max !== undefined ? [{ cle: 'max', label: 'Maximum', type: 'minutes' as const }] : [])];
    case 'max_par_jour': return [{ cle: 'minutes', label: 'Maximum par jour', type: 'heures' }];
    case 'volume_objectif': return r.params.totalMinutes !== undefined ? [{ cle: 'totalMinutes', label: 'Total', type: 'heures' }] : [{ cle: 'occurrences', label: 'Nombre de fois', type: 'nombre' }];
    case 'jours_off': return [{ cle: 'minParSemaine', label: 'Jours sans travail par semaine', type: 'nombre' }];
    case 'pause_apres_travail': return [{ cle: 'maxContinuMinutes', label: 'Après', type: 'minutes' }, { cle: 'pauseMinutes', label: 'Pause de', type: 'minutes' }];
    case 'trajet_entre_lieux': return [{ cle: 'minutes', label: 'Trajet', type: 'minutes' }];
    case 'echeance': return [{ cle: 'avant', label: 'Avant le', type: 'dateheure' }];
    default: return [];
  }
}

function EditeurParams({ regle, onChange }: { regle: Regle; onChange: (params: Record<string, unknown>) => void }) {
  const p = regle.params as Record<string, unknown>;
  return (
    <div className="rangee editeur-params" style={{ '--g': '10px' } as React.CSSProperties}>
      {champsDe(regle).map((c) => {
        const id = `${regle.id}-${c.cle}`;
        const v = p[c.cle];
        let input: React.ReactNode;
        if (c.type === 'heure') input = <input id={id} type="time" className="saisie" value={String(v) === '24:00' ? '23:59' : String(v)} onChange={(e) => onChange({ ...p, [c.cle]: e.target.value === '23:59' && c.cle === 'fin' ? '24:00' : e.target.value })} />;
        else if (c.type === 'heures') input = <span className="rangee" style={{ '--g': '4px' } as React.CSSProperties}><input id={id} type="number" step={0.5} min={0.5} className="saisie court" value={Number(v) / 60} onChange={(e) => onChange({ ...p, [c.cle]: Math.max(1, Math.round(Number(e.target.value) * 60)) })} />h</span>;
        else if (c.type === 'minutes') input = <span className="rangee" style={{ '--g': '4px' } as React.CSSProperties}><input id={id} type="number" step={5} min={5} className="saisie court" value={Number(v)} onChange={(e) => onChange({ ...p, [c.cle]: Math.max(1, Math.round(Number(e.target.value))) })} />min</span>;
        else if (c.type === 'nombre') input = <input id={id} type="number" min={1} max={100} className="saisie court" value={Number(v)} onChange={(e) => onChange({ ...p, [c.cle]: Math.max(1, Math.round(Number(e.target.value))) })} />;
        else {
          const local = DateTime.fromISO(String(v), { setZone: true }).setZone('Europe/Paris').toFormat("yyyy-MM-dd'T'HH:mm");
          input = <input id={id} type="datetime-local" className="saisie" value={local} onChange={(e) => { const dt = DateTime.fromISO(e.target.value, { zone: 'Europe/Paris' }); if (dt.isValid) onChange({ ...p, [c.cle]: dt.toISO({ suppressMilliseconds: true }) }); }} />;
        }
        return <label key={c.cle} htmlFor={id} className="mini-champ">{c.label}{input}</label>;
      })}
    </div>
  );
}

export function EtapeRegles({ d, action, recharger }: { d: DetailPlan; action: Action; recharger: () => Promise<void> }) {
  const toast = useToast();
  const initiales = d.regles?.contraintes;
  const [regles, setRegles] = useState<Regle[]>(initiales?.regles ?? []);
  const [nonVerif, setNonVerif] = useState(initiales?.nonVerifiable ?? []);
  const [edition, setEdition] = useState<string | null>(null);
  const [nouvelle, setNouvelle] = useState('');
  const [enreg, setEnreg] = useState(false);
  const modifie = JSON.stringify(regles) !== JSON.stringify(initiales?.regles) || JSON.stringify(nonVerif) !== JSON.stringify(initiales?.nonVerifiable);
  const contexte: Contraintes | undefined = useMemo(() => (initiales ? { ...initiales, regles, nonVerifiable: nonVerif } : undefined), [initiales, regles, nonVerif]);
  const hypotheses = [...d.messages].reverse().find((m) => m.type === 'hypotheses')?.contenu.hypotheses as string[] | undefined;

  if (!initiales || !contexte) return <Alerte type="info">Les règles apparaîtront ici après les questions.</Alerte>;

  const enregistrer = async (): Promise<boolean> => {
    if (!modifie) return true;
    setEnreg(true);
    try {
      await put(`/api/plans/${d.plan.id}/regles`, { regles, nonVerifiable: nonVerif });
      toast('Règles enregistrées');
      await recharger();
      return true;
    } catch (e) {
      toast(messageErreur(e), 'erreur');
      return false;
    } finally {
      setEnreg(false);
    }
  };
  const generer = async () => {
    if (await enregistrer()) await action('generer');
  };

  const bloquantes = regles.filter((r) => r.severity === 'bloquant').length;
  return (
    <section className="pile" style={{ '--g': '20px' } as React.CSSProperties}>
      <div>
        <h2 style={{ marginBottom: 4 }}>Voici les règles que je vais respecter</h2>
        <p className="muet" style={{ margin: 0 }}>
          Chacune sera <strong>vérifiée automatiquement</strong> sur ton planning ({bloquantes} obligatoire{bloquantes > 1 ? 's' : ''}{regles.length - bloquantes ? `, ${regles.length - bloquantes} conseil${regles.length - bloquantes > 1 ? 's' : ''}` : ''}).
          Retire ou ajuste ce qui ne te va pas.
        </p>
      </div>

      {SOURCES.map((s) => {
        const liste = regles.filter((r) => r.source === s.cle && r.type !== 'periode' && r.type !== 'pas_de_chevauchement');
        if (!liste.length) return null;
        return (
          <div key={s.cle} className="carte pile groupe-regles" style={{ '--g': '4px' } as React.CSSProperties}>
            <h3 style={{ margin: 0 }}><span aria-hidden>{s.ico}</span> {s.titre}</h3>
            {s.aide && <p className="petit muet" style={{ margin: 0 }}>{s.aide}</p>}
            <ul className="liste-regles">
              {liste.map((r) => {
                const editable = champsDe(r).length > 0;
                return (
                  <li key={r.id} className={edition === r.id ? 'en-edition' : ''}>
                    <div className="ligne-regle">
                      <span className="coche" aria-hidden>✓</span>
                      <span className="texte-regle">{decrireRegle(r, contexte)}</span>
                      {r.severity === 'conseil' && <span className="badge sans-point tres-petit">conseil</span>}
                      <span className="actions-regle">
                      {editable && (
                        <button type="button" className="btn btn-fantome btn-petit" aria-expanded={edition === r.id} onClick={() => setEdition(edition === r.id ? null : r.id)}>
                          {edition === r.id ? 'OK' : 'Ajuster'}
                        </button>
                      )}
                      <button type="button" className="btn btn-fantome btn-icone" aria-label={`Retirer la règle : ${decrireRegle(r, contexte)}`} onClick={() => setRegles(regles.filter((x) => x.id !== r.id))}>✕</button>
                      </span>
                    </div>
                    {edition === r.id && (
                      <EditeurParams regle={r} onChange={(params) => setRegles(regles.map((x) => (x.id === r.id ? ({ ...x, params } as Regle) : x)))} />
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}

      <p className="petit muet" style={{ margin: '-6px 0 0' }}>Et toujours : tout se passe pendant tes vacances, jamais deux activités en même temps.</p>

      {!!nonVerif.length && (
        <div className="carte pile non-verifiable" style={{ '--g': '6px' } as React.CSSProperties}>
          <h3 style={{ margin: 0 }}><span aria-hidden>🤞</span> À respecter au mieux, non vérifié automatiquement</h3>
          <ul className="liste-regles">
            {nonVerif.map((n, i) => (
              <li key={i} className="rangee">
                <span>{n.texte}</span><span className="espace" />
                <button type="button" className="btn btn-fantome btn-icone" aria-label={`Retirer : ${n.texte}`} onClick={() => setNonVerif(nonVerif.filter((_, j) => j !== i))}>✕</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!!hypotheses?.length && (
        <Alerte type="info" titre="Ce que j'ai supposé">
          <ul style={{ margin: 0, paddingLeft: 18 }}>{hypotheses.map((h, i) => <li key={i}>{h}</li>)}</ul>
        </Alerte>
      )}

      <form className="carte pile" style={{ '--g': '8px' } as React.CSSProperties} onSubmit={async (e) => { e.preventDefault(); if (await enregistrer() && (await action('regles/ajouter', { texte: nouvelle }))) setNouvelle(''); }}>
        <label htmlFor="nouvelle-regle"><h3 style={{ margin: 0 }}>Il manque quelque chose ?</h3></label>
        <div className="rangee" style={{ '--g': '8px' } as React.CSSProperties}>
          <input id="nouvelle-regle" className="saisie" style={{ flex: 1, minWidth: 220 }} maxLength={LIMITES.regleLibre} value={nouvelle} onChange={(e) => setNouvelle(e.target.value)} placeholder="Ex. : pas de révisions le dimanche, ou sport au moins 3 fois" />
          <Bouton type="submit" disabled={nouvelle.trim().length < 3}>Ajouter la règle</Bouton>
        </div>
        <span className="aide">Je la transforme en règle vérifiable (cela utilise une action IA).</span>
      </form>

      <div className="barre-actions">
        {modifie && <Bouton variante="fantome" onClick={() => { setRegles(initiales.regles); setNonVerif(initiales.nonVerifiable); }}>Annuler mes changements</Bouton>}
        {modifie && <Bouton charge={enreg} onClick={() => void enregistrer()}>Enregistrer</Bouton>}
        <span className="espace" />
        <Bouton variante="primaire" taille="grand" onClick={() => void generer()}>
          {d.version ? 'Générer un nouveau planning →' : 'C\'est bon, génère mon planning →'}
        </Bouton>
      </div>
    </section>
  );
}
