import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { get, messageErreur, patch, post } from '../api.ts';
import { useSession } from '../session.tsx';
import { useToast } from '../composants/Toasts.tsx';
import { Alerte, Bouton, Squelette } from '../composants/ui.tsx';
import { SAISONS } from '../categories.ts';
import type { DetailPlan, Progression } from '../types.ts';
import { EtapeEnvies } from './EtapeEnvies.tsx';
import { EtapeQuestions } from './EtapeQuestions.tsx';
import { EtapeRegles } from './EtapeRegles.tsx';
import { Travail } from './Travail.tsx';
import { EtapePlanning } from './EtapePlanning.tsx';

export const ETAPES = ['Période', 'Envies', 'Questions', 'Règles', 'Planning'] as const;

/** Étape « naturelle » d'un planning selon son état. */
export function etapeDe(d: DetailPlan): number {
  const e = d.plan.etat === 'erreur' ? d.plan.etapeErreur : d.plan.etat;
  switch (e) {
    case 'brouillon': return 1;
    case 'questions': return 2;
    case 'formalisation':
    case 'recap_regles': return 3;
    default: return 4;
  }
}

export function PagePlan() {
  const { id } = useParams();
  const toast = useToast();
  const { rafraichir: rafraichirSession } = useSession();
  const [d, setD] = useState<DetailPlan | null>(null);
  const [introuvable, setIntrouvable] = useState(false);
  const [vue, setVue] = useState<number | null>(null);
  const [progression, setProgression] = useState<Progression[]>([]);
  const [file, setFile] = useState(0);
  const [titre, setTitre] = useState('');
  const derniereTache = useRef<string | null>(null);

  const charger = useCallback(async () => {
    try {
      const r = await get<DetailPlan>(`/api/plans/${id}`);
      setD(r);
      setTitre(r.plan.titre);
      setFile(r.file);
      if (r.progression.length) setProgression(r.progression);
      if (derniereTache.current && !r.plan.tache) void rafraichirSession();
      derniereTache.current = r.plan.tache;
    } catch {
      setIntrouvable(true);
    }
  }, [id, rafraichirSession]);

  useEffect(() => {
    void charger();
  }, [charger]);

  // Progression en direct (SSE) tant qu'une tâche IA tourne. On peut quitter la page : la tâche continue.
  const tache = d?.plan.tache;
  useEffect(() => {
    if (!tache) return;
    setProgression([]);
    const es = new EventSource(`/api/plans/${id}/flux`);
    es.onmessage = (m) => {
      const e = JSON.parse(m.data);
      if (e.type === 'progression') setProgression((p) => (p.some((x) => x.date === e.date && x.message === e.message) ? p : [...p, e]));
      if (e.type === 'file') setFile(e.position);
      if (e.type === 'termine' || (e.type === 'etat' && !e.tache)) void charger();
    };
    // Filet de sécurité si le flux est coupé (proxy, mise en veille) : on revérifie régulièrement.
    const t = setInterval(() => void charger(), 8000);
    return () => {
      es.close();
      clearInterval(t);
    };
  }, [tache, id, charger]);

  useEffect(() => {
    if (d) setVue(null);
  }, [d?.plan.etat]); // eslint-disable-line react-hooks/exhaustive-deps

  const action = useCallback(async (url: string, corps: unknown = {}, succes?: string) => {
    try {
      await post(`/api/plans/${id}/${url}`, corps);
      if (succes) toast(succes);
      await charger();
      void rafraichirSession();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    } catch (e) {
      toast(messageErreur(e), 'erreur');
      await charger();
      return false;
    }
  }, [id, charger, toast, rafraichirSession]);

  if (introuvable) {
    return (
      <div className="conteneur page etat-vide">
        <div className="illustration">🧭</div>
        <h1>Ce planning est introuvable</h1>
        <p className="muet">Il a peut-être été supprimé.</p>
        <Link className="btn btn-primaire" to="/">Retour à mes plannings</Link>
      </div>
    );
  }
  if (!d) {
    return (
      <div className="conteneur page pile" style={{ '--g': '16px' } as React.CSSProperties}>
        <Squelette h={36} l="50%" /><Squelette h={10} /><Squelette h={260} />
      </div>
    );
  }

  const naturelle = etapeDe(d);
  const courante = vue ?? naturelle;
  const s = SAISONS[d.plan.periodeCode] ?? SAISONS.perso;
  const renommer = async () => {
    if (!titre.trim() || titre === d.plan.titre) return setTitre(d.plan.titre);
    try {
      await patch(`/api/plans/${id}`, { titre: titre.trim() });
      await charger();
    } catch (e) {
      toast(messageErreur(e), 'erreur');
    }
  };

  let contenu: React.ReactNode;
  if (d.plan.tache && courante === naturelle) {
    contenu = <Travail tache={d.plan.tache} progression={progression} file={file} />;
  } else if (courante === 1) {
    contenu = <EtapeEnvies d={d} action={action} recharger={charger} />;
  } else if (courante === 2) {
    contenu = <EtapeQuestions d={d} action={action} />;
  } else if (courante === 3) {
    contenu = <EtapeRegles d={d} action={action} recharger={charger} />;
  } else {
    contenu = <EtapePlanning d={d} action={action} recharger={charger} />;
  }

  return (
    <div className="conteneur page">
      <div className="entete-plan">
        <span className="pastille-saison" style={{ background: s.degrade }} aria-hidden>{s.emoji}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <label htmlFor="titre-plan" className="sr-only">Nom du planning</label>
          <input id="titre-plan" className="titre-editable" value={titre} maxLength={80} onChange={(e) => setTitre(e.target.value)} onBlur={() => void renommer()} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
          <p className="muet petit" style={{ margin: 0 }}>
            {d.plan.texteDates} · {d.plan.nbJours} jours{d.plan.joursFeries.length ? ` · fériés : ${d.plan.joursFeries.map((j) => j.nom).join(', ')}` : ''}
          </p>
        </div>
        <span className={`badge badge-${d.plan.etat}`}>{d.plan.tache ? 'L\'IA travaille…' : d.plan.libelleEtat}</span>
      </div>

      <ol className="etapes" aria-label="Étapes">
        {ETAPES.map((nom, i) => {
          const accessible = i > 0 && i <= naturelle && !(d.plan.tache && i !== naturelle);
          return (
            <li key={nom} className={`${i < naturelle ? 'faite' : ''} ${i === naturelle ? 'courante' : ''} ${i === courante && courante !== naturelle ? 'vue' : ''}`}>
              <button type="button" disabled={!accessible} onClick={() => setVue(i === naturelle ? null : i)} aria-current={i === courante ? 'step' : undefined}>
                <span className="trait" />
                <span className="nom"><span className="num">{i < naturelle ? '✓' : i + 1}</span><span className="libelle">{nom}</span></span>
              </button>
            </li>
          );
        })}
      </ol>

      {d.plan.erreur && !d.plan.tache && courante === naturelle && (
        <div style={{ marginBottom: 18 }}>
          <Alerte type="erreur" titre="Ça n'a pas marché cette fois">
            <p style={{ margin: '0 0 10px' }}>{d.plan.erreur}</p>
            <Bouton variante="primaire" taille="petit" onClick={() => void action('reessayer')}>Réessayer</Bouton>
          </Alerte>
        </div>
      )}
      {vue !== null && vue !== naturelle && (
        <div className="bandeau-retour">
          <span>Tu consultes une étape précédente.</span>
          <Bouton taille="petit" onClick={() => setVue(null)}>Revenir à l'étape en cours →</Bouton>
        </div>
      )}
      <div key={`${courante}-${d.plan.etat}`} className="anim-etape">{contenu}</div>
    </div>
  );
}
