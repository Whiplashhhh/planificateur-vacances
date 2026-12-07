import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { executerFactice } from '@pv/factice';
import { chargerConfig } from '../src/config.ts';
import { construireApp } from '../src/app.ts';

export const ADMIN = { identifiant: 'admin', motDePasse: 'Admin-Tres-Solide-42' };

export async function creerApp(env: Record<string, string> = {}): Promise<FastifyInstance> {
  const config = chargerConfig({
    NODE_ENV: 'test', LOG_LEVEL: 'silent', ADMIN_USERNAME: ADMIN.identifiant, ADMIN_PASSWORD: ADMIN.motDePasse,
    CALENDRIER_HORS_LIGNE: '1', AUJOURDHUI: '2026-12-07', APP_URL: 'https://vacances.test', ...env,
  });
  return construireApp(config, { executer: (req, ev) => executerFactice(req, ev, { delaiMs: 0 }), nettoyer: async () => undefined, dataDir: ':memory:' });
}

export class Client {
  cookies: Record<string, string> = {};
  constructor(private app: FastifyInstance) {}

  get csrf() {
    return this.cookies.pv_csrf ?? 'anonyme';
  }

  async req(method: string, url: string, body?: unknown, entetes: Record<string, string> = {}): Promise<LightMyRequestResponse> {
    const r = await this.app.inject({
      method: method as 'GET',
      url,
      payload: body as object,
      headers: { cookie: Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; '), 'x-csrf-token': this.csrf, ...entetes },
    });
    for (const c of r.cookies) {
      if (c.value) this.cookies[c.name] = c.value;
      else delete this.cookies[c.name];
    }
    return r;
  }

  json<T = any>(r: LightMyRequestResponse): T { // eslint-disable-line @typescript-eslint/no-explicit-any
    return JSON.parse(r.body) as T;
  }

  async connexion(identifiant: string, motDePasse: string) {
    return this.req('POST', '/api/auth/connexion', { identifiant, motDePasse });
  }
}

export async function adminConnecte(app: FastifyInstance) {
  const c = new Client(app);
  const r = await c.connexion(ADMIN.identifiant, ADMIN.motDePasse);
  if (r.statusCode !== 200) throw new Error(`connexion admin : ${r.body}`);
  return c;
}

export async function nouvelUtilisateur(app: FastifyInstance, admin: Client, identifiant: string) {
  const { code } = admin.json(await admin.req('POST', '/api/admin/invitations', { note: identifiant }));
  const c = new Client(app);
  const r = await c.req('POST', '/api/auth/inscription', { code, pseudo: identifiant, identifiant, motDePasse: 'Mot-de-passe-42' });
  if (r.statusCode !== 200) throw new Error(`inscription : ${r.body}`);
  return c;
}

/** Attend la fin de la tâche IA en cours sur un plan. */
export async function attendre(c: Client, planId: string, ms = 20_000) {
  const fin = Date.now() + ms;
  for (;;) {
    const d = c.json(await c.req('GET', `/api/plans/${planId}`));
    if (!d.plan.tache) return d;
    if (Date.now() > fin) throw new Error(`tâche ${d.plan.tache} toujours en cours`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
