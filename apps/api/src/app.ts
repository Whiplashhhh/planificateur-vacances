import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import fstatic from '@fastify/static';
import { ZodError } from 'zod';
import { DateTime } from 'luxon';
import type { Config } from './config.ts';
import { migrer, ouvrirBase, type Base } from './db/index.ts';
import { COOKIE_SESSION, ErreurHttp, egaliteConstante, lireSession } from './auth.ts';
import { Calendrier } from './calendrier/index.ts';
import { Orchestrateur, ErreurIA } from './ia/orchestrateur.ts';
import { clientRunner, type Executeur } from './ia/runner-client.ts';
import { TransitionInterdite } from './plans/etats.ts';
import { ServiceSkill } from './skill.ts';
import { creerAdminInitial } from './admin-init.ts';
import routesAuth from './routes/auth.ts';
import routesPlans from './routes/plans.ts';
import routesSkill from './routes/skill.ts';
import routesAdmin from './routes/admin.ts';
import routesDivers from './routes/divers.ts';
import routesLabo from './routes/labo.ts';
import { Labo } from './labo/labo.ts';

export interface Services {
  config: Config;
  db: Base;
  calendrier: Calendrier;
  orchestrateur: Orchestrateur;
  skill: ServiceSkill;
  labo: Labo;
  runnerUrl: string;
}

declare module 'fastify' {
  interface FastifyInstance {
    services: Services;
  }
}

export async function construireApp(config: Config, options: { executer?: Executeur; nettoyer?: (e: string) => Promise<void>; dataDir?: string } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: true,
    bodyLimit: 512 * 1024,
    logger: {
      level: config.LOG_LEVEL,
      // Jamais de mot de passe, de cookie ni de contenu de prompt dans les journaux.
      redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]', 'res.headers["set-cookie"]'],
    },
  });

  const { db, sqlite } = ouvrirBase(options.dataDir ?? config.DATA_DIR);
  await migrer(db);
  app.addHook('onClose', async () => {
    await db.destroy().catch(() => undefined);
    if (sqlite.open) sqlite.close();
  });

  const runner = clientRunner(config.RUNNER_URL, config.RUNNER_TOKEN);
  const skill = new ServiceSkill(db, config.SKILL_DIR);
  const orchestrateur = new Orchestrateur(db, config, options.executer ?? runner.executer, options.nettoyer ?? runner.nettoyer, skill, app.log);
  await orchestrateur.reprendreApresRedemarrage();
  const labo = new Labo(db, orchestrateur);
  await labo.apresRedemarrage();
  const calendrier = new Calendrier(db, {
    horsLigne: config.CALENDRIER_HORS_LIGNE,
    aujourdhui: config.AUJOURDHUI ? () => DateTime.fromISO(config.AUJOURDHUI!, { zone: 'Europe/Paris' }) : undefined,
  });
  app.decorate('services', { config, db, calendrier, orchestrateur, skill, labo, runnerUrl: config.RUNNER_URL });
  await creerAdminInitial(db, config, app.log);

  await app.register(cookie, { secret: config.SESSION_SECRET });
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: config.cookieSecure ? [] : null,
      },
    },
    strictTransportSecurity: config.cookieSecure ? { maxAge: 31536000, includeSubDomains: false } : false,
    crossOriginEmbedderPolicy: false,
  });

  // Session + protection CSRF (double soumission : en-tête x-csrf-token = jeton lié à la session).
  app.addHook('preHandler', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    const session = await lireSession(db, req.cookies[COOKIE_SESSION]);
    if (session) {
      req.utilisateur = session.user;
      req.csrfSession = session.csrf;
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
    // Toute écriture exige un en-tête personnalisé (impossible à envoyer depuis un autre site sans CORS).
    const entete = req.headers['x-csrf-token'];
    if (typeof entete !== 'string' || !entete) throw new ErreurHttp(403, 'Requête refusée (jeton CSRF manquant).', 'CSRF');
    if (session && !egaliteConstante(entete, session.csrf)) throw new ErreurHttp(403, 'Requête refusée (jeton CSRF invalide). Recharge la page.', 'CSRF');
  });

  app.setErrorHandler((err, req, rep) => {
    if (err instanceof ErreurHttp) return rep.status(err.statut).send({ erreur: err.message, code: err.code });
    if (err instanceof ZodError) {
      return rep.status(400).send({ erreur: 'Certaines informations sont invalides.', code: 'VALIDATION', details: err.issues.slice(0, 10).map((i) => `${i.path.join('.')} : ${i.message}`) });
    }
    if (err instanceof TransitionInterdite) return rep.status(409).send({ erreur: 'Cette action n\'est pas possible à cette étape.', code: 'TRANSITION' });
    if (err instanceof ErreurIA) return rep.status(err.code === 'OCCUPE' ? 409 : 502).send({ erreur: err.message, code: err.code });
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode < 500) return rep.status(e.statusCode).send({ erreur: e.message ?? 'Requête invalide.', code: 'REQUETE' });
    req.log.error({ err }, 'erreur serveur');
    return rep.status(500).send({ erreur: 'Oups, une erreur inattendue. Réessaie dans un instant.', code: 'SERVEUR' });
  });

  await app.register(routesDivers);
  await app.register(routesAuth);
  await app.register(routesPlans);
  await app.register(routesSkill);
  await app.register(routesAdmin);
  await app.register(routesLabo);

  // Front compilé (production) : fichiers statiques + repli sur index.html pour le routage côté client.
  const web = config.WEB_DIST;
  if (web && existsSync(join(web, 'index.html'))) {
    await app.register(fstatic, { root: web, wildcard: false, maxAge: '1h', setHeaders: (res, chemin) => {
      // Fichiers à empreinte (hash dans le nom) : cache long et immuable.
      if (chemin.includes('/assets/')) res.header('cache-control', 'public, max-age=31536000, immutable');
      // HTML et service worker : toujours revalidés, pour qu'une mise à jour soit visible tout de suite.
      if (chemin.endsWith('.html') || chemin.endsWith('sw.js')) res.header('cache-control', 'no-cache');
    } });
    app.setNotFoundHandler((req, rep) => {
      if (req.url.startsWith('/api/')) return rep.status(404).send({ erreur: 'Introuvable.', code: 'INTROUVABLE' });
      return rep.sendFile('index.html', { cacheControl: false }).header('cache-control', 'no-cache');
    });
  } else {
    app.setNotFoundHandler((_req, rep) => rep.status(404).send({ erreur: 'Introuvable.', code: 'INTROUVABLE' }));
  }
  return app;
}
