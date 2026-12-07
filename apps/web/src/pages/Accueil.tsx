import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { del, get, messageErreur, post } from '../api.ts';
import { useSession } from '../session.tsx';
import { useToast } from '../composants/Toasts.tsx';
import { Bouton, Modale, Squelette, dateRelative } from '../composants/ui.tsx';
import { SAISONS, categorie } from '../categories.ts';
import type { ResumePlan } from '../types.ts';

export function Accueil() {
  const { moi } = useSession();
  const toast = useToast();
  const nav = useNavigate();
  const [plans, setPlans] = useState<ResumePlan[] | null>(null);
  const [aSupprimer, setASupprimer] = useState<ResumePlan | null>(null);
  const charger = () => get<ResumePlan[]>('/api/plans').then(setPlans).catch((e) => toast(messageErreur(e), 'erreur'));
  useEffect(() => {
    void charger();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const dupliquer = async (p: ResumePlan) => {
    try {
      const { id } = await post<{ id: string }>(`/api/plans/${p.id}/dupliquer`);
      toast('Planning dupliqué');
      nav(`/plans/${id}`);
    } catch (e) {
      toast(messageErreur(e), 'erreur');
    }
  };
  const supprimer = async () => {
    if (!aSupprimer) return;
    try {
      await del(`/api/plans/${aSupprimer.id}`);
      toast('Planning supprimé');
      setASupprimer(null);
      void charger();
    } catch (e) {
      toast(messageErreur(e), 'erreur');
    }
  };

  const heure = new Date().getHours();
  const salut = heure < 6 ? 'Bonne nuit' : heure < 18 ? 'Bonjour' : 'Bonsoir';

  return (
    <div className="conteneur page">
      <div className="rangee" style={{ marginBottom: 26, alignItems: 'flex-end' }}>
        <div>
          <p className="muet" style={{ margin: 0 }}>{salut} {moi?.utilisateur?.pseudo} 👋</p>
          <h1 style={{ margin: 0 }}>Mes plannings</h1>
        </div>
        <span className="espace" />
        <Link to="/nouveau" className="btn btn-primaire btn-grand">＋ Planifier de nouvelles vacances</Link>
      </div>

      {plans === null && (
        <div className="grille-cartes">
          {[0, 1, 2].map((i) => <div key={i} className="carte pile"><Squelette h={90} /><Squelette h={20} l="70%" /><Squelette h={16} l="45%" /></div>)}
        </div>
      )}

      {plans?.length === 0 && (
        <div className="carte etat-vide">
          <div className="illustration" aria-hidden>🏖️</div>
          <h2>Tes prochaines vacances t'attendent</h2>
          <p className="muet" style={{ maxWidth: 520, margin: '0 auto 22px' }}>
            Choisis tes vacances, dis-moi ce que tu veux faire, et je te prépare un planning réaliste, vérifié règle par règle,
            que tu pourras ajouter à ton agenda.
          </p>
          <Link to="/nouveau" className="btn btn-primaire btn-grand">C'est parti</Link>
          <div className="etapes-intro" aria-hidden>
            <span>🗓️ Période</span><span>✍️ Envies</span><span>💬 Questions</span><span>✅ Règles</span><span>📅 Planning</span>
          </div>
        </div>
      )}

      {!!plans?.length && (
        <div className="grille-cartes">
          {plans.map((p) => {
            const s = SAISONS[p.periodeCode] ?? SAISONS.perso;
            return (
              <article key={p.id} className="carte carte-interactive carte-plan" onClick={() => nav(`/plans/${p.id}`)}>
                <div className="bandeau" style={{ background: s.degrade }}>
                  <span className="emoji" aria-hidden>{s.emoji}</span>
                  <span className={`badge badge-${p.etat}`}>{p.tache ? 'L\'IA travaille…' : p.libelleEtat}</span>
                </div>
                <div className="pile" style={{ '--g': '6px', padding: '16px 18px 18px' } as React.CSSProperties}>
                  <h3 style={{ margin: 0 }}><Link to={`/plans/${p.id}`} onClick={(e) => e.stopPropagation()} className="lien-carte">{p.titre}</Link></h3>
                  <p className="petit muet" style={{ margin: 0 }}>{p.texteDates} · {p.nbJours} jours</p>
                  {p.apercu ? (
                    <div className="rangee petit" style={{ '--g': '6px', marginTop: 4 } as React.CSSProperties}>
                      <span className="pastilles-cat" aria-label="Catégories">
                        {p.apercu.categories.slice(0, 7).map((c) => <span key={c} title={categorie(c).label} style={{ background: categorie(c).couleur }} />)}
                      </span>
                      <span className="muet">{p.apercu.evenements} activités · ✓ {p.apercu.reglesVerifiees} règles</span>
                    </div>
                  ) : p.objectifs.length ? (
                    <p className="petit muet" style={{ margin: '4px 0 0' }}>{p.objectifs.join(' · ')}</p>
                  ) : (
                    <p className="petit muet" style={{ margin: '4px 0 0' }}>À compléter</p>
                  )}
                  <div className="rangee tres-petit muet" style={{ marginTop: 8 }}>
                    <span>Modifié {dateRelative(p.majLe)}</span>
                    <span className="espace" />
                    <button type="button" className="btn btn-fantome btn-petit" onClick={(e) => { e.stopPropagation(); void dupliquer(p); }} aria-label={`Dupliquer ${p.titre}`}>Dupliquer</button>
                    <button type="button" className="btn btn-fantome btn-petit" onClick={(e) => { e.stopPropagation(); setASupprimer(p); }} aria-label={`Supprimer ${p.titre}`}>Supprimer</button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {aSupprimer && (
        <Modale titre="Supprimer ce planning ?" onFermer={() => setASupprimer(null)}>
          <p>« {aSupprimer.titre} » et tout son historique seront supprimés. Tes leçons, elles, sont conservées.</p>
          <div className="rangee" style={{ justifyContent: 'flex-end' }}>
            <Bouton onClick={() => setASupprimer(null)}>Annuler</Bouton>
            <Bouton variante="danger" onClick={() => void supprimer()}>Supprimer</Bouton>
          </div>
        </Modale>
      )}
    </div>
  );
}
