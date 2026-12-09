import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import '@fontsource-variable/inter';
import './styles/base.css';
import './styles/composants.css';
import './styles/pages.css';
import { SessionProvider, useSession } from './session.tsx';
import { ToastsProvider } from './composants/Toasts.tsx';
import { Layout } from './composants/Layout.tsx';
import { Connexion, Inscription } from './pages/Auth.tsx';
import { Accueil } from './pages/Accueil.tsx';
import { NouveauPlan } from './pages/NouveauPlan.tsx';
import { Logo, Squelette } from './composants/ui.tsx';

// Pages lourdes (calendrier, Markdown, graphiques) chargées à la demande.
const PagePlan = lazy(() => import('./plan/PagePlan.tsx').then((m) => ({ default: m.PagePlan })));
const SkillRetours = lazy(() => import('./pages/SkillRetours.tsx').then((m) => ({ default: m.SkillRetours })));
const EnversDuDecor = lazy(() => import('./pages/EnversDuDecor.tsx').then((m) => ({ default: m.EnversDuDecor })));
const Labo = lazy(() => import('./pages/Labo.tsx').then((m) => ({ default: m.Labo })));
const Admin = lazy(() => import('./pages/Admin.tsx').then((m) => ({ default: m.Admin })));

function Chargement() {
  return <div className="conteneur page pile" aria-label="Chargement"><Squelette h={34} l="45%" /><Squelette h={12} /><Squelette h={280} /></div>;
}
const Paresseux = ({ children }: { children: React.ReactNode }) => <Suspense fallback={<Chargement />}>{children}</Suspense>;

function Protege({ children, admin = false }: { children: React.ReactNode; admin?: boolean }) {
  const { moi, chargement } = useSession();
  const loc = useLocation();
  if (chargement) return <div className="ecran-chargement" aria-label="Chargement"><Logo /></div>;
  if (!moi?.utilisateur) return <Navigate to="/connexion" replace state={{ depuis: loc.pathname }} />;
  if (admin && moi.utilisateur.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function Public({ children }: { children: React.ReactNode }) {
  const { moi, chargement } = useSession();
  if (chargement) return null;
  return moi?.utilisateur ? <Navigate to="/" replace /> : <>{children}</>;
}

function Introuvable() {
  return (
    <div className="conteneur page etat-vide">
      <div className="illustration">🏝️</div>
      <h1>Cette page s'est perdue en vacances</h1>
      <a className="btn btn-primaire" href="/">Retour à l'accueil</a>
    </div>
  );
}

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <ToastsProvider>
          <Routes>
            <Route path="/connexion" element={<Public><Connexion /></Public>} />
            <Route path="/inscription" element={<Public><Inscription /></Public>} />
            <Route element={<Protege><Layout /></Protege>}>
              <Route index element={<Accueil />} />
              <Route path="nouveau" element={<NouveauPlan />} />
              <Route path="plans/:id" element={<Paresseux><PagePlan /></Paresseux>} />
              <Route path="skill" element={<Paresseux><SkillRetours /></Paresseux>} />
              <Route path="envers-du-decor" element={<Paresseux><EnversDuDecor /></Paresseux>} />
              <Route path="envers-du-decor/labo" element={<Paresseux><Labo /></Paresseux>} />
              <Route path="admin" element={<Protege admin><Paresseux><Admin /></Paresseux></Protege>} />
              <Route path="*" element={<Introuvable />} />
            </Route>
          </Routes>
        </ToastsProvider>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
}
