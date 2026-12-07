import type { FastifyBaseLogger } from 'fastify';
import type { Config } from './config.ts';
import type { Base } from './db/index.ts';
import { maintenant } from './db/index.ts';
import { hacherMotDePasse, motDePasseRobuste } from './auth.ts';

/**
 * Premier compte admin, créé au premier démarrage à partir de ADMIN_USERNAME / ADMIN_PASSWORD
 * s'il n'existe encore aucun admin. Une fois créé, ADMIN_PASSWORD peut (et doit) être retiré du .env.
 */
export async function creerAdminInitial(db: Base, config: Config, log: FastifyBaseLogger): Promise<void> {
  const admin = await db.selectFrom('users').select('id').where('role', '=', 'admin').executeTakeFirst();
  if (admin) {
    if (config.ADMIN_PASSWORD) log.warn('ADMIN_PASSWORD est encore défini alors que l\'admin existe : retire-le du .env.');
    return;
  }
  if (!config.ADMIN_USERNAME || !config.ADMIN_PASSWORD) {
    log.warn('Aucun compte admin : définis ADMIN_USERNAME et ADMIN_PASSWORD, ou utilise « node dist/cli.js creer-admin ».');
    return;
  }
  const faible = motDePasseRobuste(config.ADMIN_PASSWORD);
  if (faible) {
    log.error(`ADMIN_PASSWORD refusé : ${faible}`);
    return;
  }
  await creerUtilisateur(db, { pseudo: config.ADMIN_USERNAME, identifiant: config.ADMIN_USERNAME, motDePasse: config.ADMIN_PASSWORD, role: 'admin' });
  log.info({ identifiant: config.ADMIN_USERNAME }, 'compte admin initial créé');
}

export async function creerUtilisateur(db: Base, u: { pseudo: string; identifiant: string; motDePasse: string; role: 'admin' | 'user' }) {
  return db
    .insertInto('users')
    .values({
      pseudo: u.pseudo,
      identifiant: u.identifiant.toLowerCase(),
      password_hash: await hacherMotDePasse(u.motDePasse),
      role: u.role,
      actif: 1,
      cree_le: maintenant(),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
}
