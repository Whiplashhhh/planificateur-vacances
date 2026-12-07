/** Lancement de Codex CLI (`codex exec --json`) avec timeout, lecture du flux et du résultat. */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CodeErreurRunner, FinExecution, RequeteExecution, Usage } from '@pv/schemas/runner';
import { lireFichiers } from './espace.ts';

export interface OptionsCodex {
  binaire: string;
  codexHome: string;
  dossierSchemas: string;
  verify: string;
  sandbox: 'workspace-write' | 'danger-full-access';
}

const FICHIER_SORTIE = '.sortie-finale.json';

/** Environnement minimal : aucun secret du runner (jeton interne…) n'est transmis à Codex ni à ses commandes. */
function environnement(o: OptionsCodex): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? '/tmp',
    CODEX_HOME: o.codexHome,
    LANG: 'C.UTF-8',
    TZ: 'Europe/Paris',
    PV_VERIFY: o.verify,
    // Sortie réseau uniquement via le proxy filtrant (domaines OpenAI).
    ...(process.env.HTTPS_PROXY ? { HTTPS_PROXY: process.env.HTTPS_PROXY, HTTP_PROXY: process.env.HTTPS_PROXY, https_proxy: process.env.HTTPS_PROXY, http_proxy: process.env.HTTPS_PROXY } : {}),
    ...(process.env.SSL_CERT_FILE ? { SSL_CERT_FILE: process.env.SSL_CERT_FILE } : {}),
  };
}

export function argumentsCodex(req: RequeteExecution, dir: string, o: OptionsCodex): string[] {
  const communs = [
    '--json',
    '--ignore-user-config',
    '--skip-git-repo-check',
    '-m', req.modele,
    '-c', `model_reasoning_effort="${req.effort}"`,
    '-c', 'approval_policy="never"',
    '-c', `sandbox_mode="${o.sandbox}"`,
    // Pas de réseau pour les commandes, pas de recherche web, environnement minimal.
    '-c', 'sandbox_workspace_write.network_access=false',
    '-c', 'web_search="disabled"',
    '-c', 'shell_environment_policy.inherit="core"',
    '--output-schema', join(o.dossierSchemas, `sortie-${req.schemaSortie}.schema.json`),
    '-o', join(dir, FICHIER_SORTIE),
  ];
  if (req.reprendreSession) return ['exec', 'resume', ...communs, req.reprendreSession, '-'];
  return ['exec', ...communs, '-C', dir, '-'];
}

const RE_LIMITE = /usage limit|limit reached|rate.?limit|too many requests|quota|\b429\b|try again (later|in)/i;
const RE_AUTH = /\b401\b|unauthori[sz]ed|not logged in|login required|refresh token|re-?authenticate|sign in again/i;

export function classerErreur(message: string): CodeErreurRunner {
  if (RE_LIMITE.test(message)) return 'LIMITE_ABONNEMENT';
  if (RE_AUTH.test(message)) return 'NON_AUTHENTIFIE';
  return 'CODEX_ECHEC';
}

function tronquer(ev: Record<string, unknown>): Record<string, unknown> {
  const item = ev.item as Record<string, unknown> | undefined;
  if (item && typeof item.aggregated_output === 'string' && item.aggregated_output.length > 20_000) {
    return { ...ev, item: { ...item, aggregated_output: item.aggregated_output.slice(0, 20_000) } };
  }
  return ev;
}

export function executerCodex(req: RequeteExecution, dir: string, o: OptionsCodex, emettre: (e: Record<string, unknown>) => void): Promise<FinExecution> {
  const debut = Date.now();
  const usage: Usage = { entree: 0, cache: 0, sortie: 0, raisonnement: 0 };
  let sessionId: string | null = req.reprendreSession;
  let derniereErreur = '';
  let expire = false;

  return new Promise((resolve) => {
    const enfant = spawn(o.binaire, argumentsCodex(req, dir, o), { cwd: dir, env: environnement(o), detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    enfant.stdin.end(req.prompt);

    const tuer = (signal: NodeJS.Signals) => {
      try {
        process.kill(-enfant.pid!, signal);
      } catch {
        /* déjà terminé */
      }
    };
    const minuterie = setTimeout(() => {
      expire = true;
      tuer('SIGTERM');
      setTimeout(() => tuer('SIGKILL'), 5000).unref();
    }, req.timeoutMs);

    let tampon = '';
    enfant.stdout.setEncoding('utf8');
    enfant.stdout.on('data', (morceau: string) => {
      tampon += morceau;
      let i: number;
      while ((i = tampon.indexOf('\n')) >= 0) {
        const ligne = tampon.slice(0, i).trim();
        tampon = tampon.slice(i + 1);
        if (!ligne.startsWith('{')) continue;
        let ev: Record<string, unknown>;
        try {
          ev = JSON.parse(ligne);
        } catch {
          continue;
        }
        if (ev.type === 'thread.started' && typeof ev.thread_id === 'string') sessionId = ev.thread_id;
        if (ev.type === 'turn.completed' && ev.usage) {
          const u = ev.usage as Record<string, number>;
          usage.entree += u.input_tokens ?? 0;
          usage.cache += u.cached_input_tokens ?? 0;
          usage.sortie += u.output_tokens ?? 0;
          usage.raisonnement += u.reasoning_output_tokens ?? 0;
        }
        if (ev.type === 'error' || ev.type === 'turn.failed') {
          const err = ev.error as { message?: string } | undefined;
          derniereErreur = String(ev.message ?? err?.message ?? JSON.stringify(ev)).slice(0, 500);
        }
        emettre(tronquer(ev));
      }
    });
    let stderr = '';
    enfant.stderr.setEncoding('utf8');
    enfant.stderr.on('data', (m: string) => {
      stderr = (stderr + m).slice(-4000);
    });

    enfant.on('close', (code) => {
      clearTimeout(minuterie);
      const dureeMs = Date.now() - debut;
      const base = { t: 'fin' as const, sessionId, usage, dureeMs, fichiers: lireFichiers(dir, req.recuperer) };
      if (expire) return resolve({ ...base, ok: false, sortie: null, erreur: { code: 'TIMEOUT', message: `Délai de ${Math.round(req.timeoutMs / 1000)} s dépassé` } });
      let sortie: unknown = null;
      const f = join(dir, FICHIER_SORTIE);
      if (existsSync(f)) {
        try {
          sortie = JSON.parse(readFileSync(f, 'utf8'));
        } catch {
          sortie = null;
        }
      }
      if (code !== 0 || derniereErreur) {
        const message = derniereErreur || stderr.split('\n').filter(Boolean).slice(-3).join(' ') || `code de sortie ${code}`;
        // Une erreur en fin de tour n'empêche pas d'utiliser une sortie déjà produite.
        if (code === 0 && sortie !== null) return resolve({ ...base, ok: true, sortie, erreur: null });
        return resolve({ ...base, ok: false, sortie, erreur: { code: classerErreur(message), message: message.slice(0, 300) } });
      }
      if (sortie === null) return resolve({ ...base, ok: false, sortie: null, erreur: { code: 'SORTIE_ABSENTE', message: 'Pas de message final structuré' } });
      resolve({ ...base, ok: true, sortie, erreur: null });
    });
    enfant.on('error', (e) => {
      clearTimeout(minuterie);
      resolve({ t: 'fin', ok: false, sortie: null, fichiers: {}, sessionId, usage, dureeMs: Date.now() - debut, erreur: { code: 'CODEX_ECHEC', message: e.message } });
    });
  });
}
