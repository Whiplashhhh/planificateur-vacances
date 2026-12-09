/** Préparation et nettoyage des dossiers de travail (un dossier neuf par tâche). */
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NOM_CORRECTION, NOM_LECON, NOM_VARIANTE, NOMS_ENTREES, OUTIL_RETIRABLE, type RequeteExecution } from '@pv/schemas/runner';

export const SKILL_RELATIF = '.agents/skills/planificateur-vacances';
const TAILLE_MAX = 2 * 1024 * 1024;

export class RequeteInvalide extends Error {}

export function cheminEspace(jobsDir: string, espace: string): string {
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(espace)) throw new RequeteInvalide('Nom d\'espace invalide');
  const p = resolve(jobsDir, espace);
  if (!p.startsWith(resolve(jobsDir) + '/')) throw new RequeteInvalide('Chemin hors du dossier des jobs');
  return p;
}

/** Vérifie la requête : noms de fichiers sur liste blanche, tailles bornées. */
export function validerRequete(req: RequeteExecution): void {
  const total = [...Object.values(req.corrections), ...Object.values(req.lecons), ...Object.values(req.entrees), ...Object.values(req.varianteSkill ?? {}).map((c) => c ?? ''), req.prompt].reduce((s, c) => s + c.length, 0);
  if (total > 4 * TAILLE_MAX) throw new RequeteInvalide('Requête trop volumineuse');
  for (const f of Object.keys(req.corrections)) if (!NOM_CORRECTION.test(f)) throw new RequeteInvalide(`Fichier de correction refusé : ${f}`);
  for (const f of Object.keys(req.lecons)) if (!NOM_LECON.test(f)) throw new RequeteInvalide(`Leçon refusée : ${f}`);
  for (const f of [...Object.keys(req.entrees), ...req.recuperer]) {
    if (!(NOMS_ENTREES as readonly string[]).includes(f)) throw new RequeteInvalide(`Fichier refusé : ${f}`);
  }
  for (const [f, c] of Object.entries(req.varianteSkill ?? {})) {
    if (!NOM_VARIANTE.test(f)) throw new RequeteInvalide(`Fichier de variante refusé : ${f}`);
    if (f === OUTIL_RETIRABLE && c !== null) throw new RequeteInvalide('L\'outil peut être retiré, jamais remplacé');
  }
  if (!['questions', 'formalisation', 'generation', 'lecon', 'edition_skill'].includes(req.schemaSortie)) throw new RequeteInvalide('Schéma inconnu');
  if (!/^[a-z0-9._-]{1,60}$/i.test(req.modele) || !/^[a-z]{1,12}$/.test(req.effort)) throw new RequeteInvalide('Modèle invalide');
  if (req.reprendreSession && !/^[A-Za-z0-9-]{8,80}$/.test(req.reprendreSession)) throw new RequeteInvalide('Session invalide');
}

/**
 * Crée le dossier de travail : le skill principal (SKILL.md, références, script verify) copié depuis
 * l'image du runner — donc depuis le dépôt Git, jamais depuis l'API —, les corrections partagées,
 * les leçons et les fichiers d'entrée. Rien d'autre.
 */
export function preparerEspace(dir: string, req: RequeteExecution, sourceSkill: string): void {
  const reprise = !!req.reprendreSession && existsSync(dir);
  if (!reprise) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, SKILL_RELATIF), { recursive: true, mode: 0o700 });
    cpSync(join(sourceSkill, 'SKILL.md'), join(dir, SKILL_RELATIF, 'SKILL.md'));
    cpSync(join(sourceSkill, 'references'), join(dir, SKILL_RELATIF, 'references'), { recursive: true });
    cpSync(join(sourceSkill, 'scripts'), join(dir, SKILL_RELATIF, 'scripts'), { recursive: true });
    // Les fichiers copiés depuis l'image restent en lecture seule, mais les dossiers doivent être
    // inscriptibles pour que le dossier de travail puisse être supprimé à la fin.
    dossiersInscriptibles(join(dir, SKILL_RELATIF));
    chmodSync(join(dir, SKILL_RELATIF, 'scripts', 'verify'), 0o555);
    mkdirSync(join(dir, SKILL_RELATIF, 'corrections'), { recursive: true });
    mkdirSync(join(dir, 'lecons'), { recursive: true });
    for (const [f, contenu] of Object.entries(req.corrections)) writeFileSync(join(dir, SKILL_RELATIF, f), contenu);
    if (!Object.keys(req.corrections).length) writeFileSync(join(dir, SKILL_RELATIF, 'corrections', 'README.md'), '# Corrections\n\nAucune correction pour l\'instant.\n');
    for (const [f, contenu] of Object.entries(req.lecons)) writeFileSync(join(dir, 'lecons', f), contenu);
    if (!Object.keys(req.lecons).length) writeFileSync(join(dir, 'lecons', 'README.md'), '# Leçons\n\nAucune leçon pour l\'instant.\n');
    if (req.varianteSkill) {
      // Labo : la variante remplace (ou retire) des fichiers de la copie jetable. Le skill de l'image ne change pas.
      for (const [f, contenu] of Object.entries(req.varianteSkill)) {
        const cible = join(dir, SKILL_RELATIF, f);
        rmSync(cible, { force: true });
        if (contenu !== null) writeFileSync(cible, contenu, { mode: 0o444 });
      }
      // AGENTS.md neutre : Codex ne trouve le skill que grâce à son en-tête, comme le prévoit la spécification.
      writeFileSync(join(dir, 'AGENTS.md'), '# Dossier de travail\n\nNe sors jamais de ce dossier.\n');
    } else {
      writeFileSync(join(dir, 'AGENTS.md'), '# Dossier de travail du Planificateur de vacances\n\nUtilise le skill `planificateur-vacances` (.agents/skills/). Ne sors jamais de ce dossier.\n');
    }
    // Codex découvre les skills d'un projet à partir de la racine Git.
    execFileSync('git', ['init', '-q'], { cwd: dir, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } });
  }
  for (const [f, contenu] of Object.entries(req.entrees)) writeFileSync(join(dir, f), contenu);
}

function dossiersInscriptibles(racine: string): void {
  chmodSync(racine, 0o755);
  for (const e of readdirSync(racine, { withFileTypes: true })) {
    if (e.isDirectory()) dossiersInscriptibles(join(racine, e.name));
  }
}

export function lireFichiers(dir: string, noms: string[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const n of noms) {
    const p = join(dir, n);
    try {
      out[n] = existsSync(p) && statSync(p).size <= TAILLE_MAX ? readFileSync(p, 'utf8') : null;
    } catch {
      out[n] = null;
    }
  }
  return out;
}

/** Supprime les dossiers de travail plus vieux que `ageMs` (filet de sécurité). */
export function purger(dossier: string, ageMs: number): number {
  if (!existsSync(dossier)) return 0;
  let n = 0;
  for (const e of readdirSync(dossier)) {
    const p = join(dossier, e);
    try {
      if (Date.now() - statSync(p).mtimeMs > ageMs) {
        rmSync(p, { recursive: true, force: true });
        n++;
      }
    } catch {
      /* déjà supprimé */
    }
  }
  return n;
}
