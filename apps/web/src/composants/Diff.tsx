import { diffLines } from 'diff';

/** Diff lisible ligne à ligne (ajouts en vert, suppressions en rouge, contexte replié). */
export function Diff({ avant, apres }: { avant: string; apres: string }) {
  const parties = diffLines(avant, apres);
  const ajouts = parties.filter((p) => p.added).reduce((n, p) => n + (p.count ?? 0), 0);
  const retraits = parties.filter((p) => p.removed).reduce((n, p) => n + (p.count ?? 0), 0);
  return (
    <div className="diff" aria-label={`${ajouts} lignes ajoutées, ${retraits} supprimées`}>
      <div className="diff-stats"><span className="plus">+{ajouts}</span> <span className="moins">−{retraits}</span></div>
      <pre>
        {parties.map((p, i) => {
          const lignes = p.value.replace(/\n$/, '').split('\n');
          if (!p.added && !p.removed && lignes.length > 6) {
            return (
              <span key={i}>
                {lignes.slice(0, 2).map((l, j) => <span key={j} className="ligne">  {l}{'\n'}</span>)}
                <span className="ligne replie">  ··· {lignes.length - 4} lignes inchangées ···{'\n'}</span>
                {lignes.slice(-2).map((l, j) => <span key={`f${j}`} className="ligne">  {l}{'\n'}</span>)}
              </span>
            );
          }
          return lignes.map((l, j) => (
            <span key={`${i}-${j}`} className={`ligne ${p.added ? 'ajout' : p.removed ? 'retrait' : ''}`}>
              {p.added ? '+ ' : p.removed ? '− ' : '  '}{l}{'\n'}
            </span>
          ));
        })}
      </pre>
    </div>
  );
}
