/** Client de l'API : cookies de session, jeton CSRF, erreurs lisibles en français. */
export class ErreurApi extends Error {
  constructor(public statut: number, message: string, public code: string, public details?: string[]) {
    super(message);
  }
}

function csrf(): string {
  const m = document.cookie.match(/(?:^|;\s*)pv_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : 'anonyme';
}

export async function api<T = unknown>(methode: string, url: string, corps?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, {
      method: methode,
      credentials: 'same-origin',
      headers: { ...(corps !== undefined ? { 'content-type': 'application/json' } : {}), 'x-csrf-token': csrf() },
      body: corps !== undefined ? JSON.stringify(corps) : undefined,
    });
  } catch {
    throw new ErreurApi(0, 'Impossible de joindre le serveur. Vérifie ta connexion et réessaie.', 'RESEAU');
  }
  if (r.status === 204) return undefined as T;
  const texte = await r.text();
  let donnees: unknown;
  try {
    donnees = texte ? JSON.parse(texte) : null;
  } catch {
    donnees = null;
  }
  if (!r.ok) {
    const d = (donnees ?? {}) as { erreur?: string; code?: string; details?: string[] };
    if (r.status === 401 && d.code === 'NON_CONNECTE') window.dispatchEvent(new Event('pv:deconnecte'));
    throw new ErreurApi(r.status, d.erreur ?? 'Oups, quelque chose s\'est mal passé. Réessaie dans un instant.', d.code ?? 'ERREUR', d.details);
  }
  return donnees as T;
}

export const get = <T,>(url: string) => api<T>('GET', url);
export const post = <T,>(url: string, corps: unknown = {}) => api<T>('POST', url, corps);
export const put = <T,>(url: string, corps: unknown) => api<T>('PUT', url, corps);
export const patch = <T,>(url: string, corps: unknown) => api<T>('PATCH', url, corps);
export const del = <T,>(url: string) => api<T>('DELETE', url);

export function messageErreur(e: unknown): string {
  if (e instanceof ErreurApi) return e.details?.length ? `${e.message} (${e.details[0]})` : e.message;
  return 'Oups, quelque chose s\'est mal passé. Réessaie dans un instant.';
}
