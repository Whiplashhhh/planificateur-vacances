import { useCallback, useEffect, useState } from 'react';
import { LIMITES } from '@pv/schemas/saisie';
import { del, get, messageErreur, patch, post, put } from '../api.ts';
import { useToast } from '../composants/Toasts.tsx';
import { Markdown } from '../composants/Markdown.tsx';
import { Diff } from '../composants/Diff.tsx';
import { Alerte, Bouton, Modale, Squelette, dateRelative } from '../composants/ui.tsx';
import { DOC_OUTILS, FicheOutil, type Outil } from '../skill/FicheOutil.tsx';
import { EnteteSkill, sansEntete, type Entete } from '../skill/EnteteSkill.tsx';

interface FichierPrincipal { fichier: string; contenu: string }
interface Correction { id: number; fichier: string; cree_le: string; resume: string; auteur: string | null }
interface Version { id: number; fichier: string; cree_le: string; resume: string; active: number; auteur: string | null; contenu: string }
interface Lecon { id: number; titre: string; markdown: string; actif: boolean; texte_origine: string; cree_le: string; planTitre: string | null }

type Selection = { genre: 'principal'; fichier: string } | { genre: 'outil'; fichier: string } | { genre: 'correction'; fichier: string } | { genre: 'nouvelle' } | { genre: 'lecon'; id: number };

const NOMS: Record<string, string> = {
  'SKILL.md': 'Méthode principale',
  'references/regles.md': 'Les règles',
  'references/formats.md': 'Les formats',
  'references/bonnes-pratiques.md': 'Bonnes pratiques',
};
const nomCorrection = (f: string) => f.replace(/^corrections\//, '').replace(/\.md$/, '').replace(/-/g, ' ');

const MODELE = `# Titre de la correction

Décris ici un ajustement concret de la façon de planifier.
Par exemple : « Ne jamais placer de révisions le dimanche matin. »
`;

function Editeur({ initial, onAnnuler, onEnregistrer, avecTitre = false }: { initial: string; onAnnuler: () => void; onEnregistrer: (contenu: string, resume: string, titre?: string) => Promise<void>; avecTitre?: boolean }) {
  const [contenu, setContenu] = useState(initial);
  const [resume, setResume] = useState(avecTitre ? 'Création' : '');
  const [titre, setTitre] = useState('');
  const [charge, setCharge] = useState(false);
  return (
    <form className="pile" style={{ '--g': '12px' } as React.CSSProperties} onSubmit={async (e) => { e.preventDefault(); setCharge(true); await onEnregistrer(contenu, resume, titre); setCharge(false); }}>
      {avecTitre && (
        <label className="champ"><span className="etiquette">Titre de la correction</span>
          <input className="saisie" required minLength={3} maxLength={80} value={titre} onChange={(e) => { setTitre(e.target.value); setContenu((c) => c.replace(/^# .*$/m, `# ${e.target.value || 'Titre de la correction'}`)); }} placeholder="Ex. : Dimanches matin libres" />
        </label>
      )}
      <div className="editeur-cote">
        <label className="champ"><span className="etiquette">Markdown</span>
          <textarea className="zone-texte code" value={contenu} maxLength={LIMITES.fichierSkill} onChange={(e) => setContenu(e.target.value)} spellCheck />
        </label>
        <div className="champ"><span className="etiquette">Aperçu</span><div className="apercu-md"><Markdown source={contenu} /></div></div>
      </div>
      <div className="rangee">
        <input className="saisie" style={{ flex: 1, minWidth: 200 }} required maxLength={200} value={resume} onChange={(e) => setResume(e.target.value)} placeholder="Résumé du changement (ex. : ajout des dimanches libres)" aria-label="Résumé du changement" />
        <Bouton onClick={onAnnuler}>Annuler</Bouton>
        <Bouton type="submit" variante="primaire" charge={charge}>Enregistrer</Bouton>
      </div>
    </form>
  );
}

export function SkillRetours() {
  const toast = useToast();
  const [principal, setPrincipal] = useState<FichierPrincipal[] | null>(null);
  const [outils, setOutils] = useState<Outil[]>([]);
  const [entete, setEntete] = useState<Entete | null>(null);
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [lecons, setLecons] = useState<Lecon[]>([]);
  const [sel, setSel] = useState<Selection>({ genre: 'principal', fichier: 'SKILL.md' });
  const [contenu, setContenu] = useState<{ contenu: string; versionId: number } | null>(null);
  const [mode, setMode] = useState<'lecture' | 'edition' | 'ia' | 'historique'>('lecture');
  const [historique, setHistorique] = useState<Version[]>([]);
  const [demandeIA, setDemandeIA] = useState('');
  const [propositionIA, setPropositionIA] = useState<{ contenu: string; resume: string; avertissement: string | null } | null>(null);
  const [chargeIA, setChargeIA] = useState(false);
  const [aRetirer, setARetirer] = useState(false);

  const charger = useCallback(async () => {
    const s = await get<{ principal: FichierPrincipal[]; corrections: Correction[]; outils: Outil[]; entete: Entete }>('/api/skill');
    setPrincipal(s.principal);
    setOutils(s.outils);
    setEntete(s.entete);
    setCorrections(s.corrections);
    setLecons(await get<Lecon[]>('/api/lecons'));
  }, []);
  useEffect(() => {
    charger().catch((e) => toast(messageErreur(e), 'erreur'));
  }, [charger, toast]);

  useEffect(() => {
    setMode('lecture');
    setPropositionIA(null);
    setDemandeIA('');
    setContenu(null);
    if (sel.genre === 'correction') {
      get<{ contenu: string; versionId: number }>(`/api/skill/correction?f=${encodeURIComponent(sel.fichier)}`).then(setContenu).catch((e) => toast(messageErreur(e), 'erreur'));
    }
  }, [sel, toast]);

  const ouvrirHistorique = async (f: string) => {
    setHistorique(await get<Version[]>(`/api/skill/historique?f=${encodeURIComponent(f)}`));
    setMode('historique');
  };
  const enregistrerCorrection = async (fichier: string | null, texte: string, resume: string, titre?: string, versionBase?: number) => {
    try {
      const r = await put<{ fichier: string }>('/api/skill/correction', fichier ? { fichier, contenu: texte, resume, versionBase } : { titre, contenu: texte, resume });
      toast('Correction enregistrée');
      await charger();
      setSel({ genre: 'correction', fichier: r.fichier });
    } catch (e) {
      toast(messageErreur(e), 'erreur');
    }
  };
  const demanderIA = async (fichier: string | null) => {
    setChargeIA(true);
    try {
      setPropositionIA(await post('/api/skill/ia', { fichier, demande: demandeIA }));
    } catch (e) {
      toast(messageErreur(e), 'erreur');
    } finally {
      setChargeIA(false);
    }
  };

  const lecon = sel.genre === 'lecon' ? lecons.find((l) => l.id === sel.id) : undefined;
  const fichierPrincipal = sel.genre === 'principal' ? principal?.find((f) => f.fichier === sel.fichier) : undefined;
  const outil = sel.genre === 'outil' ? outils.find((o) => o.fichier === sel.fichier) : undefined;

  const panneauIA = (fichier: string | null, actuel: string) => (
    <div className="pile" style={{ '--g': '12px' } as React.CSSProperties}>
      {!propositionIA ? (
        <form className="pile" style={{ '--g': '8px' } as React.CSSProperties} onSubmit={(e) => { e.preventDefault(); void demanderIA(fichier); }}>
          <label htmlFor="demande-ia" className="etiquette">{fichier ? 'Que veux-tu changer dans cette correction ?' : 'Quel comportement veux-tu corriger ?'}</label>
          <textarea id="demande-ia" className="zone-texte" rows={3} maxLength={LIMITES.editionSkill} value={demandeIA} onChange={(e) => setDemandeIA(e.target.value)} placeholder="Ex. : ne jamais placer de sport juste après un repas" />
          <div className="rangee"><Bouton onClick={() => setMode('lecture')}>Annuler</Bouton><Bouton type="submit" variante="primaire" charge={chargeIA} disabled={demandeIA.trim().length < 3}>Proposer une version</Bouton></div>
          {chargeIA && <p className="petit muet">L'IA rédige sa proposition (cela utilise une action IA)…</p>}
        </form>
      ) : (
        <>
          <Alerte type="info" titre="Proposition de l'IA">{propositionIA.resume}</Alerte>
          {propositionIA.avertissement && <Alerte type="attention">{propositionIA.avertissement}</Alerte>}
          <Diff avant={actuel} apres={propositionIA.contenu} />
          <div className="rangee" style={{ justifyContent: 'flex-end' }}>
            <Bouton onClick={() => setPropositionIA(null)}>Annuler</Bouton>
            <Bouton variante="primaire" disabled={!!propositionIA.avertissement} onClick={() => void enregistrerCorrection(fichier, propositionIA.contenu, `IA : ${propositionIA.resume}`.slice(0, 200), propositionIA.contenu.match(/^#\s+(.+)$/m)?.[1] ?? 'Correction', contenu?.versionId)}>Valider ce changement</Bouton>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="conteneur page">
      <h1>Skill &amp; retours</h1>
      <p className="muet" style={{ maxWidth: 760 }}>Ce que l'IA lit avant chaque planning : sa méthode (fixe), les <strong>outils</strong> qu'elle peut lancer, les <strong>corrections</strong> partagées par tout le monde, et <strong>tes leçons</strong> personnelles.</p>
      <div className="mise-en-page-skill">
        <nav className="carte liste-fichiers" aria-label="Fichiers">
          <h2 className="titre-liste">🔒 Méthode de l'IA</h2>
          {!principal && <Squelette h={120} />}
          {principal?.map((f) => (
            <button key={f.fichier} type="button" aria-current={sel.genre === 'principal' && sel.fichier === f.fichier} onClick={() => setSel({ genre: 'principal', fichier: f.fichier })}>
              <span>{NOMS[f.fichier] ?? f.fichier}</span><span className="tres-petit muet">{f.fichier}</span>
            </button>
          ))}
          <h2 className="titre-liste">🧰 Outils de l'IA</h2>
          {outils.map((o) => (
            <button key={o.fichier} type="button" aria-current={sel.genre === 'outil' && sel.fichier === o.fichier} onClick={() => setSel({ genre: 'outil', fichier: o.fichier })}>
              <span>{DOC_OUTILS[o.fichier]?.titre ?? o.fichier}</span><span className="tres-petit muet">{o.fichier}</span>
            </button>
          ))}
          <h2 className="titre-liste">🛠️ Corrections partagées</h2>
          {corrections.map((c) => (
            <button key={c.fichier} type="button" aria-current={sel.genre === 'correction' && sel.fichier === c.fichier} onClick={() => setSel({ genre: 'correction', fichier: c.fichier })}>
              <span className="premiere-maj">{nomCorrection(c.fichier)}</span><span className="tres-petit muet">{c.auteur ?? '—'} · {dateRelative(c.cree_le)}</span>
            </button>
          ))}
          <button type="button" className="ajouter" aria-current={sel.genre === 'nouvelle'} onClick={() => setSel({ genre: 'nouvelle' })}>＋ Nouvelle correction</button>
          <h2 className="titre-liste">🧠 Mes leçons</h2>
          {!lecons.length && <p className="tres-petit muet" style={{ padding: '0 12px' }}>Quand tu refuses un planning, ton retour devient une leçon ici.</p>}
          {lecons.map((l) => (
            <button key={l.id} type="button" aria-current={sel.genre === 'lecon' && sel.id === l.id} onClick={() => setSel({ genre: 'lecon', id: l.id })} className={l.actif ? '' : 'inactive'}>
              <span>{l.titre}</span><span className="tres-petit muet">{l.actif ? 'Active' : 'Désactivée'} · {dateRelative(l.cree_le)}</span>
            </button>
          ))}
        </nav>

        <section className="carte panneau-fichier" aria-live="polite">
          {fichierPrincipal && (
            <>
              <div className="rangee entete-fichier">
                <h2 style={{ margin: 0 }}>{NOMS[fichierPrincipal.fichier]}</h2>
                <span className="badge sans-point">🔒 Lecture seule</span>
              </div>
              <Alerte type="info" ico="🔒">
                La méthode de l'IA ne se modifie que dans le dépôt Git, pour qu'on ne puisse pas détourner l'IA vers d'autres usages.
                Pour changer un comportement, crée une <button type="button" className="lien-bouton" onClick={() => setSel({ genre: 'nouvelle' })}>correction</button>.
              </Alerte>
              {fichierPrincipal.fichier === 'SKILL.md' && entete ? (
                <>
                  <EnteteSkill entete={entete} />
                  <Markdown source={sansEntete(fichierPrincipal.contenu)} />
                </>
              ) : <Markdown source={fichierPrincipal.contenu} />}
            </>
          )}

          {outil && <FicheOutil outil={outil} />}

          {sel.genre === 'nouvelle' && (
            <>
              <h2>Nouvelle correction</h2>
              <p className="muet petit">Une correction ajuste la façon de planifier pour tout le monde (rythme, horaires, pièges à éviter). Elle ne peut pas changer le rôle de l'IA.</p>
              {mode === 'ia' ? panneauIA(null, '') : (
                <>
                  <div className="rangee" style={{ marginBottom: 12 }}><Bouton onClick={() => setMode('ia')}>✨ La faire rédiger par l'IA</Bouton></div>
                  <Editeur initial={MODELE} avecTitre onAnnuler={() => setSel({ genre: 'principal', fichier: 'SKILL.md' })} onEnregistrer={(c, r, t) => enregistrerCorrection(null, c, r, t)} />
                </>
              )}
            </>
          )}

          {sel.genre === 'correction' && (
            !contenu ? <Squelette h={200} /> : (
              <>
                <div className="rangee entete-fichier">
                  <h2 style={{ margin: 0 }} className="premiere-maj">{nomCorrection(sel.fichier)}</h2>
                  <span className="espace" />
                  {mode === 'lecture' && (
                    <>
                      <Bouton taille="petit" onClick={() => setMode('edition')}>✏️ Modifier</Bouton>
                      <Bouton taille="petit" onClick={() => setMode('ia')}>✨ Demander à l'IA</Bouton>
                      <Bouton taille="petit" variante="fantome" onClick={() => void ouvrirHistorique(sel.fichier)}>Historique</Bouton>
                      <Bouton taille="petit" variante="danger" onClick={() => setARetirer(true)}>Retirer</Bouton>
                    </>
                  )}
                </div>
                {mode === 'lecture' && <Markdown source={contenu.contenu} />}
                {mode === 'edition' && <Editeur initial={contenu.contenu} onAnnuler={() => setMode('lecture')} onEnregistrer={(c, r) => enregistrerCorrection(sel.fichier, c, r, undefined, contenu.versionId)} />}
                {mode === 'ia' && panneauIA(sel.fichier, contenu.contenu)}
                {mode === 'historique' && (
                  <div className="pile">
                    <Bouton taille="petit" onClick={() => setMode('lecture')} style={{ alignSelf: 'flex-start' }}>← Retour</Bouton>
                    <ol className="historique">
                      {historique.map((h) => (
                        <li key={h.id} className={h.active ? 'active' : ''}>
                          <div><strong>{h.resume}</strong><div className="tres-petit muet">{h.auteur ?? '—'} · {new Date(h.cree_le).toLocaleString('fr-FR')}</div></div>
                          {h.active ? <span className="badge badge-accepte">Version active</span> : (
                            <Bouton taille="petit" onClick={async () => { try { await post(`/api/skill/versions/${h.id}/restaurer`); toast('Version restaurée'); await charger(); setSel({ ...sel }); } catch (e) { toast(messageErreur(e), 'erreur'); } }}>Restaurer</Bouton>
                          )}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </>
            )
          )}

          {lecon && (
            <>
              <div className="rangee entete-fichier">
                <h2 style={{ margin: 0 }}>{lecon.titre}</h2>
                <span className="espace" />
                <label className="interrupteur">
                  <input type="checkbox" checked={lecon.actif} onChange={async (e) => { await patch(`/api/lecons/${lecon.id}`, { actif: e.target.checked }); await charger(); }} />
                  <span>{lecon.actif ? 'Active' : 'Désactivée'}</span>
                </label>
                {mode === 'lecture' && <Bouton taille="petit" onClick={() => setMode('edition')}>✏️ Modifier</Bouton>}
                <Bouton taille="petit" variante="danger" onClick={() => setARetirer(true)}>Supprimer</Bouton>
              </div>
              {lecon.planTitre && <p className="petit muet">Tirée de « {lecon.planTitre} »</p>}
              {mode === 'edition' ? (
                <Editeur initial={lecon.markdown} onAnnuler={() => setMode('lecture')} onEnregistrer={async (c) => { try { await patch(`/api/lecons/${lecon.id}`, { markdown: c }); toast('Leçon enregistrée'); await charger(); setMode('lecture'); } catch (e) { toast(messageErreur(e), 'erreur'); } }} />
              ) : <Markdown source={lecon.markdown} />}
            </>
          )}
        </section>
      </div>

      {aRetirer && (
        <Modale titre={sel.genre === 'lecon' ? 'Supprimer cette leçon ?' : 'Retirer cette correction ?'} onFermer={() => setARetirer(false)}>
          <p>{sel.genre === 'lecon' ? 'L\'IA ne la lira plus. Tu peux aussi simplement la désactiver.' : 'L\'IA ne la lira plus, pour personne. Son historique est conservé.'}</p>
          <div className="rangee" style={{ justifyContent: 'flex-end' }}>
            <Bouton onClick={() => setARetirer(false)}>Annuler</Bouton>
            <Bouton variante="danger" onClick={async () => {
              try {
                if (sel.genre === 'lecon') await del(`/api/lecons/${sel.id}`);
                else if (sel.genre === 'correction') await del(`/api/skill/correction?f=${encodeURIComponent(sel.fichier)}`);
                setARetirer(false);
                await charger();
                setSel({ genre: 'principal', fichier: 'SKILL.md' });
              } catch (e) {
                toast(messageErreur(e), 'erreur');
              }
            }}>Confirmer</Bouton>
          </div>
        </Modale>
      )}
    </div>
  );
}
