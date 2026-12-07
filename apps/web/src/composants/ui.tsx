import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

export function Bouton({ variante = '', taille = '', charge = false, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: string; taille?: string; charge?: boolean }) {
  return (
    <button type="button" {...props} className={`btn ${variante ? `btn-${variante}` : ''} ${taille ? `btn-${taille}` : ''} ${props.className ?? ''}`} disabled={props.disabled || charge} aria-busy={charge || undefined}>
      {charge && <span className="rond-charge" aria-hidden />}
      {children}
    </button>
  );
}

export function Modale({ titre, onFermer, children, large = false }: { titre: string; onFermer: () => void; children: ReactNode; large?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const precedent = document.activeElement as HTMLElement | null;
    const premier = ref.current?.querySelector<HTMLElement>('textarea, input, button:not([data-fermer]), select');
    premier?.focus();
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFermer();
      if (e.key === 'Tab' && ref.current) {
        const f = [...ref.current.querySelectorAll<HTMLElement>('button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', touche);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', touche);
      document.body.style.overflow = '';
      precedent?.focus();
    };
  }, [onFermer]);
  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <div className={`modale ${large ? 'large' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} ref={ref}>
        <div className="rangee" style={{ marginBottom: 14 }}>
          <h2 id={id} style={{ margin: 0 }}>{titre}</h2>
          <span className="espace" />
          <button type="button" className="btn btn-fantome btn-icone" onClick={onFermer} aria-label="Fermer" data-fermer>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Squelette({ h = 18, l = '100%', style }: { h?: number; l?: number | string; style?: React.CSSProperties }) {
  return <div className="squelette" style={{ height: h, width: l, ...style }} aria-hidden />;
}

export function Alerte({ type = 'info', titre, children, ico }: { type?: 'info' | 'succes' | 'attention' | 'erreur'; titre?: string; children?: ReactNode; ico?: string }) {
  const icones = { info: '💡', succes: '✅', attention: '⚠️', erreur: '😕' };
  return (
    <div className={`alerte alerte-${type}`} role={type === 'erreur' ? 'alert' : undefined}>
      <span className="ico" aria-hidden>{ico ?? icones[type]}</span>
      <div className="pile" style={{ '--g': '4px', flex: 1 } as React.CSSProperties}>
        {titre && <strong>{titre}</strong>}
        {children && <div>{children}</div>}
      </div>
    </div>
  );
}

export function Logo() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="lg-ciel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5b6cf0" /><stop offset="1" stopColor="#3442b0" /></linearGradient>
        <linearGradient id="lg-soleil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffcf5c" /><stop offset="1" stopColor="#ff8a4c" /></linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#lg-ciel)" />
      <circle cx="32" cy="34" r="13" fill="url(#lg-soleil)" />
      <path d="M8 44c8-5 16-5 24 0s16 5 24 0v12H8z" fill="#8fd3e8" opacity=".95" />
      <path d="M8 50c8-4 16-4 24 0s16 4 24 0v6c0 4.4-3.6 8-8 8H16c-4.4 0-8-3.6-8-8z" fill="#ffffff" opacity=".9" />
      <rect x="15" y="12" width="10" height="3" rx="1.5" fill="#fff" opacity=".85" />
      <rect x="39" y="12" width="10" height="3" rx="1.5" fill="#fff" opacity=".85" />
    </svg>
  );
}

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
/** « il y a 3 min », « hier », « le 12 déc. » */
export function dateRelative(iso: string): string {
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return 'à l\'instant';
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  if (s < 172800) return 'hier';
  return `le ${d.getDate()} ${MOIS[d.getMonth()]}`;
}

export function heureRemise(iso: string): string {
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
}
