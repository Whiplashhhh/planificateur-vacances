import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { get, post } from './api.ts';
import type { Moi } from './types.ts';

interface ContexteSession {
  moi: Moi | null;
  chargement: boolean;
  rafraichir: () => Promise<void>;
  deconnecter: () => Promise<void>;
}

const Ctx = createContext<ContexteSession>(null!);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [moi, setMoi] = useState<Moi | null>(null);
  const [chargement, setChargement] = useState(true);
  const rafraichir = useCallback(async () => {
    try {
      setMoi(await get<Moi>('/api/auth/moi'));
    } catch {
      setMoi({ utilisateur: null });
    } finally {
      setChargement(false);
    }
  }, []);
  const deconnecter = useCallback(async () => {
    await post('/api/auth/deconnexion').catch(() => undefined);
    setMoi({ utilisateur: null });
  }, []);
  useEffect(() => {
    void rafraichir();
    const surDeconnexion = () => setMoi({ utilisateur: null });
    window.addEventListener('pv:deconnecte', surDeconnexion);
    return () => window.removeEventListener('pv:deconnecte', surDeconnexion);
  }, [rafraichir]);
  return <Ctx.Provider value={{ moi, chargement, rafraichir, deconnecter }}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx);
