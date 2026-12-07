import { useState } from 'react';
import { LIMITES } from '@pv/schemas/saisie';
import { Bouton } from '../composants/ui.tsx';
import type { DetailPlan, Message } from '../types.ts';

type Action = (url: string, corps?: unknown, succes?: string) => Promise<boolean>;
interface Question { id: string; texte: string; raison: string; suggestions: string[] }

function Bulle({ children, moi = false }: { children: React.ReactNode; moi?: boolean }) {
  return (
    <div className={`bulle ${moi ? 'moi' : 'ia'}`}>
      {!moi && <span className="avatar-ia" aria-hidden>✨</span>}
      <div className="contenu-bulle">{children}</div>
    </div>
  );
}

export function EtapeQuestions({ d, action }: { d: DetailPlan; action: Action }) {
  const enCours = d.plan.etat === 'questions' && !d.plan.tache;
  const depart = [...d.messages].reverse().find((m) => m.type === 'depart');
  const departId = depart?.id ?? 0;
  const messages = d.messages.filter((m) => m.id > departId);
  const tourCourant = Math.max(0, ...messages.filter((m) => m.type === 'question').map((m) => m.tour));
  const questionsCourantes = messages.filter((m) => m.type === 'question' && m.tour === tourCourant).map((m) => m.contenu as unknown as Question);
  const dejaRepondu = messages.some((m) => m.type === 'reponse' && m.tour === tourCourant);
  const [reponses, setReponses] = useState<Record<string, string | null>>({});
  const [envoi, setEnvoi] = useState(false);

  const envoyer = async () => {
    setEnvoi(true);
    await action('reponses', { reponses: questionsCourantes.map((q) => ({ questionId: q.id, texte: reponses[q.id] ?? null })) });
    setEnvoi(false);
  };

  // Historique (tours précédents, ou consultation après coup).
  const tours = new Map<number, Message[]>();
  for (const m of messages) if (['intro', 'question', 'reponse'].includes(m.type)) tours.set(m.tour, [...(tours.get(m.tour) ?? []), m]);
  const historique = [...tours.entries()].filter(([t]) => !enCours || dejaRepondu || t < tourCourant);

  const nbRepondues = questionsCourantes.filter((q) => reponses[q.id]?.trim()).length;

  return (
    <section className="pile conversation" style={{ '--g': '18px' } as React.CSSProperties}>
      {historique.map(([tour, msgs]) => (
        <div key={tour} className="pile" style={{ '--g': '10px' } as React.CSSProperties}>
          {msgs.filter((m) => m.type === 'intro').map((m) => <Bulle key={m.id}>{String(m.contenu.texte)}</Bulle>)}
          {msgs.filter((m) => m.type === 'question').map((m) => {
            const q = m.contenu as unknown as Question;
            const r = msgs.find((x) => x.type === 'reponse' && x.contenu.questionId === q.id);
            return (
              <div key={m.id} className="pile" style={{ '--g': '6px' } as React.CSSProperties}>
                <Bulle>{q.texte}</Bulle>
                {r && <Bulle moi>{r.contenu.passee ? <em className="muet">Question passée</em> : String(r.contenu.texte)}</Bulle>}
              </div>
            );
          })}
        </div>
      ))}

      {!enCours && !historique.length && <p className="muet">Aucune question n'a été posée pour ce planning.</p>}

      {enCours && !dejaRepondu && (
        <>
          {messages.filter((m) => m.type === 'intro' && m.tour === tourCourant).map((m) => <Bulle key={m.id}>{String(m.contenu.texte)}</Bulle>)}
          {tourCourant > 1 && <p className="petit muet">Dernier petit tour de questions, promis.</p>}
          <ol className="liste-questions">
            {questionsCourantes.map((q, i) => {
              const passee = reponses[q.id] === null;
              return (
                <li key={q.id} className={`carte carte-question ${passee ? 'passee' : ''}`} style={{ animationDelay: `${i * 60}ms` }}>
                  <label htmlFor={`r-${q.id}`} className="texte-question">{q.texte}</label>
                  <p className="raison">{q.raison}</p>
                  {!passee && (
                    <>
                      {!!q.suggestions.length && (
                        <div className="rangee" style={{ '--g': '6px' } as React.CSSProperties} role="group" aria-label="Réponses rapides">
                          {q.suggestions.map((s) => (
                            <button key={s} type="button" className="pastille petite" aria-pressed={reponses[q.id] === s} onClick={() => setReponses({ ...reponses, [q.id]: s })}>{s}</button>
                          ))}
                        </div>
                      )}
                      <textarea id={`r-${q.id}`} className="zone-texte compacte" rows={2} maxLength={LIMITES.reponse} placeholder="Ta réponse, en quelques mots…" value={reponses[q.id] ?? ''} onChange={(e) => setReponses({ ...reponses, [q.id]: e.target.value })} />
                    </>
                  )}
                  <div>
                    <button type="button" className="btn btn-fantome btn-petit" onClick={() => setReponses({ ...reponses, [q.id]: passee ? '' : null })}>
                      {passee ? 'Finalement, je réponds' : 'Passer cette question'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="barre-actions">
            <Bouton variante="fantome" onClick={() => void action('questions/terminer')}>J'ai tout dit, passer aux règles</Bouton>
            <span className="espace" />
            <span className="petit muet">{nbRepondues}/{questionsCourantes.length} réponses</span>
            <Bouton variante="primaire" taille="grand" charge={envoi} onClick={() => void envoyer()}>Envoyer mes réponses →</Bouton>
          </div>
        </>
      )}
    </section>
  );
}
