import type { Progression } from '../types.ts';

const TITRES: Record<string, [string, string]> = {
  questions: ['Je prépare mes questions', 'Quelques secondes pour bien comprendre ta demande.'],
  formalisation: ['Je mets tes règles au propre', 'Je transforme tout ce que tu m\'as dit en règles vérifiables.'],
  generation: ['Je construis ton planning', 'Je place les activités, puis je vérifie chaque règle. Ça prend en général une à trois minutes.'],
  lecon: ['Je retiens ton retour', 'Je le transforme en leçon pour la suite.'],
};

const ICONES: Record<Progression['niveau'], string> = { info: '•', verification: '🔍', succes: '✓', alerte: '↻' };

export function Travail({ tache, progression, file }: { tache: string; progression: Progression[]; file: number }) {
  const [titre, sous] = TITRES[tache] ?? ['L\'IA travaille', ''];
  return (
    <section className="carte travail" aria-live="polite" aria-busy="true">
      <div className="orbite" aria-hidden><span /><span /><span /></div>
      <h2>{titre}…</h2>
      <p className="muet">{sous}</p>
      {file > 0 && <p className="badge sans-point" style={{ margin: '4px auto 12px' }}>En file d'attente : {file === 1 ? 'tu es le prochain' : `${file - 1} personne(s) avant toi`}</p>}
      <ol className="journal">
        {progression.map((p, i) => (
          <li key={`${p.date}-${i}`} className={`niv-${p.niveau} ${i === progression.length - 1 ? 'derniere' : ''}`}>
            <span className="ico" aria-hidden>{ICONES[p.niveau]}</span>
            {p.message}
          </li>
        ))}
        {!progression.length && <li className="niv-info derniere"><span className="ico" aria-hidden>•</span>Je me mets au travail…</li>}
      </ol>
      <p className="tres-petit muet">Tu peux quitter cette page : je continue de mon côté et ton planning sera là à ton retour.</p>
    </section>
  );
}
