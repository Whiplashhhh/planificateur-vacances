import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

interface Toast { id: number; texte: string; type: 'info' | 'erreur' }
const Ctx = createContext<(texte: string, type?: Toast['type']) => void>(() => undefined);

export function ToastsProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const ajouter = useCallback((texte: string, type: Toast['type'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, texte, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'erreur' ? 7000 : 3800);
  }, []);
  return (
    <Ctx.Provider value={ajouter}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            <span aria-hidden>{t.type === 'erreur' ? '⚠️' : '✓'}</span>
            {t.texte}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
