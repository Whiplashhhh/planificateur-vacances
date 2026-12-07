/**
 * Le skill est commun à tous les comptes et versionné en base. Le dépôt Git fournit la version
 * initiale ; seuls SKILL.md et references/*.md sont modifiables depuis l'appli (jamais les scripts).
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { NOM_FICHIER_SKILL } from '@pv/schemas/runner';
import type { Base } from './db/index.ts';
import { maintenant } from './db/index.ts';

export function lireSkillDepot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  out['SKILL.md'] = readFileSync(join(dir, 'SKILL.md'), 'utf8');
  const refs = join(dir, 'references');
  if (existsSync(refs)) {
    for (const f of readdirSync(refs).filter((f) => f.endsWith('.md')).sort()) {
      out[`references/${f}`] = readFileSync(join(refs, f), 'utf8');
    }
  }
  return out;
}

/** Valide le frontmatter de SKILL.md (name, description). Renvoie un message d'erreur ou null. */
export function validerFrontmatter(contenu: string): string | null {
  const m = contenu.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!m) return 'Le fichier doit commencer par un frontmatter YAML entre deux lignes « --- ».';
  const champs = new Map<string, string>();
  for (const ligne of m[1].split(/\r?\n/)) {
    const k = ligne.match(/^([a-zA-Z_-]+):\s*(.*)$/);
    if (k) champs.set(k[1], k[2].trim());
  }
  const name = champs.get('name');
  if (!name) return 'Le frontmatter doit contenir « name ».';
  if (name !== 'planificateur-vacances') return '« name » doit rester « planificateur-vacances ».';
  const description = champs.get('description');
  if (!description || description.length < 20) return 'Le frontmatter doit contenir une « description » d\'au moins 20 caractères.';
  if (description.length > 1024) return 'La « description » ne doit pas dépasser 1024 caractères.';
  const inconnus = [...champs.keys()].filter((k) => !['name', 'description', 'license', 'metadata', 'allowed-tools'].includes(k));
  if (inconnus.length) return `Champs de frontmatter non reconnus : ${inconnus.join(', ')}.`;
  return null;
}

export class ServiceSkill {
  constructor(private db: Base, private dirDepot: string) {}

  /** Au démarrage : importe les fichiers du dépôt qui n'ont encore aucune version en base. */
  async initialiser(): Promise<void> {
    const depot = lireSkillDepot(this.dirDepot);
    for (const [fichier, contenu] of Object.entries(depot)) {
      const existe = await this.db.selectFrom('skill_versions').select('id').where('fichier', '=', fichier).executeTakeFirst();
      if (!existe) {
        await this.db
          .insertInto('skill_versions')
          .values({ fichier, contenu, auteur_id: null, resume: 'Version initiale (dépôt Git)', cree_le: maintenant(), active: 1 })
          .execute();
      }
    }
  }

  async fichiersActifs(): Promise<Record<string, string>> {
    const lignes = await this.db.selectFrom('skill_versions').select(['fichier', 'contenu']).where('active', '=', 1).orderBy('fichier').execute();
    return Object.fromEntries(lignes.map((l) => [l.fichier, l.contenu]));
  }

  async liste() {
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

  static fichierModifiable(fichier: string): boolean {
    return NOM_FICHIER_SKILL.test(fichier);
  }

  async enregistrer(fichier: string, contenu: string, auteurId: number, resume: string): Promise<number> {
    if (!ServiceSkill.fichierModifiable(fichier)) throw new Error('Fichier non modifiable');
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

  async restaurer(versionId: number, auteurId: number): Promise<number> {
    const v = await this.db.selectFrom('skill_versions').selectAll().where('id', '=', versionId).executeTakeFirst();
    if (!v) throw new Error('Version introuvable');
    return this.enregistrer(v.fichier, v.contenu, auteurId, `Restauration de la version du ${v.cree_le.slice(0, 10)}`);
  }
}
