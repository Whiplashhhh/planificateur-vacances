import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Base } from './db/index.ts';
import { maintenant } from './db/index.ts';
import type { User } from './db/types.ts';

export const COOKIE_SESSION = 'pv_session';
export const COOKIE_CSRF = 'pv_csrf';
const DUREE_SESSION_MS = 30 * 24 * 3600 * 1000;

// argon2id, paramètres OWASP (19 Mio, 2 itérations).
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 as const };

export const hacherMotDePasse = (mdp: string) => hash(mdp, ARGON);
export const verifierMotDePasse = (h: string, mdp: string) => verify(h, mdp).catch(() => false);

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const jeton = (octets = 32) => randomBytes(octets).toString('base64url');

/** Codes d'invitation : 20 caractères sans ambiguïté (pas de 0/O, 1/l/I), groupés par 5. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function genererCodeInvitation(): string {
  const octets = randomBytes(20);
  let s = '';
  for (let i = 0; i < 20; i++) s += ALPHABET[octets[i] % ALPHABET.length];
  return s.match(/.{5}/g)!.join('-');
}
export const normaliserCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Règles de robustesse : 10 caractères minimum et au moins 3 types parmi minuscule, majuscule, chiffre, symbole. */
export function motDePasseRobuste(mdp: string): string | null {
  if (mdp.length < 10) return 'Ton mot de passe doit faire au moins 10 caractères.';
  if (mdp.length > 200) return 'Ton mot de passe est trop long.';
  const types = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(mdp)).length;
  if (types < 3) return 'Mélange au moins trois types de caractères : minuscules, majuscules, chiffres, symboles.';
  return null;
}

export async function creerSession(db: Base, userId: number): Promise<{ id: string; csrf: string; expire: Date }> {
  const id = jeton();
  const csrf = jeton(24);
  const expire = new Date(Date.now() + DUREE_SESSION_MS);
  await db
    .insertInto('sessions')
    .values({ id_hash: sha256(id), user_id: userId, csrf, cree_le: maintenant(), expire_le: expire.toISOString() })
    .execute();
  await db.updateTable('users').set({ derniere_connexion: maintenant() }).where('id', '=', userId).execute();
  return { id, csrf, expire };
}

export async function lireSession(db: Base, id: string | undefined): Promise<{ user: User; csrf: string; idHash: string } | null> {
  if (!id) return null;
  const idHash = sha256(id);
  const ligne = await db
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .selectAll('users')
    .select(['sessions.csrf', 'sessions.expire_le', 'sessions.id_hash'])
    .where('sessions.id_hash', '=', idHash)
    .executeTakeFirst();
  if (!ligne || ligne.expire_le < maintenant() || !ligne.actif) return null;
  const { csrf, expire_le: _e, id_hash: _h, ...user } = ligne;
  return { user, csrf, idHash };
}

export function egaliteConstante(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// ------------------------------------------------------------------ limitation des tentatives

export class Limiteur {
  private compteurs = new Map<string, { n: number; fin: number }>();
  constructor(private max: number, private fenetreMs: number) {}

  /** Renvoie le nombre de secondes à attendre si la limite est atteinte, sinon 0 (et compte la tentative). */
  tenter(cle: string): number {
    const now = Date.now();
    const c = this.compteurs.get(cle);
    if (!c || c.fin < now) {
      this.compteurs.set(cle, { n: 1, fin: now + this.fenetreMs });
      return 0;
    }
    if (c.n >= this.max) return Math.ceil((c.fin - now) / 1000);
    c.n += 1;
    return 0;
  }

  reinitialiser(cle: string) {
    this.compteurs.delete(cle);
  }
}

// ------------------------------------------------------------------ garde-fous de route

declare module 'fastify' {
  interface FastifyRequest {
    utilisateur?: User;
    csrfSession?: string;
  }
}

export class ErreurHttp extends Error {
  constructor(public statut: number, message: string, public code = 'ERREUR') {
    super(message);
  }
}

export function exigerConnexion(req: FastifyRequest): User {
  if (!req.utilisateur) throw new ErreurHttp(401, 'Connecte-toi pour continuer.', 'NON_CONNECTE');
  return req.utilisateur;
}

export function exigerAdmin(req: FastifyRequest): User {
  const u = exigerConnexion(req);
  if (u.role !== 'admin') throw new ErreurHttp(403, 'Réservé à l\'administrateur.', 'INTERDIT');
  return u;
}

export function poserCookies(rep: FastifyReply, session: { id: string; csrf: string; expire: Date }, secure: boolean) {
  rep.setCookie(COOKIE_SESSION, session.id, { httpOnly: true, secure, sameSite: 'lax', path: '/', expires: session.expire });
  rep.setCookie(COOKIE_CSRF, session.csrf, { httpOnly: false, secure, sameSite: 'lax', path: '/', expires: session.expire });
}

export function effacerCookies(rep: FastifyReply) {
  rep.clearCookie(COOKIE_SESSION, { path: '/' });
  rep.clearCookie(COOKIE_CSRF, { path: '/' });
}
