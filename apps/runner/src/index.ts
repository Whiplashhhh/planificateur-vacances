/**
 * Runner : petite API HTTP interne (réseau Docker `internal`, jamais publiée) qui exécute Codex CLI.
 *   POST   /executions        → flux NDJSON : {t:"evenement"} … puis {t:"fin"}
 *   DELETE /espaces/:espace   → supprime un dossier de travail
 *   GET    /sante
 * Il ne voit que JOBS_DIR et CODEX_HOME. Aucune base, aucun .env de l'appli.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import type { FinExecution, MessageRunner, RequeteExecution } from '@pv/schemas/runner';
import { executerFactice } from '@pv/factice';
import { RequeteInvalide, cheminEspace, preparerEspace, purger, validerRequete } from './espace.ts';
import { executerCodex, type OptionsCodex } from './codex.ts';

const env = process.env;
const PORT = Number(env.PORT ?? 3100);
const HOTE = env.HOST ?? '0.0.0.0';
const TOKEN = env.RUNNER_TOKEN ?? 'dev-runner-token';
const FAKE = env.CODEX_FAKE === '1' || env.CODEX_FAKE === 'true';
const JOBS_DIR = resolve(env.JOBS_DIR ?? './jobs');
const RACINE = resolve(import.meta.dirname, '..', '..', '..');
const options: OptionsCodex = {
  binaire: env.CODEX_BIN ?? 'codex',
  codexHome: env.CODEX_HOME ?? join(env.HOME ?? '/tmp', '.codex'),
  dossierSchemas: env.SCHEMAS_DIR ?? join(RACINE, 'packages', 'schemas', 'schemas'),
  verify: env.PV_VERIFY ?? join(RACINE, 'packages', 'verificateur', 'dist', 'verify.mjs'),
  sandbox: env.CODEX_SANDBOX === 'danger-full-access' ? 'danger-full-access' : 'workspace-write',
};
// Skill principal en lecture seule, embarqué dans l'image (copie du dépôt Git).
const SOURCE_SKILL = env.SKILL_SOURCE ?? join(RACINE, 'skill', 'planificateur-vacances');
const MAX_SIMULTANE = Number(env.RUNNER_MAX_SIMULTANE ?? 3);

let enCours = 0;
const journal = (o: Record<string, unknown>) => process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), ...o })}\n`);

function autorise(req: IncomingMessage): boolean {
  const a = Buffer.from(req.headers.authorization ?? '');
  const b = Buffer.from(`Bearer ${TOKEN}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function lireCorps(req: IncomingMessage, max = 10 * 1024 * 1024): Promise<string> {
  let taille = 0;
  const morceaux: Buffer[] = [];
  for await (const m of req) {
    taille += (m as Buffer).length;
    if (taille > max) throw new RequeteInvalide('Corps trop volumineux');
    morceaux.push(m as Buffer);
  }
  return Buffer.concat(morceaux).toString('utf8');
}

function repondre(res: ServerResponse, statut: number, corps: unknown) {
  res.writeHead(statut, { 'content-type': 'application/json' });
  res.end(JSON.stringify(corps));
}

async function executions(req: IncomingMessage, res: ServerResponse) {
  let requete: RequeteExecution;
  let dir: string;
  try {
    requete = JSON.parse(await lireCorps(req)) as RequeteExecution;
    validerRequete(requete);
    dir = cheminEspace(JOBS_DIR, requete.espace);
  } catch (e) {
    return repondre(res, 400, { erreur: (e as Error).message });
  }
  if (enCours >= MAX_SIMULTANE) return repondre(res, 503, { erreur: 'Runner occupé' });
  enCours++;
  res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' });
  const envoyer = (m: MessageRunner) => res.write(`${JSON.stringify(m)}\n`);
  const debut = Date.now();
  let fin: FinExecution;
  try {
    if (FAKE) {
      fin = await executerFactice(requete, (e) => envoyer({ t: 'evenement', e }));
    } else {
      preparerEspace(dir, requete, SOURCE_SKILL);
      fin = await executerCodex(requete, dir, options, (e) => envoyer({ t: 'evenement', e }));
    }
  } catch (e) {
    fin = { t: 'fin', ok: false, sortie: null, fichiers: {}, sessionId: null, usage: { entree: 0, cache: 0, sortie: 0, raisonnement: 0 }, dureeMs: Date.now() - debut, erreur: { code: e instanceof RequeteInvalide ? 'REQUETE_INVALIDE' : 'CODEX_ECHEC', message: (e as Error).message } };
  } finally {
    enCours--;
  }
  // Journal sans contenu sensible : ni prompt, ni sortie, ni texte utilisateur.
  journal({ msg: 'execution', id: requete.id, type: requete.type, ok: fin.ok, code: fin.erreur?.code ?? null, dureeMs: fin.dureeMs, tokens: fin.usage, factice: FAKE });
  envoyer(fin);
  res.end();
}

const serveur = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://runner');
  if (req.method === 'GET' && url.pathname === '/sante') return repondre(res, 200, { ok: true, factice: FAKE, enCours });
  if (!autorise(req)) return repondre(res, 401, { erreur: 'Non autorisé' });
  if (req.method === 'POST' && url.pathname === '/executions') return void executions(req, res);
  const m = url.pathname.match(/^\/espaces\/([A-Za-z0-9_-]{1,120})$/);
  if (req.method === 'DELETE' && m) {
    try {
      rmSync(cheminEspace(JOBS_DIR, m[1]), { recursive: true, force: true });
      return repondre(res, 200, { ok: true });
    } catch (e) {
      return repondre(res, 400, { erreur: (e as Error).message });
    }
  }
  repondre(res, 404, { erreur: 'Introuvable' });
});

// Filets de sécurité : dossiers de travail oubliés (> 2 h) et vieilles sessions Codex (> 3 jours).
setInterval(() => {
  const n = purger(JOBS_DIR, 2 * 3600_000);
  const s = purger(join(options.codexHome, 'sessions'), 3 * 86_400_000);
  if (n || s) journal({ msg: 'purge', espaces: n, sessions: s });
}, 15 * 60_000).unref();

serveur.listen(PORT, HOTE, () => journal({ msg: 'runner prêt', port: PORT, factice: FAKE, sandbox: options.sandbox }));
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => serveur.close(() => process.exit(0)));
