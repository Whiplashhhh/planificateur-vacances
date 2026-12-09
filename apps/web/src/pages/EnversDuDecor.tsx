/**
 * Page cachée : le skill expliqué partie par partie (à quoi sert chaque bout, ce qui se passe si on
 * l'enlève, et quel garde-fou prend le relais ailleurs dans l'appli). Les extraits sont lus en direct
 * dans le SKILL.md déployé : si une partie disparaît du skill, la page le signale.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CONTROLES } from '@pv/verificateur/catalogue';
import { get, messageErreur } from '../api.ts';
import { Alerte, Squelette } from '../composants/ui.tsx';
import { accesAutorise } from '../skill/commandeSecrete.ts';
import type { Outil } from '../skill/FicheOutil.tsx';
import { PARTIES, LIGNES_VERIFY, type Impact, type Partie, type Sources } from '../skill/explications.ts';

interface DonneesSkill { principal: { fichier: string; contenu: string }[]; outils: Outil[] }

const IMPACTS: Record<Impact, { libelle: string; ico: string }> = {
  bloquant: { libelle: 'Casse le fonctionnement', ico: '⛔' },
  securite: { libelle: 'Affaiblit la sécurité', ico: '🛡️' },
  qualite: { libelle: 'Plannings moins bons', ico: '📉' },
  cosmetique: { libelle: 'Effet mineur', ico: '🎨' },
  aucun: { libelle: 'Aucun effet sur l\'IA', ico: '∅' },
};

/** Regroupe les lignes du script : une ligne reconnue ouvre un groupe, les suivantes (if, fi, done…) s'y rattachent. */
function groupesExpliques(source: string) {
  const groupes: { lignes: string[]; ex?: (typeof LIGNES_VERIFY)[number] }[] = [];
  for (const l of source.replace(/\n$/, '').split('\n')) {
    const ex = LIGNES_VERIFY.find((x) => x.motif.test(l.trim()));
    const dernier = groupes[groupes.length - 1];
    if (dernier && (!ex || ex === dernier.ex)) dernier.lignes.push(l);
    else groupes.push({ lignes: [l], ex });
  }
  return groupes;
}

const tokens = (t: string) => Math.round(t.length / 4);

export function EnversDuDecor() {
  const [donnees, setDonnees] = useState<DonneesSkill | null>(null);
  const [erreur, setErreur] = useState('');
  const autorise = accesAutorise();

  useEffect(() => {
    if (autorise) get<DonneesSkill>('/api/skill').then(setDonnees).catch((e) => setErreur(messageErreur(e)));
  }, [autorise]);

  const sources = useMemo<Sources | null>(() => {
    if (!donnees) return null;
    const fichiers = Object.fromEntries(donnees.principal.map((f) => [f.fichier, f.contenu]));
    const skill = fichiers['SKILL.md'] ?? '';
    return { skill, corps: skill.replace(/^---\n[\s\S]*?\n---\n?/, ''), fichiers, outils: Object.fromEntries(donnees.outils.map((o) => [o.fichier, o.contenu])) };
  }, [donnees]);

  if (!autorise) {
    return (
      <div className="conteneur page etat-vide">
        <div className="illustration">🏝️</div>
        <h1>Cette page s'est perdue en vacances</h1>
        <a className="btn btn-primaire" href="/">Retour à l'accueil</a>
      </div>
    );
  }

  const verify = sources?.outils['scripts/verify'];
  const toutes = PARTIES.flatMap((g) => g.parties);

  return (
    <div className="conteneur page envers">
      <p className="surtitre">🔦 Envers du décor</p>
      <h1>Le skill, pièce par pièce</h1>
      <p className="muet chapo">
        Tout ce que lit l'IA avant de planifier, démonté : à quoi sert chaque partie, ce qui se passerait si on l'enlevait, et ce qui,
        ailleurs dans l'appli, rattrape les dégâts. Les extraits sont lus en direct dans le skill déployé.
      </p>
      {erreur && <Alerte type="erreur">{erreur}</Alerte>}
      <Link to="/envers-du-decor/labo" className="carte bandeau-labo">
        <span className="ico-labo" aria-hidden>🧪</span>
        <span><strong>Le labo : la preuve en direct</strong><br /><span className="petit muet">Retire une partie du skill, lance l'IA sur un mini-scénario de 4 jours et compare avec le skill complet.</span></span>
        <span aria-hidden>→</span>
      </Link>

      <div className="envers-grille">
        <nav className="carte sommaire-envers" aria-label="Sommaire">
          <a href="#couches">Les couches</a>
          {PARTIES.map((g) => (
            <div key={g.groupe}>
              <span className="titre-liste">{g.groupe}</span>
              {g.parties.map((p) => <a key={p.id} href={`#${p.id}`}>{p.titre}</a>)}
            </div>
          ))}
          <span className="titre-liste">Les outils</span>
          <a href="#outil-verify">scripts/verify</a>
          <a href="#outil-controles">Ce qu'il contrôle</a>
          <span className="titre-liste">Synthèse</span>
          <a href="#hors-skill">Ce qui n'est pas dans le skill</a>
          <a href="#tableau">Si on enlève…</a>
        </nav>

        <div className="pile envers-contenu" style={{ '--g': '22px' } as React.CSSProperties}>
          <section id="couches" className="carte partie">
            <h2>Les couches : qui est lu, et quand</h2>
            <p>Un skill est conçu pour la <strong>divulgation progressive</strong> : l'IA ne charge que ce dont elle a besoin. Ici, quatre couches, de la plus légère à la plus riche :</p>
            {!sources ? <Squelette h={200} /> : (
              <ol className="couches">
                <li><span className="num">1</span><div><strong>Toujours</strong> · name + description<div className="petit muet">≈ {tokens(sources.skill.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '')} tokens, dans la liste des skills de Codex</div></div></li>
                <li><span className="num">2</span><div><strong>À l'activation</strong> · le corps du SKILL.md<div className="petit muet">≈ {tokens(sources.corps)} tokens, {sources.corps.split('\n').length} lignes (recommandé : moins de 5 000 tokens et de 500 lignes)</div></div></li>
                <li><span className="num">3</span><div><strong>À la demande</strong> · references/*.md, lus ; scripts/verify, exécuté (jamais lu)<div className="petit muet">≈ {tokens(Object.entries(sources.fichiers).filter(([f]) => f.startsWith('references/')).map(([, c]) => c).join(''))} tokens si tout est ouvert</div></div></li>
                <li><span className="num">4</span><div><strong>Ajouté par l'appli</strong> · corrections/*.md (partagées) et lecons/*.md (personnelles)<div className="petit muet">Modifiables depuis l'appli, mais subordonnées au SKILL.md</div></div></li>
              </ol>
            )}
          </section>

          {PARTIES.map((g) => (
            <div key={g.groupe} className="pile" style={{ '--g': '14px' } as React.CSSProperties}>
              <div className="entete-groupe"><h2>{g.groupe}</h2><p className="muet petit">{g.intro}</p></div>
              {g.parties.map((p) => <CartePartie key={p.id} p={p} sources={sources} />)}
            </div>
          ))}

          <div className="entete-groupe"><h2>Les outils</h2><p className="muet petit">Ce que l'IA peut exécuter. Un seul outil, volontairement.</p></div>
          <section id="outil-verify" className="carte partie">
            <div className="rangee"><h3>scripts/verify, bloc par bloc</h3><span className="espace" /><Pastille impact="bloquant" /></div>
            <p>Un petit script shell qui délègue au vérificateur partagé (<code>verify.mjs</code>), le même code que celui qui revérifie côté serveur.</p>
            {!verify ? <Squelette h={180} /> : (
              <ol className="code-explique">
                {groupesExpliques(verify).map((g, i) => (
                  <li key={i}>
                    <pre className="bloc-code">{g.lignes.join('\n')}</pre>
                    {g.ex && <div className="note-ligne"><span>{g.ex.texte}</span><span className="sans-lui">Sans : {g.ex.sansLui}</span></div>}
                  </li>
                ))}
              </ol>
            )}
            <div className="bloc-sans-lui">
              <h4>Et si on enlève tout le script ?</h4>
              <p>L'IA ne peut plus se vérifier. Le SKILL.md lui interdit de conclure sans passage réussi. <strong>Constaté dans le labo</strong> : elle écrit un planning pourtant correct, puis le déclare « impossible ». Sans skill ni outil, c'est pire : aucun planning, mais une réponse « c'est planifié ». Le serveur le revérifie de toute façon, trouve les erreurs et relance jusqu'à 3 fois. Résultat : plus lent, plus coûteux en quota, beaucoup plus d'échecs, mais <strong>jamais de planning faux affiché comme valide</strong>.</p>
              <h4>Pourquoi l'IA ne peut pas tricher avec</h4>
              <p>Le script est copié avec les droits 555 (lecture et exécution seulement), le vrai vérificateur est dans l'image du runner, en lecture seule. Et surtout, le serveur ne croit jamais l'IA sur parole : il relance son propre vérificateur sur le planning.json rendu.</p>
            </div>
          </section>

          <section id="outil-controles" className="carte partie">
            <h3>Ce que le vérificateur contrôle</h3>
            <p>{CONTROLES.length} contrôles, en quatre passes : lecture des fichiers, structure (JSON Schema, identifiants, fuseau horaire), un contrôle par type de règle, puis des conseils non bloquants. La liste complète, avec les codes, est dans l'onglet <Link to="/skill">Skill &amp; retours → Outils de l'IA</Link>.</p>
            <div className="chiffres">
              {(['fichier', 'structure', 'regle', 'conseil'] as const).map((f) => (
                <div key={f}><strong>{CONTROLES.filter((c) => c.famille === f).length}</strong><span>{{ fichier: 'lecture', structure: 'structure', regle: 'règles', conseil: 'conseils' }[f]}</span></div>
              ))}
            </div>
            <p className="petit muet">Si on retire un contrôle de règle, la règle s'affiche encore dans le récapitulatif mais n'est plus garantie. Un test automatique vérifie que chaque type de règle a au moins un contrôle.</p>
          </section>

          <section id="hors-skill" className="carte partie">
            <h2>Ce qui n'est pas dans le skill (mais compte autant)</h2>
            <p>Le skill dit à l'IA <em>comment</em> bien faire. Ce qui garantit qu'elle ne peut pas mal faire est ailleurs :</p>
            <ul className="liste-hors-skill">
              <li><strong>Le prompt d'appel</strong> : quelques lignes, l'étape et le chemin du skill. Le texte utilisateur n'y est jamais.</li>
              <li><strong>--output-schema</strong> : un JSON Schema strict par étape pour le message final. L'IA ne peut pas répondre autre chose.</li>
              <li><strong>AGENTS.md</strong> du dossier de travail : rappelle de ne jamais en sortir.</li>
              <li><strong>Le conteneur runner</strong> : lecture seule, aucune capacité Linux, utilisateur non root, aucune base ni secret de l'appli, Internet uniquement vers OpenAI via un proxy.</li>
              <li><strong>Le serveur</strong> : revérifie chaque planning, impose période et jours fériés, filtre les assouplissements, relance au plus 3 fois.</li>
              <li><strong>Les quotas</strong> : 20 actions IA par compte et par jour, 50 au total, 2 générations simultanées.</li>
            </ul>
          </section>

          <section id="tableau" className="carte partie">
            <h2>Si on enlève…</h2>
            <div className="tableau-defilant">
              <table className="tableau dense">
                <thead><tr><th>Partie</th><th>Effet</th><th>Rattrapé par</th></tr></thead>
                <tbody>
                  {toutes.map((p) => (
                    <tr key={p.id}><td><a href={`#${p.id}`}>{p.titre}</a></td><td><Pastille impact={p.impact} /></td><td className="petit muet">{p.rattrape ?? '—'}</td></tr>
                  ))}
                  <tr><td><a href="#outil-verify">scripts/verify</a></td><td><Pastille impact="bloquant" /></td><td className="petit muet">La revérification par le serveur</td></tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function Pastille({ impact }: { impact: Impact }) {
  return <span className={`pastille-impact impact-${impact}`}>{IMPACTS[impact].ico} {IMPACTS[impact].libelle}</span>;
}

function CartePartie({ p, sources }: { p: Partie; sources: Sources | null }) {
  const extrait = sources ? p.extrait(sources) : null;
  return (
    <section id={p.id} className="carte partie">
      <div className="rangee">
        <h3>{p.titre}</h3>
        <span className="espace" />
        <Pastille impact={p.impact} />
      </div>
      <p className="tres-petit muet">{p.ou}</p>
      <p>{p.role}</p>
      <div className="grille-partie">
        <div>
          <h4>✅ Ce que ça permet</h4>
          <ul>{p.permet.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
        <div className="bloc-sans-lui">
          <h4>✂️ Si on l'enlève</h4>
          <p>{p.sansLui}</p>
          {p.filet && <p className="filet"><strong>Filet de sécurité :</strong> {p.filet}</p>}
        </div>
      </div>
      {p.constate && <p className="constate">🔬 {p.constate}</p>}
      <details className="extrait">
        <summary>Voir le texte exact lu par l'IA</summary>
        {!sources ? <Squelette h={80} /> : extrait ? <pre className="bloc-code">{extrait}</pre> : <Alerte type="attention">Cette partie est introuvable dans le skill déployé : elle a été retirée ou renommée.</Alerte>}
      </details>
    </section>
  );
}
