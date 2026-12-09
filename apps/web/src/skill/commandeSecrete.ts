/**
 * Accès discret à la page « envers du décor » (explication du skill).
 * Le mot à taper n'est pas dans le code : seule son empreinte SHA-256 l'est.
 * Sur mobile (sans clavier hors des champs), 7 appuis rapides sur le logo font la même chose.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';

const EMPREINTE = '7edbcfb09b9d3389b004e65a97e6767cba0254d5488b5b8fb4b06b9832aa40b8';
const LONGUEUR = 9;
export const CLE_ACCES = 'pv-envers';
export const CHEMIN = '/envers-du-decor';

async function empreinte(texte: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texte));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function accesAutorise(): boolean {
  return sessionStorage.getItem(CLE_ACCES) === '1';
}

export function useCommandeSecrete(): (e: { preventDefault: () => void }) => void {
  const navigate = useNavigate();
  const tampon = useRef('');
  const appuis = useRef<number[]>([]);

  const ouvrir = useCallback(() => {
    sessionStorage.setItem(CLE_ACCES, '1');
    void navigate(CHEMIN);
  }, [navigate]);

  useEffect(() => {
    if (!crypto?.subtle) return;
    const touche = (e: KeyboardEvent) => {
      const cible = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
      if (cible && (cible.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(cible.tagName))) return;
      tampon.current = (tampon.current + e.key.toLowerCase()).slice(-LONGUEUR);
      if (tampon.current.length < LONGUEUR) return;
      const essai = tampon.current;
      void empreinte(essai).then((h) => {
        if (h === EMPREINTE) {
          tampon.current = '';
          ouvrir();
        }
      });
    };
    document.addEventListener('keydown', touche);
    return () => document.removeEventListener('keydown', touche);
  }, [ouvrir]);

  /** À brancher sur le clic du logo : 7 appuis en moins de 3 secondes. */
  return (e: { preventDefault: () => void }) => {
    const t = Date.now();
    appuis.current = [...appuis.current.filter((x) => t - x < 3000), t];
    if (appuis.current.length >= 7) {
      appuis.current = [];
      e.preventDefault(); // sinon le lien du logo ramènerait aussitôt à l'accueil
      ouvrir();
    }
  };
}
