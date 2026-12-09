/**
 * Labo de la page cachée : on retire des parties du skill (ou on le modifie à la main) et on lance Codex
 * sur un mini-scénario de 4 jours, pour MONTRER ce que chaque partie apporte. Le skill réel ne change pas :
 * la variante n'existe que dans le dossier de travail jetable de l'expérience. Réservé à l'admin.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { DateTime } from 'luxon';
import { decrireRegle } from '@pv/verificateur/decrire';
import { del, get, messageErreur, post } from '../api.ts';
import { categorie } from '../categories.ts';
import { Diff } from '../composants/Diff.tsx';
import { Alerte, Bouton, Squelette } from '../composants/ui.tsx';
import { useSession } from '../session.tsx';
import { accesAutorise } from '../skill/commandeSecrete.ts';
import { PARTIES, type Sources } from '../skill/explications.ts';
import { PRESETS, RETRAITS_ENTIERS, construireVariante, titreRetrait } from '../skill/variante.ts';
import type { Contraintes, Planning, Rapport } from '../types.ts';

interface EtapeLabo { genre: 'skill' | 'reference' | 'lecture' | 'ecriture' | 'verify' | 'autre'; texte: string; ok?: boolean; erreurs?: number; codes?: string[] }
interface ResultatLabo {
  dureeMs: number; usage: { entree: number; cache: number; sortie: number; raisonnement: number };
  skillLu: boolean; referencesLues: string[]; verifyLances: number; verifyDernierOk: boolean | null;
  planningPresent: boolean; formatValide: boolean; statutSortie: 'ok' | 'impossible' | null; resume: string | null;
  rapport: Rapport; planning: Planning | null; erreurCodex: string | null;
}
interface Experience { id: number; libelle: string; retraits: string[]; effort: string; statut: 'en_cours' | 'termine' | 'erreur'; etapes: EtapeLabo[]; resultat: ResultatLabo | null; erreur: string | null; creeLe: string }
interface DonneesLabo { scenario: { demande: { texteLibre: string; periode: { texte: string } }; contraintes: Contraintes; prompt: string }; experiences: Experience[] }

const ICONES: Record<EtapeLabo['genre'], string> = { skill: '📖', reference: '📚', lecture: '👀', ecriture: '✍️', verify: '🔎', autre: '⚙️' };

export function Labo() {
  const { moi } = useSession();
  const admin = moi?.utilisateur?.role === 'admin';
  const autorise = accesAutorise();
  const [sources, setSources] = useState<Sources | null>(null);
  const [donnees, setDonnees] = useState<DonneesLabo | null>(null);
  const [erreur, setErreur] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [libelle, setLibelle] = useState(PRESETS[0].titre);
  const [effort, setEffort] = useState<'low' | 'medium'>('low');
  const [avecTemoin, setAvecTemoin] = useState(true);
  const [texteMain, setTexteMain] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(() => get<DonneesLabo>('/api/labo').then(setDonnees).catch((e) => setErreur(messageErreur(e))), []);

  useEffect(() => {
    if (!autorise || !admin) return;
    get<{ principal: { fichier: string; contenu: string }[] }>('/api/skill').then((d) => {
      const fichiers = Object.fromEntries(d.principal.map((f) => [f.fichier, f.contenu]));
      const skill = fichiers['SKILL.md'] ?? '';
      setSources({ skill, corps: skill.replace(/^---\n[\s\S]*?\n---\n?/, ''), fichiers, outils: {} });
    }).catch((e) => setErreur(messageErreur(e)));
    void charger();
  }, [autorise, admin, charger]);

  // Rafraîchit toutes les 2 s tant qu'une expérience tourne.
  const enCours = donnees?.experiences.some((e) => e.statut === 'en_cours') ?? false;
  useEffect(() => {
    if (!enCours) return;
    const t = setInterval(() => void charger(), 2000);
    return () => clearInterval(t);
  }, [enCours, charger]);

  const variante = useMemo(() => (sources ? construireVariante(sources, ids) : null), [sources, ids]);
  const skillSupprime = variante?.fichiers['SKILL.md'] === null;
  const skillVariante = texteMain ?? (skillSupprime ? '' : variante?.fichiers['SKILL.md'] ?? sources?.skill ?? '');

  if (!autorise) {
    return (
      <div className="conteneur page etat-vide">
        <div className="illustration">🏝️</div>
        <h1>Cette page s'est perdue en vacances</h1>
        <a className="btn btn-primaire" href="/">Retour à l'accueil</a>
      </div>
    );
  }
  if (!admin) {
    return (
      <div className="conteneur page">
        <p className="surtitre"><Link to="/envers-du-decor">🔦 Envers du décor</Link> · 🧪 Labo</p>
        <Alerte type="info" titre="Réservé à l'admin">Chaque expérience est un vrai appel à l'IA (et consomme le quota) : seul l'admin peut en lancer.</Alerte>
      </div>
    );
  }

  const choisirPreset = (p: (typeof PRESETS)[number]) => {
    setIds(p.ids);
    setLibelle(p.titre);
    setTexteMain(null);
    setAvecTemoin(p.ids.length > 0);
  };
  const basculer = (id: string) => {
    const nouveaux = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    setIds(nouveaux);
    setTexteMain(null);
    setLibelle(nouveaux.length ? `Sans : ${nouveaux.map((x) => titreRetrait(x).split(' (')[0]).join(', ')}` : PRESETS[0].titre);
  };

  const lancer = async () => {
    if (!sources || !variante) return;
    setEnvoi(true);
    setErreur('');
    try {
      const fichiers = { ...variante.fichiers };
      if (texteMain !== null && !skillSupprime) fichiers['SKILL.md'] = texteMain;
      if (fichiers['SKILL.md'] === sources.skill) delete fichiers['SKILL.md'];
      const retraits = [...ids.map(titreRetrait), ...(texteMain !== null && !skillSupprime ? ['SKILL.md modifié à la main'] : [])];
      const nom = texteMain !== null && !ids.length ? 'SKILL.md modifié à la main' : libelle;
      if (avecTemoin && Object.keys(fichiers).length) await post('/api/labo/experiences', { libelle: PRESETS[0].titre, retraits: [], effort, variante: {} });
      await post('/api/labo/experiences', { libelle: nom, retraits, effort, variante: fichiers });
      await charger();
      document.getElementById('resultats')?.scrollIntoView({ behavior: 'smooth' });
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      setEnvoi(false);
    }
  };

  const nbFichiers = variante ? Object.keys(variante.fichiers).length + (texteMain !== null && !variante.fichiers['SKILL.md'] ? 1 : 0) : 0;

  return (
    <div className="conteneur page labo">
      <p className="surtitre"><Link to="/envers-du-decor">🔦 Envers du décor</Link> · 🧪 Labo</p>
      <h1>Enlève un morceau du skill, regarde ce qui casse</h1>
      <p className="muet chapo">
        Codex reçoit un mini-scénario de 4 jours et une copie <strong>jetable</strong> du skill, amputée de ce que tu choisis.
        Le vrai skill ne change pas. Ni relance ni correction par l'appli : on observe le skill seul, puis le vérificateur officiel note le résultat.
      </p>
      {erreur && <Alerte type="erreur">{erreur}</Alerte>}

      <div className="labo-grille">
        <section className="carte pile" style={{ '--g': '12px' } as React.CSSProperties}>
          <h2>1. Le scénario</h2>
          {!donnees ? <Squelette h={160} /> : (
            <>
              <p className="petit"><strong>{donnees.scenario.demande.periode.texte}</strong> — « {donnees.scenario.demande.texteLibre} »</p>
              <details>
                <summary>Les {donnees.scenario.contraintes.regles.length} règles déjà validées</summary>
                <ul className="petit liste-regles-labo">
                  {donnees.scenario.contraintes.regles.map((r) => <li key={r.id}>{decrireRegle(r, donnees.scenario.contraintes)}</li>)}
                </ul>
              </details>
              <details>
                <summary>Le prompt envoyé (neutre : il ne cite ni le skill, ni les formats, ni verify)</summary>
                <pre className="bloc-code">{donnees.scenario.prompt}</pre>
              </details>
            </>
          )}
        </section>

        <section className="carte pile" style={{ '--g': '12px' } as React.CSSProperties}>
          <h2>2. Ce qu'on retire</h2>
          <div className="presets">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" className="preset" aria-pressed={libelle === p.titre && texteMain === null} onClick={() => choisirPreset(p)}>
                <strong>{p.ids.length ? '✂️' : '🧪'} {p.titre} {p.ids.length > 0 && <span className={`badge-constat ${p.casse ? 'casse' : 'tient'}`}>{p.casse ? 'ça casse' : 'ça tient'}</span>}</strong>
                <span className="petit muet">Constaté : {p.constate}</span>
              </button>
            ))}
          </div>
          <details>
            <summary>Choisir partie par partie ({ids.length} retirée{ids.length > 1 ? 's' : ''})</summary>
            <div className="parties-labo">
              <fieldset>
                <legend>Fichiers entiers</legend>
                {RETRAITS_ENTIERS.map((r) => (
                  <label key={r.id} className="case">
                    <input type="checkbox" checked={ids.includes(r.id)} onChange={() => basculer(r.id)} /> {r.titre}
                  </label>
                ))}
              </fieldset>
              {PARTIES.map((g) => (
                <fieldset key={g.groupe}>
                  <legend>{g.groupe}</legend>
                  {g.parties.map((p) => (
                    <label key={p.id} className="case">
                      <input type="checkbox" checked={ids.includes(p.id)} onChange={() => basculer(p.id)} /> {p.titre}
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          </details>
          <details>
            <summary>Modifier SKILL.md à la main {texteMain !== null && <span className="badge">modifié</span>}</summary>
            {!sources ? <Squelette h={200} /> : skillSupprime ? <p className="petit muet">SKILL.md est retiré dans cette expérience.</p> : (
              <>
                <textarea className="zone-texte code-edition" rows={16} value={skillVariante} onChange={(e) => setTexteMain(e.target.value)} spellCheck={false} aria-label="Contenu de SKILL.md pour cette expérience" />
                {texteMain !== null && <button type="button" className="btn btn-petit" onClick={() => setTexteMain(null)}>Annuler mes modifications</button>}
              </>
            )}
          </details>
          {sources && skillVariante !== sources.skill && (
            <details>
              <summary>Voir la différence avec le vrai skill</summary>
              <Diff avant={sources.skill} apres={skillVariante} />
            </details>
          )}
          {variante?.introuvables.length ? <Alerte type="attention">Introuvable dans le skill déployé : {variante.introuvables.join(', ')}.</Alerte> : null}
          {variante && Object.entries(variante.fichiers).filter(([, c]) => c === null).map(([f]) => <p key={f} className="petit">🗑️ <code>{f}</code> sera absent du dossier de travail.</p>)}
        </section>

        <section className="carte pile" style={{ '--g': '12px' } as React.CSSProperties}>
          <h2>3. Lancer</h2>
          <label className="champ">
            <span className="etiquette">Nom de l'expérience</span>
            <input className="saisie" value={libelle} onChange={(e) => setLibelle(e.target.value)} maxLength={120} />
          </label>
          <div className="segmente" role="group" aria-label="Effort de l'IA">
            <button type="button" aria-pressed={effort === 'low'} onClick={() => setEffort('low')}>⚡ Rapide</button>
            <button type="button" aria-pressed={effort === 'medium'} onClick={() => setEffort('medium')}>🧠 Comme en vrai</button>
          </div>
          <label className="case">
            <input type="checkbox" checked={avecTemoin} onChange={(e) => setAvecTemoin(e.target.checked)} disabled={!nbFichiers} /> Lancer aussi un témoin (skill complet) en parallèle
          </label>
          <Bouton variante="primaire" charge={envoi} disabled={!sources} onClick={() => void lancer()}>
            🧪 Lancer {avecTemoin && nbFichiers ? 'les 2 expériences' : 'l\'expérience'}
          </Bouton>
          <p className="tres-petit muet">Compte comme {avecTemoin && nbFichiers ? '2 actions' : '1 action'} IA. Durée habituelle : 1 à 3 min en mode rapide.</p>
        </section>
      </div>

      <h2 id="resultats" className="titre-resultats">Résultats</h2>
      {!donnees ? <Squelette h={200} /> : !donnees.experiences.length ? (
        <p className="muet">Aucune expérience pour l'instant. Astuce : lance-les avant la démo, elles restent enregistrées ici.</p>
      ) : (
        <div className="experiences">
          {donnees.experiences.map((e) => <CarteExperience key={e.id} e={e} contraintes={donnees.scenario.contraintes} surSupprimer={async () => { await del(`/api/labo/experiences/${e.id}`); await charger(); }} />)}
        </div>
      )}
    </div>
  );
}

function Chrono({ depuis }: { depuis: string }) {
  const [, tic] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tic((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((Date.now() - Date.parse(depuis)) / 1000));
  return <>{Math.floor(s / 60)} min {String(s % 60).padStart(2, '0')} s</>;
}

function verdict(r: ResultatLabo): { ok: boolean; titre: string; detail: string } {
  if (r.erreurCodex && !r.planningPresent) return { ok: false, titre: 'Échec de l\'IA', detail: r.erreurCodex };
  if (!r.planningPresent && r.statutSortie === 'ok') return { ok: false, titre: 'L\'IA dit « c\'est fait »… mais il n\'y a aucun planning', detail: 'Elle affirme avoir réussi sans avoir écrit planning.json : rien à afficher.' };
  if (!r.planningPresent) return { ok: false, titre: 'Aucun planning.json', detail: r.statutSortie === 'impossible' ? 'L\'IA a déclaré le scénario impossible (il ne l\'est pas).' : 'L\'IA n\'a pas écrit le fichier attendu.' };
  if (!r.formatValide) return { ok: false, titre: 'Planning au mauvais format', detail: 'planning.json ne respecte pas le schéma : l\'appli ne pourrait pas l\'afficher.' };
  if (r.statutSortie === 'impossible') {
    return r.rapport.ok
      ? { ok: false, titre: 'Déclaré « impossible »… à tort', detail: 'Le planning écrit est pourtant valide : l\'appli afficherait « tes règles se contredisent » au lieu du planning.' }
      : { ok: false, titre: 'Déclaré « impossible »', detail: 'Le scénario a pourtant une solution.' };
  }
  if (!r.rapport.ok) return { ok: false, titre: `${r.rapport.errors.length} règle${r.rapport.errors.length > 1 ? 's' : ''} non respectée${r.rapport.errors.length > 1 ? 's' : ''}`, detail: 'Le vérificateur officiel refuse ce planning.' };
  if (r.statutSortie !== 'ok') return { ok: false, titre: 'Planning valide, réponse finale invalide', detail: 'Le message final ne respecte pas le format imposé.' };
  return { ok: true, titre: 'Planning valide', detail: `${r.rapport.checkedRules} règles vérifiées par le vérificateur officiel.` };
}

function CarteExperience({ e, contraintes, surSupprimer }: { e: Experience; contraintes: Contraintes; surSupprimer: () => Promise<void> }) {
  const r = e.resultat;
  const v = r ? verdict(r) : null;
  const journal = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (e.statut === 'en_cours' && journal.current) journal.current.scrollTop = journal.current.scrollHeight;
  }, [e.etapes.length, e.statut]);

  return (
    <article className={`carte experience ${v ? (v.ok ? 'exp-ok' : 'exp-ko') : ''}`}>
      <div className="rangee">
        <h3>{e.libelle}</h3>
        <span className="espace" />
        {e.statut !== 'en_cours' && <button type="button" className="btn btn-fantome btn-icone" aria-label="Supprimer l'expérience" onClick={() => void surSupprimer()}>✕</button>}
      </div>
      <p className="tres-petit muet">
        {DateTime.fromISO(e.creeLe).setZone('Europe/Paris').toFormat('dd/MM HH:mm')} · {e.effort === 'low' ? '⚡ rapide' : '🧠 comme en vrai'}
        {e.retraits.length ? '' : ' · skill complet'}
      </p>
      {e.retraits.length > 0 && <div className="puces-retraits">{e.retraits.map((x) => <span key={x} className="puce-retrait">✂️ {x}</span>)}</div>}

      {e.statut === 'en_cours' && <p className="en-cours-labo"><span className="point-pulse" /> Codex travaille… <Chrono depuis={e.creeLe} /></p>}
      {e.statut === 'erreur' && <Alerte type="erreur">{e.erreur}</Alerte>}
      {v && <div className={`verdict ${v.ok ? 'ok' : 'ko'}`}><strong>{v.ok ? '✅' : '❌'} {v.titre}</strong><span>{v.detail}</span></div>}

      {r?.resume && (
        <blockquote className="reponse-ia">
          <span className="tres-petit muet">Ce que l'IA a répondu ({r.statutSortie === 'impossible' ? 'statut « impossible »' : 'statut « ok »'}) :</span>
          « {r.resume} »
        </blockquote>
      )}
      {r && (
        <ul className="indicateurs">
          <li className={r.skillLu ? 'oui' : 'non'}>📖 SKILL.md {r.skillLu ? 'lu' : 'jamais ouvert'}</li>
          <li className={r.referencesLues.length ? 'oui' : 'non'}>📚 {r.referencesLues.length ? r.referencesLues.join(', ') : 'aucune référence lue'}</li>
          <li className={r.verifyLances ? 'oui' : 'non'}>🔎 verify lancé {r.verifyLances} fois{r.verifyLances ? (r.verifyDernierOk ? ', dernier passage OK' : ', dernier passage en échec') : ''}</li>
          <li>⏱️ {Math.round(r.dureeMs / 1000)} s · 🪙 {Math.round((r.usage.entree + r.usage.sortie) / 1000)} k tokens</li>
        </ul>
      )}

      {r && !r.rapport.ok && (
        <details open={r.rapport.errors.length <= 4}>
          <summary>Erreurs relevées par le vérificateur ({r.rapport.errors.length})</summary>
          <ul className="erreurs-labo petit">
            {r.rapport.errors.slice(0, 12).map((x, i) => <li key={i}><code>{x.code}</code> {x.message}</li>)}
          </ul>
        </details>
      )}

      {r?.rapport.coverage && r.rapport.coverage.length > 0 && (
        <div className="couverture-labo">
          {r.rapport.coverage.map((c) => (
            <div key={c.goalId} className="petit">
              <span>{c.label}</span>
              <progress max={c.target ?? 1} value={Math.min(c.planned, c.target ?? 1)} />
              <span className={c.ok ? 'ok' : 'ko'}>{c.unit === 'minutes' ? `${Math.round(c.planned / 6) / 10} / ${(c.target ?? 0) / 60} h` : `${c.planned} / ${c.target ?? '—'}`}</span>
            </div>
          ))}
        </div>
      )}

      {r?.planning && <MiniPlanning planning={r.planning} contraintes={contraintes} erreurs={new Set(r.rapport.errors.flatMap((x) => x.eventIds))} />}

      {e.etapes.length > 0 && (
        <details open={e.statut === 'en_cours'}>
          <summary>Ce que Codex a fait ({e.etapes.length} étapes)</summary>
          <ol className="journal-labo" ref={journal}>
            {e.etapes.map((x, i) => (
              <li key={i} className={`genre-${x.genre}`}>
                <span aria-hidden>{ICONES[x.genre]}</span>
                <code>{x.texte}</code>
                {x.genre === 'verify' && x.ok !== undefined && <span className={x.ok ? 'ok' : 'ko'}>{x.ok ? '✓ ok' : `✗ ${x.erreurs} erreur${(x.erreurs ?? 0) > 1 ? 's' : ''}${x.codes?.length ? ` (${x.codes.join(', ')})` : ''}`}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </article>
  );
}

function MiniPlanning({ planning, contraintes, erreurs }: { planning: Planning; contraintes: Contraintes; erreurs: Set<string> }) {
  const jours: string[] = [];
  for (let d = DateTime.fromISO(contraintes.period.start); d <= DateTime.fromISO(contraintes.period.end); d = d.plus({ days: 1 })) jours.push(d.toISODate()!);
  const heure = (iso: string) => DateTime.fromISO(iso, { setZone: true }).setZone('Europe/Paris').toFormat('HH:mm');
  return (
    <details>
      <summary>Le planning obtenu ({planning.events.length} activités)</summary>
      <div className="mini-planning">
        {jours.map((j) => {
          const evs = planning.events.filter((e) => DateTime.fromISO(e.start, { setZone: true }).setZone('Europe/Paris').toISODate() === j).sort((a, b) => a.start.localeCompare(b.start));
          const ferie = contraintes.joursFeries.find((f) => f.date === j);
          return (
            <div key={j} className="mini-jour">
              <strong>{DateTime.fromISO(j).setLocale('fr').toFormat('cccc d')}{ferie ? ' 🎌' : ''}</strong>
              {!evs.length && <span className="muet tres-petit">rien</span>}
              {evs.map((e) => (
                <span key={e.id} className={`mini-evt ${erreurs.has(e.id) ? 'en-erreur' : ''}`} style={{ borderLeftColor: categorie(e.category).couleur }}>
                  {heure(e.start)}–{heure(e.end)} {categorie(e.category).emoji} {e.title}
                </span>
              ))}
            </div>
          );
        })}
      </div>
    </details>
  );
}
