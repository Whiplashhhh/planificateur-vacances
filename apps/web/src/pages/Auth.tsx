import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { messageErreur, post } from '../api.ts';
import { useSession } from '../session.tsx';
import { Bouton, Logo } from '../composants/ui.tsx';

function Cadre({ titre, sousTitre, children }: { titre: string; sousTitre: string; children: React.ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-visuel" aria-hidden>
        <div className="auth-soleil" />
        <div className="auth-vagues" />
        <p className="auth-slogan">Tes vacances, bien organisées.<br />Sans y passer tes vacances.</p>
      </div>
      <main className="auth-panneau" id="contenu">
        <div className="auth-carte">
          <div className="logo" style={{ marginBottom: 22 }}><Logo /><span>Planificateur de vacances</span></div>
          <h1>{titre}</h1>
          <p className="muet">{sousTitre}</p>
          {children}
        </div>
      </main>
    </div>
  );
}

export function Connexion() {
  const { rafraichir } = useSession();
  const nav = useNavigate();
  const [identifiant, setIdentifiant] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [erreur, setErreur] = useState('');
  const [charge, setCharge] = useState(false);
  const envoyer = async (e: FormEvent) => {
    e.preventDefault();
    setCharge(true);
    setErreur('');
    try {
      await post('/api/auth/connexion', { identifiant, motDePasse });
      await rafraichir();
      nav('/');
    } catch (err) {
      setErreur(messageErreur(err));
    } finally {
      setCharge(false);
    }
  };
  return (
    <Cadre titre="Bon retour 👋" sousTitre="Connecte-toi pour retrouver tes plannings.">
      <form className="pile" style={{ '--g': '16px' } as React.CSSProperties} onSubmit={envoyer}>
        <div className="champ">
          <label htmlFor="identifiant">Identifiant</label>
          <input id="identifiant" className="saisie" autoComplete="username" value={identifiant} onChange={(e) => setIdentifiant(e.target.value)} required autoFocus />
        </div>
        <div className="champ">
          <label htmlFor="mdp">Mot de passe</label>
          <input id="mdp" className="saisie" type="password" autoComplete="current-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} required />
        </div>
        {erreur && <p className="erreur-champ" role="alert">{erreur}</p>}
        <Bouton type="submit" variante="primaire" taille="grand" charge={charge}>Se connecter</Bouton>
        <p className="petit muet centre">Pas encore de compte ? <Link to="/inscription">J'ai un code d'invitation</Link></p>
      </form>
    </Cadre>
  );
}

export function forceMotDePasse(m: string): { score: number; texte: string; couleur: string } {
  let s = 0;
  if (m.length >= 10) s++;
  if (m.length >= 14) s++;
  s += [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(m)).length - 1;
  s = Math.max(0, Math.min(4, s));
  if (m.length < 10) s = Math.min(s, 1);
  return [
    { score: 0, texte: 'Trop court', couleur: 'var(--danger)' },
    { score: 1, texte: 'Faible', couleur: 'var(--danger)' },
    { score: 2, texte: 'Moyen', couleur: 'var(--alerte)' },
    { score: 3, texte: 'Bon', couleur: 'var(--succes)' },
    { score: 4, texte: 'Excellent', couleur: 'var(--succes)' },
  ][s];
}

export function Inscription() {
  const { rafraichir } = useSession();
  const nav = useNavigate();
  const [f, setF] = useState({ code: '', pseudo: '', identifiant: '', motDePasse: '' });
  const [erreur, setErreur] = useState('');
  const [charge, setCharge] = useState(false);
  const force = forceMotDePasse(f.motDePasse);
  const maj = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const envoyer = async (e: FormEvent) => {
    e.preventDefault();
    setCharge(true);
    setErreur('');
    try {
      await post('/api/auth/inscription', f);
      await rafraichir();
      nav('/');
    } catch (err) {
      setErreur(messageErreur(err));
    } finally {
      setCharge(false);
    }
  };
  return (
    <Cadre titre="Bienvenue ✨" sousTitre="Crée ton compte avec le code d'invitation que tu as reçu.">
      <form className="pile" style={{ '--g': '16px' } as React.CSSProperties} onSubmit={envoyer}>
        <div className="champ">
          <label htmlFor="code">Code d'invitation</label>
          <input id="code" className="saisie" value={f.code} onChange={maj('code')} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" autoComplete="off" spellCheck={false} required autoFocus style={{ fontFamily: 'ui-monospace, monospace', letterSpacing: '0.04em' }} />
        </div>
        <div className="champ">
          <label htmlFor="pseudo">Prénom ou pseudo</label>
          <input id="pseudo" className="saisie" value={f.pseudo} onChange={maj('pseudo')} autoComplete="given-name" maxLength={40} required />
        </div>
        <div className="champ">
          <label htmlFor="ident">Identifiant de connexion</label>
          <input id="ident" className="saisie" value={f.identifiant} onChange={maj('identifiant')} autoComplete="username" pattern="[A-Za-z0-9._\-]{3,32}" title="3 à 32 caractères : lettres, chiffres, point, tiret" required />
          <span className="aide">Lettres, chiffres, point ou tiret.</span>
        </div>
        <div className="champ">
          <label htmlFor="mdp2">Mot de passe</label>
          <input id="mdp2" className="saisie" type="password" value={f.motDePasse} onChange={maj('motDePasse')} autoComplete="new-password" required aria-describedby="force" />
          <div className="force" aria-hidden><div style={{ width: `${(force.score + 1) * 20}%`, background: force.couleur }} /></div>
          <span id="force" className="aide">{f.motDePasse ? `Robustesse : ${force.texte}. ` : ''}10 caractères minimum, en mélangeant majuscules, minuscules, chiffres ou symboles.</span>
        </div>
        {erreur && <p className="erreur-champ" role="alert">{erreur}</p>}
        <Bouton type="submit" variante="primaire" taille="grand" charge={charge}>Créer mon compte</Bouton>
        <p className="petit muet centre">Déjà un compte ? <Link to="/connexion">Se connecter</Link></p>
      </form>
    </Cadre>
  );
}
