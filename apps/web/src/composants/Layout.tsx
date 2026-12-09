import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useSession } from '../session.tsx';
import { Bouton, Logo, Modale, heureRemise } from './ui.tsx';
import { messageErreur, post } from '../api.ts';
import { useToast } from './Toasts.tsx';
import { forceMotDePasse } from '../pages/Auth.tsx';
import { useCommandeSecrete } from '../skill/commandeSecrete.ts';

export function Layout() {
  const { moi, deconnecter, rafraichir } = useSession();
  const [menu, setMenu] = useState(false);
  const [mdp, setMdp] = useState(false);
  const refMenu = useRef<HTMLDivElement>(null);
  const loc = useLocation();
  const u = moi?.utilisateur;
  const q = moi?.quota;
  const appuiLogo = useCommandeSecrete();

  useEffect(() => {
    setMenu(false);
    void rafraichir();
  }, [loc.pathname, rafraichir]);
  useEffect(() => {
    if (!menu) return;
    const clic = (e: MouseEvent) => !refMenu.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('mousedown', clic);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', clic);
      document.removeEventListener('keydown', esc);
    };
  }, [menu]);

  return (
    <>
      <a href="#contenu" className="lien-evitement">Aller au contenu</a>
      <header className="entete">
        <div className="conteneur">
          <Link to="/" className="logo" onClick={appuiLogo}><Logo /><span>Planificateur de vacances</span></Link>
          <nav className="nav" aria-label="Navigation principale">
            <NavLink to="/" end>Mes plannings</NavLink>
            <NavLink to="/skill">Skill &amp; retours</NavLink>
            {u?.role === 'admin' && <NavLink to="/admin">Admin</NavLink>}
          </nav>
          <span className="espace" />
          {q && (
            <span className={`quota-pastille ${q.restants <= 3 ? 'bas' : ''}`} title={`Remise à zéro à ${heureRemise(q.remiseAZero)} (minuit, heure de Paris)`}>
              {q.restants} action{q.restants > 1 ? 's' : ''} IA restante{q.restants > 1 ? 's' : ''} aujourd'hui
            </span>
          )}
          {u && (
            <div className="menu-utilisateur" ref={refMenu}>
              <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu" aria-label={`Menu de ${u.pseudo}`}>
                <span className="avatar" aria-hidden>{u.pseudo.charAt(0).toUpperCase()}</span>
              </button>
              {menu && (
                <div className="menu-deroulant" role="menu">
                  <div style={{ padding: '8px 12px' }}>
                    <strong>{u.pseudo}</strong>
                    <div className="tres-petit muet">@{u.identifiant}{u.role === 'admin' ? ' · admin' : ''}</div>
                    {q && <div className="tres-petit muet" style={{ marginTop: 4 }}>{q.restants}/{q.limite} actions IA aujourd'hui</div>}
                  </div>
                  <div className="separateur" />
                  <button role="menuitem" type="button" onClick={() => { setMenu(false); setMdp(true); }}>Changer mon mot de passe</button>
                  <button role="menuitem" type="button" onClick={() => void deconnecter()}>Se déconnecter</button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>
      {mdp && <ChangerMotDePasse onFermer={() => setMdp(false)} />}
      <main id="contenu" tabIndex={-1}>
        <Outlet />
      </main>
      <nav className="nav-mobile" aria-label="Navigation">
        <NavLink to="/" end><span aria-hidden>🗓️</span>Plannings</NavLink>
        <NavLink to="/nouveau"><span aria-hidden>➕</span>Nouveau</NavLink>
        <NavLink to="/skill"><span aria-hidden>🧠</span>Skill</NavLink>
        {u?.role === 'admin' && <NavLink to="/admin"><span aria-hidden>⚙️</span>Admin</NavLink>}
      </nav>
    </>
  );
}

function ChangerMotDePasse({ onFermer }: { onFermer: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ actuel: '', nouveau: '' });
  const [erreur, setErreur] = useState('');
  const force = forceMotDePasse(f.nouveau);
  return (
    <Modale titre="Changer mon mot de passe" onFermer={onFermer}>
      <form className="pile" onSubmit={async (e) => {
        e.preventDefault();
        try {
          await post('/api/auth/mot-de-passe', f);
          toast('Mot de passe modifié');
          onFermer();
        } catch (err) {
          setErreur(messageErreur(err));
        }
      }}>
        <label className="champ"><span className="etiquette">Mot de passe actuel</span><input type="password" className="saisie" autoComplete="current-password" required value={f.actuel} onChange={(e) => setF({ ...f, actuel: e.target.value })} /></label>
        <label className="champ"><span className="etiquette">Nouveau mot de passe</span><input type="password" className="saisie" autoComplete="new-password" required value={f.nouveau} onChange={(e) => setF({ ...f, nouveau: e.target.value })} />
          <div className="force" aria-hidden><div style={{ width: `${(force.score + 1) * 20}%`, background: force.couleur }} /></div>
          <span className="aide">{f.nouveau ? `Robustesse : ${force.texte}. ` : ''}10 caractères minimum, avec au moins 3 types de caractères.</span>
        </label>
        {erreur && <p className="erreur-champ" role="alert">{erreur}</p>}
        <div className="rangee" style={{ justifyContent: 'flex-end' }}><Bouton onClick={onFermer}>Annuler</Bouton><Bouton type="submit" variante="primaire">Enregistrer</Bouton></div>
      </form>
    </Modale>
  );
}
