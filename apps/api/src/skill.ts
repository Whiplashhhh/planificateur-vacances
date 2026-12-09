/**
 * Skill de l'IA, en deux couches (ADR-012) :
 *  - le skill PRINCIPAL (SKILL.md, references/*.md, scripts/) vient uniquement du dépôt Git et n'est
 *    jamais modifiable depuis l'appli : il définit le rôle de Codex, qui ne doit pas pouvoir être détourné ;
 *  - les CORRECTIONS (corrections/*.md) sont des fichiers à côté, communs à tous les comptes, créés et
 *    modifiés depuis l'appli (à la main ou par l'IA), versionnés en base avec leur auteur.
 * Les leçons, elles, sont propres à chaque utilisateur (table feedback_lessons).
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse as lireYaml } from 'yaml';
import { NOM_CORRECTION } from '@pv/schemas/runner';
import type { Base } from './db/index.ts';
import { maintenant } from './db/index.ts';

export function lireSkillDepot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  out['SKILL.md'] = readFileSync(join(dir, 'SKILL.md'), 'utf8');
  const refs = join(dir, 'references');
  if (existsSync(refs)) {
    for (const f of readdirSync(refs).filter((f) => f.endsWith('.md')).sort()) out[`references/${f}`] = readFileSync(join(refs, f), 'utf8');
  }
  return out;
}

/** Scripts (outils) du skill : scripts/* — affichés en lecture seule, jamais modifiables. */
export function lireScriptsDepot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const d = join(dir, 'scripts');
  if (existsSync(d)) for (const f of readdirSync(d).sort()) out[`scripts/${f}`] = readFileSync(join(d, f), 'utf8');
  return out;
}

export interface EnteteSkill {
  name: string;
  description: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  [cle: string]: unknown;
}

/** Sépare l'en-tête YAML (frontmatter) du corps d'un SKILL.md. */
export function decouperSkill(source: string): { entete: EnteteSkill; corps: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!m) throw new Error('SKILL.md sans en-tête YAML');
  return { entete: lireYaml(m[1]) as EnteteSkill, corps: source.slice(m[0].length) };
}

/** Une correction est un petit fichier Markdown qui commence par un titre. */
export function validerCorrection(contenu: string): string | null {
  if (!/^#\s+\S/.test(contenu.trimStart())) return 'Une correction commence par un titre (ligne « # Titre »).';
  if (contenu.trim().length < 20) return 'Cette correction est un peu courte : décris le comportement attendu.';
  return null;
}

export function slugCorrection(titre: string): string {
  const slug = titre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
  return `corrections/${slug || 'correction'}.md`;
}

export class ServiceSkill {
  private principal: Record<string, string>;
  private scripts: Record<string, string>;

  constructor(private db: Base, dirDepot: string) {
    this.principal = lireSkillDepot(dirDepot);
    this.scripts = lireScriptsDepot(dirDepot);
  }

  /** Outils (scripts) que l'IA peut exécuter, en lecture seule. */
  scriptsPrincipaux(): Record<string, string> {
    return this.scripts;
  }

  entete(): EnteteSkill {
    return decouperSkill(this.principal['SKILL.md']).entete;
  }

  static estCorrection(fichier: string): boolean {
    return NOM_CORRECTION.test(fichier);
  }

  /** Skill principal en lecture seule (pour l'affichage). */
  fichiersPrincipaux(): Record<string, string> {
    return this.principal;
  }

  /** Corrections actives, envoyées au runner. */
  async correctionsActives(): Promise<Record<string, string>> {
    const l = await this.db.selectFrom('skill_versions').select(['fichier', 'contenu']).where('active', '=', 1).orderBy('fichier').execute();
    return Object.fromEntries(l.filter((x) => ServiceSkill.estCorrection(x.fichier)).map((x) => [x.fichier, x.contenu]));
  }

  async listeCorrections() {
    return this.db
      .selectFrom('skill_versions')
      .leftJoin('users', 'users.id', 'skill_versions.auteur_id')
      .select(['skill_versions.id', 'fichier', 'skill_versions.cree_le', 'resume', 'users.pseudo as auteur'])
      .where('active', '=', 1)
      .orderBy('fichier')
      .execute();
  }

  async historique(fichier: string) {
    return this.db
      .selectFrom('skill_versions')
      .leftJoin('users', 'users.id', 'skill_versions.auteur_id')
      .select(['skill_versions.id', 'fichier', 'skill_versions.cree_le', 'resume', 'active', 'users.pseudo as auteur', 'contenu'])
      .where('fichier', '=', fichier)
      .orderBy('skill_versions.id', 'desc')
      .limit(100)
      .execute();
  }

  async actif(fichier: string) {
    return this.db.selectFrom('skill_versions').selectAll().where('fichier', '=', fichier).where('active', '=', 1).executeTakeFirst();
  }

  async existe(fichier: string): Promise<boolean> {
    return !!(await this.db.selectFrom('skill_versions').select('id').where('fichier', '=', fichier).executeTakeFirst());
  }

  async enregistrer(fichier: string, contenu: string, auteurId: number, resume: string): Promise<number> {
    if (!ServiceSkill.estCorrection(fichier)) throw new Error('Seules les corrections sont modifiables');
    return this.db.transaction().execute(async (trx) => {
      await trx.updateTable('skill_versions').set({ active: 0 }).where('fichier', '=', fichier).execute();
      const r = await trx
        .insertInto('skill_versions')
        .values({ fichier, contenu, auteur_id: auteurId, resume, cree_le: maintenant(), active: 1 })
        .returning('id')
        .executeTakeFirstOrThrow();
      return r.id;
    });
  }

  /** Retire une correction (l'historique est conservé, on peut la restaurer). */
  async retirer(fichier: string, auteurId: number): Promise<void> {
    const actif = await this.actif(fichier);
    if (!actif) return;
    await this.db.transaction().execute(async (trx) => {
      await trx.updateTable('skill_versions').set({ active: 0 }).where('fichier', '=', fichier).execute();
      await trx.insertInto('skill_versions').values({ fichier, contenu: actif.contenu, auteur_id: auteurId, resume: 'Correction retirée', cree_le: maintenant(), active: 0 }).execute();
    });
  }

  async restaurer(versionId: number, auteurId: number): Promise<number> {
    const v = await this.db.selectFrom('skill_versions').selectAll().where('id', '=', versionId).executeTakeFirst();
    if (!v || !ServiceSkill.estCorrection(v.fichier)) throw new Error('Version introuvable');
    return this.enregistrer(v.fichier, v.contenu, auteurId, `Restauration de la version du ${v.cree_le.slice(0, 10)}`);
  }
}
