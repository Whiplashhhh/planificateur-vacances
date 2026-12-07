/**
 * Commandes d'administration (à lancer dans le conteneur app) :
 *   node dist/cli.js creer-admin <identifiant>        (mot de passe lu sur l'entrée standard)
 *   node dist/cli.js creer-invitation "<note>" [...]   (affiche les codes dans le terminal, nulle part ailleurs)
 *   node dist/cli.js sauvegarder <fichier.db>          (copie cohérente via l'API de sauvegarde SQLite)
 */
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import SQLite from 'better-sqlite3';
import { chargerConfig } from './config.ts';
import { migrer, ouvrirBase, maintenant } from './db/index.ts';
import { genererCodeInvitation, motDePasseRobuste, normaliserCode, sha256 } from './auth.ts';
import { creerUtilisateur } from './admin-init.ts';

const config = chargerConfig();
const [commande, ...args] = process.argv.slice(2);

async function lireLigne(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: false });
  process.stderr.write(question);
  for await (const ligne of rl) {
    rl.close();
    return ligne;
  }
  return '';
}

if (commande === 'sauvegarder') {
  const cible = args[0];
  if (!cible) throw new Error('Usage : sauvegarder <fichier.db>');
  const source = new SQLite(join(config.DATA_DIR, 'planificateur.db'), { readonly: true });
  await source.backup(cible);
  source.close();
  console.error(`Sauvegarde écrite : ${cible}`);
  process.exit(0);
}

const { db } = ouvrirBase(config.DATA_DIR);
await migrer(db);

if (commande === 'creer-admin') {
  const identifiant = (args[0] ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(identifiant)) throw new Error('Identifiant invalide (3 à 32 caractères : lettres, chiffres, . _ -).');
  const mdp = (await lireLigne('Mot de passe admin : ')).trim();
  const faible = motDePasseRobuste(mdp);
  if (faible) throw new Error(faible);
  const existe = await db.selectFrom('users').select('id').where('identifiant', '=', identifiant).executeTakeFirst();
  if (existe) {
    const { hacherMotDePasse } = await import('./auth.ts');
    await db.updateTable('users').set({ role: 'admin', actif: 1, password_hash: await hacherMotDePasse(mdp) }).where('id', '=', existe.id).execute();
    console.error(`Compte « ${identifiant} » promu admin (mot de passe mis à jour).`);
  } else {
    await creerUtilisateur(db, { pseudo: identifiant, identifiant, motDePasse: mdp, role: 'admin' });
    console.error(`Compte admin « ${identifiant} » créé.`);
  }
} else if (commande === 'creer-invitation') {
  const notes = args.length ? args : [''];
  const admin = await db.selectFrom('users').select('id').where('role', '=', 'admin').orderBy('id').executeTakeFirst();
  for (const note of notes) {
    const code = genererCodeInvitation();
    await db.insertInto('invite_codes').values({ code_hash: sha256(normaliserCode(code)), indice: code.slice(-4), note, cree_par: admin?.id ?? null, cree_le: maintenant() }).execute();
    // Affiché uniquement sur le terminal (stdout), jamais écrit dans un fichier ni un journal.
    console.log(`${note.padEnd(12)} ${code}`);
  }
} else {
  console.error('Commandes : creer-admin <identifiant> | creer-invitation "<note>" ... | sauvegarder <fichier.db>');
  process.exit(2);
}
await db.destroy();
