import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { maintenant } from '../db/index.ts';
import {
  COOKIE_SESSION, ErreurHttp, Limiteur, creerSession, effacerCookies, exigerConnexion, motDePasseRobuste,
  normaliserCode, poserCookies, sha256, verifierMotDePasse, hacherMotDePasse,
} from '../auth.ts';
import { etatQuota } from '../quotas.ts';

const limiteConnexion = new Limiteur(8, 15 * 60_000);
const limiteConnexionIp = new Limiteur(30, 15 * 60_000);
const limiteInscription = new Limiteur(10, 60 * 60_000);

// Hachage factice pour garder un temps de réponse constant quand l'identifiant n'existe pas.
let hachageFactice: Promise<string> | null = null;

const identifiantSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Ton identifiant doit faire au moins 3 caractères.')
  .max(32)
  .regex(/^[a-z0-9._-]+$/, 'Lettres, chiffres, points, tirets uniquement.');

export default async function routesAuth(app: FastifyInstance) {
  const { db, config } = app.services;

  app.get('/api/auth/moi', async (req) => {
    if (!req.utilisateur) return { utilisateur: null };
    const u = req.utilisateur;
    return {
      utilisateur: { id: u.id, pseudo: u.pseudo, identifiant: u.identifiant, role: u.role },
      csrf: req.csrfSession,
      quota: await etatQuota(db, config, u.id),
    };
  });

  app.post('/api/auth/connexion', async (req, rep) => {
    const corps = z.object({ identifiant: z.string().trim().toLowerCase().max(64), motDePasse: z.string().max(200) }).parse(req.body);
    const attente = limiteConnexion.tenter(`${req.ip}:${corps.identifiant}`) || limiteConnexionIp.tenter(req.ip);
    if (attente) throw new ErreurHttp(429, `Trop de tentatives. Réessaie dans ${Math.ceil(attente / 60)} min.`, 'TROP_DE_TENTATIVES');
    const u = await db.selectFrom('users').selectAll().where('identifiant', '=', corps.identifiant).executeTakeFirst();
    hachageFactice ??= hacherMotDePasse('mot-de-passe-factice-pour-timing');
    const ok = u ? await verifierMotDePasse(u.password_hash, corps.motDePasse) : (await verifierMotDePasse(await hachageFactice, corps.motDePasse), false);
    if (!u || !ok) throw new ErreurHttp(401, 'Identifiant ou mot de passe incorrect.', 'IDENTIFIANTS');
    if (!u.actif) throw new ErreurHttp(403, 'Ce compte est désactivé. Contacte l\'administrateur.', 'DESACTIVE');
    limiteConnexion.reinitialiser(`${req.ip}:${corps.identifiant}`);
    const session = await creerSession(db, u.id);
    poserCookies(rep, session, config.cookieSecure);
    return { ok: true, csrf: session.csrf };
  });

  app.post('/api/auth/inscription', async (req, rep) => {
    const attente = limiteInscription.tenter(req.ip);
    if (attente) throw new ErreurHttp(429, `Trop de tentatives. Réessaie dans ${Math.ceil(attente / 60)} min.`, 'TROP_DE_TENTATIVES');
    const corps = z
      .object({
        code: z.string().trim().min(1).max(40),
        pseudo: z.string().trim().min(1, 'Choisis un prénom ou un pseudo.').max(40),
        identifiant: identifiantSchema,
        motDePasse: z.string(),
      })
      .parse(req.body);
    const faible = motDePasseRobuste(corps.motDePasse);
    if (faible) throw new ErreurHttp(400, faible, 'MOT_DE_PASSE_FAIBLE');
    const hashCode = sha256(normaliserCode(corps.code));
    const invitation = await db.selectFrom('invite_codes').selectAll().where('code_hash', '=', hashCode).executeTakeFirst();
    if (!invitation || invitation.utilise_par || invitation.revoque_le) {
      throw new ErreurHttp(400, 'Ce code d\'invitation n\'est pas valide (ou a déjà servi).', 'CODE_INVALIDE');
    }
    const existe = await db.selectFrom('users').select('id').where('identifiant', '=', corps.identifiant).executeTakeFirst();
    if (existe) throw new ErreurHttp(409, 'Cet identifiant est déjà pris.', 'IDENTIFIANT_PRIS');
    const hash = await hacherMotDePasse(corps.motDePasse);
    const userId = await db.transaction().execute(async (trx) => {
      // Consommation atomique du code (usage unique, même en cas de requêtes simultanées).
      const r = await trx
        .updateTable('invite_codes')
        .set({ utilise_le: maintenant() })
        .where('id', '=', invitation.id)
        .where('utilise_le', 'is', null)
        .where('revoque_le', 'is', null)
        .executeTakeFirst();
      if (Number(r.numUpdatedRows) !== 1) throw new ErreurHttp(400, 'Ce code d\'invitation a déjà servi.', 'CODE_INVALIDE');
      const u = await trx
        .insertInto('users')
        .values({ pseudo: corps.pseudo, identifiant: corps.identifiant, password_hash: hash, role: 'user', actif: 1, cree_le: maintenant() })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx.updateTable('invite_codes').set({ utilise_par: u.id }).where('id', '=', invitation.id).execute();
      return u.id;
    });
    const session = await creerSession(db, userId);
    poserCookies(rep, session, config.cookieSecure);
    return { ok: true, csrf: session.csrf };
  });

  app.post('/api/auth/deconnexion', async (req, rep) => {
    const id = req.cookies[COOKIE_SESSION];
    if (id) await db.deleteFrom('sessions').where('id_hash', '=', sha256(id)).execute();
    effacerCookies(rep);
    return { ok: true };
  });

  app.post('/api/auth/mot-de-passe', async (req) => {
    const u = exigerConnexion(req);
    const corps = z.object({ actuel: z.string().max(200), nouveau: z.string() }).parse(req.body);
    if (!(await verifierMotDePasse(u.password_hash, corps.actuel))) throw new ErreurHttp(400, 'Mot de passe actuel incorrect.', 'IDENTIFIANTS');
    const faible = motDePasseRobuste(corps.nouveau);
    if (faible) throw new ErreurHttp(400, faible, 'MOT_DE_PASSE_FAIBLE');
    await db.updateTable('users').set({ password_hash: await hacherMotDePasse(corps.nouveau) }).where('id', '=', u.id).execute();
    return { ok: true };
  });
}
