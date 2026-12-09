/**
 * Fiche d'un outil (script) du skill : ce que l'IA peut exécuter, quand, avec quoi en entrée et en sortie,
 * et la liste de ce qu'il contrôle. Le code du script est montré tel qu'il est déployé.
 */
import { useState } from 'react';
import { CODES_SORTIE, CONTROLES, FAMILLES, type FamilleControle } from '@pv/verificateur/catalogue';

export interface Outil { fichier: string; contenu: string }

interface DocOutil {
  titre: string;
  role: string;
  commandes: { commande: string; etapes: string; effet: string }[];
  entrees: string[];
  exemple: string;
}

export const DOC_OUTILS: Record<string, DocOutil> = {
  'scripts/verify': {
    titre: 'Le vérificateur',
    role: 'Contrôle de façon déterministe que les règles (contraintes.json) sont bien formées et que le planning (planning.json) les respecte toutes. C\'est le même code que celui du serveur, qui revérifie tout de son côté : l\'IA s\'en sert pour se corriger avant de rendre sa copie.',
    commandes: [
      { commande: 'scripts/verify --contraintes contraintes.json', etapes: 'formalisation', effet: 'Vérifie seulement les règles : types connus, paramètres valides, identifiants uniques.' },
      { commande: 'scripts/verify --planning planning.json --contraintes contraintes.json', etapes: 'generation, relance', effet: 'Vérifie le planning contre toutes les règles, puis ajoute des conseils.' },
      { commande: 'scripts/verify --help', etapes: '—', effet: 'Affiche l\'usage.' },
    ],
    entrees: ['contraintes.json : les règles validées par l\'utilisateur', 'planning.json : le planning à vérifier (facultatif)'],
    exemple: `{
  "ok": false,
  "checkedRules": 23,
  "errors": [
    { "ruleId": "r-11", "code": "MAX_JOUR_DEPASSE",
      "message": "Le lundi 21/12, 5 h de révisions : c'est plus que le maximum de 4 h par jour. Retire 1 h ou déplace-les sur un jour plus léger.",
      "eventIds": ["evt-003", "evt-004"] }
  ],
  "warnings": [],
  "coverage": [
    { "goalId": "goal-revisions", "label": "Révisions", "planned": 1260, "target": 1200,
      "unit": "minutes", "echeance": null, "ok": true }
  ]
}`,
  },
};

const ORDRE: FamilleControle[] = ['fichier', 'structure', 'regle', 'conseil'];

export function FicheOutil({ outil }: { outil: Outil }) {
  const doc = DOC_OUTILS[outil.fichier];
  const [famille, setFamille] = useState<FamilleControle>('regle');
  return (
    <div className="fiche-outil pile">
      <div className="rangee entete-fichier">
        <h2 style={{ margin: 0 }}>{doc?.titre ?? outil.fichier}</h2>
        <code className="chemin-outil">{outil.fichier}</code>
        <span className="espace" />
        <span className="badge sans-point">🔒 Lecture seule</span>
        <span className="badge sans-point badge-accepte">▶ Exécutable par l'IA</span>
      </div>
      {doc ? (
        <>
          <p>{doc.role}</p>

          <h3>Commandes</h3>
          <div className="tableau-defilant">
            <table className="tableau">
              <thead><tr><th>Commande</th><th>Étapes</th><th>Effet</th></tr></thead>
              <tbody>
                {doc.commandes.map((c) => (
                  <tr key={c.commande}><td><code>{c.commande}</code></td><td className="petit">{c.etapes}</td><td className="petit">{c.effet}</td></tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grille-2">
            <div>
              <h3>Entrées</h3>
              <ul className="petit">{doc.entrees.map((e) => <li key={e}>{e}</li>)}</ul>
            </div>
            <div>
              <h3>Codes de sortie</h3>
              <ul className="petit liste-codes-sortie">
                {CODES_SORTIE.map((c) => <li key={c.code}><code>{c.code}</code> {c.sens}</li>)}
              </ul>
            </div>
          </div>

          <h3>Ce qu'il contrôle <span className="muet petit">({CONTROLES.length} contrôles)</span></h3>
          <div className="onglets-familles" role="tablist">
            {ORDRE.map((f) => (
              <button key={f} type="button" role="tab" aria-selected={famille === f} onClick={() => setFamille(f)}>
                {FAMILLES[f].titre} <span className="compte">{CONTROLES.filter((c) => c.famille === f).length}</span>
              </button>
            ))}
          </div>
          <p className="petit muet">{FAMILLES[famille].texte}</p>
          <ul className="liste-controles">
            {CONTROLES.filter((c) => c.famille === famille).map((c) => (
              <li key={c.code}>
                <code>{c.code}</code>
                {c.regle && <span className="type-regle">{c.regle}</span>}
                <span className={`gravite ${c.bloquant ? 'bloquant' : ''}`}>{c.bloquant ? 'bloquant' : 'avertissement'}</span>
                <span className="petit">{c.explication}</span>
              </li>
            ))}
          </ul>

          <h3>Exemple de rapport (sortie standard)</h3>
          <pre className="bloc-code">{doc.exemple}</pre>
        </>
      ) : (
        <p className="muet">Outil sans fiche descriptive : voici son code.</p>
      )}

      <h3>Code du script</h3>
      <pre className="bloc-code">{outil.contenu}</pre>
      <p className="tres-petit muet">Copié en lecture seule (droits 555) dans chaque dossier de travail ; il délègue à <code>verify.mjs</code>, le vérificateur partagé, installé dans l'image du runner.</p>
    </div>
  );
}
