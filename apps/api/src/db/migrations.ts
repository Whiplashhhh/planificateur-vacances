import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * Migrations versionnées. Ne jamais modifier une migration déjà déployée :
 * en ajouter une nouvelle (002_…, 003_…).
 */
export const migrations: Record<string, Migration> = {
  '001_initiale': {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable('users')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('pseudo', 'text', (c) => c.notNull())
        .addColumn('identifiant', 'text', (c) => c.notNull().unique())
        .addColumn('password_hash', 'text', (c) => c.notNull())
        .addColumn('role', 'text', (c) => c.notNull().check(sql`role in ('admin','user')`))
        .addColumn('actif', 'integer', (c) => c.notNull().defaultTo(1))
        .addColumn('cree_le', 'text', (c) => c.notNull())
        .addColumn('derniere_connexion', 'text')
        .execute();

      await db.schema
        .createTable('invite_codes')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('code_hash', 'text', (c) => c.notNull().unique())
        .addColumn('indice', 'text', (c) => c.notNull())
        .addColumn('note', 'text', (c) => c.notNull().defaultTo(''))
        .addColumn('cree_par', 'integer', (c) => c.references('users.id').onDelete('set null'))
        .addColumn('cree_le', 'text', (c) => c.notNull())
        .addColumn('utilise_par', 'integer', (c) => c.references('users.id').onDelete('set null'))
        .addColumn('utilise_le', 'text')
        .addColumn('revoque_le', 'text')
        .execute();

      await db.schema
        .createTable('sessions')
        .addColumn('id_hash', 'text', (c) => c.primaryKey())
        .addColumn('user_id', 'integer', (c) => c.notNull().references('users.id').onDelete('cascade'))
        .addColumn('csrf', 'text', (c) => c.notNull())
        .addColumn('cree_le', 'text', (c) => c.notNull())
        .addColumn('expire_le', 'text', (c) => c.notNull())
        .execute();
      await db.schema.createIndex('sessions_user').on('sessions').column('user_id').execute();

      await db.schema
        .createTable('plans')
        .addColumn('id', 'text', (c) => c.primaryKey())
        .addColumn('user_id', 'integer', (c) => c.notNull().references('users.id').onDelete('cascade'))
        .addColumn('titre', 'text', (c) => c.notNull())
        .addColumn('annee_scolaire', 'text')
        .addColumn('zone', 'text')
        .addColumn('periode_code', 'text', (c) => c.notNull())
        .addColumn('date_debut', 'text', (c) => c.notNull())
        .addColumn('date_fin', 'text', (c) => c.notNull())
        .addColumn('jours_feries', 'text', (c) => c.notNull().defaultTo('[]'))
        .addColumn('etat', 'text', (c) => c.notNull())
        .addColumn('saisie', 'text', (c) => c.notNull())
        .addColumn('tour_questions', 'integer', (c) => c.notNull().defaultTo(0))
        .addColumn('tache', 'text')
        .addColumn('erreur', 'text')
        .addColumn('etape_erreur', 'text')
        .addColumn('version_courante', 'integer')
        .addColumn('regles_courantes', 'integer')
        .addColumn('duplique_de', 'text')
        .addColumn('cree_le', 'text', (c) => c.notNull())
        .addColumn('maj_le', 'text', (c) => c.notNull())
        .execute();
      await db.schema.createIndex('plans_user').on('plans').columns(['user_id', 'maj_le']).execute();

      await db.schema
        .createTable('plan_messages')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('plan_id', 'text', (c) => c.notNull().references('plans.id').onDelete('cascade'))
        .addColumn('tour', 'integer', (c) => c.notNull())
        .addColumn('role', 'text', (c) => c.notNull())
        .addColumn('type', 'text', (c) => c.notNull())
        .addColumn('contenu', 'text', (c) => c.notNull())
        .addColumn('cree_le', 'text', (c) => c.notNull())
        .execute();
      await db.schema.createIndex('plan_messages_plan').on('plan_messages').column('plan_id').execute();

      await db.schema
        .createTable('plan_rules_versions')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('plan_id', 'text', (c) => c.notNull().references('plans.id').onDelete('cascade'))
        .addColumn('numero', 'integer', (c) => c.notNull())
        .addColumn('contraintes', 'text', (c) => c.notNull())
        .addColumn('origine', 'text', (c) => c.notNull())
        .addColumn('resume', 'text', (c) => c.notNull().defaultTo(''))
        .addColumn('cree_le', 'text', (c) => c.notNull())
        .addUniqueConstraint('plan_rules_unique', ['plan_id', 'numero'])
        .execute();

      await db.schema
        .createTable('plan_versions')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('plan_id', 'text', (c) => c.notNull().references('plans.id').onDelete('cascade'))
        .addColumn('numero', 'integer', (c) => c.notNull())
        .addColumn('regles_numero', 'integer', (c) => c.notNull())
        .addColumn('planning', 'text')
        .addColumn('rapport', 'text')
        .addColumn('statut', 'text', (c) => c.notNull())
        .addColumn('session_codex', 'text')
        .addColumn('relances', 'integer', (c) => c.notNull().defaultTo(0))
        .addColumn('resume', 'text', (c) => c.notNull().defaultTo(''))
        .addColumn('impossible', 'text')
        .addColumn('decision', 'text')
        .addColumn('cree_le', 'text', (c) => c.notNull())
        .addColumn('maj_le', 'text', (c) => c.notNull())
        .addUniqueConstraint('plan_versions_unique', ['plan_id', 'numero'])
        .execute();

      await db.schema
        .createTable('feedback_lessons')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('user_id', 'integer', (c) => c.notNull().references('users.id').onDelete('cascade'))
        .addColumn('plan_id', 'text', (c) => c.references('plans.id').onDelete('set null'))
        .addColumn('plan_version', 'integer')
        .addColumn('titre', 'text', (c) => c.notNull())
        .addColumn('texte_origine', 'text', (c) => c.notNull())
        .addColumn('markdown', 'text', (c) => c.notNull())
        .addColumn('actif', 'integer', (c) => c.notNull().defaultTo(1))
        .addColumn('cree_le', 'text', (c) => c.notNull())
        .addColumn('maj_le', 'text', (c) => c.notNull())
        .execute();
      await db.schema.createIndex('lessons_user').on('feedback_lessons').column('user_id').execute();

      await db.schema
        .createTable('skill_versions')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('fichier', 'text', (c) => c.notNull())
        .addColumn('contenu', 'text', (c) => c.notNull())
        .addColumn('auteur_id', 'integer', (c) => c.references('users.id').onDelete('set null'))
        .addColumn('resume', 'text', (c) => c.notNull())
        .addColumn('cree_le', 'text', (c) => c.notNull())
        .addColumn('active', 'integer', (c) => c.notNull().defaultTo(0))
        .execute();
      await db.schema.createIndex('skill_fichier').on('skill_versions').columns(['fichier', 'active']).execute();

      await db.schema
        .createTable('ai_calls')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('user_id', 'integer', (c) => c.notNull().references('users.id').onDelete('cascade'))
        .addColumn('plan_id', 'text', (c) => c.references('plans.id').onDelete('set null'))
        .addColumn('type', 'text', (c) => c.notNull())
        .addColumn('statut', 'text', (c) => c.notNull())
        .addColumn('modele', 'text', (c) => c.notNull())
        .addColumn('debut', 'text', (c) => c.notNull())
        .addColumn('jour', 'text', (c) => c.notNull())
        .addColumn('fin', 'text')
        .addColumn('duree_ms', 'integer')
        .addColumn('tokens_entree', 'integer', (c) => c.notNull().defaultTo(0))
        .addColumn('tokens_cache', 'integer', (c) => c.notNull().defaultTo(0))
        .addColumn('tokens_sortie', 'integer', (c) => c.notNull().defaultTo(0))
        .addColumn('tokens_raisonnement', 'integer', (c) => c.notNull().defaultTo(0))
        .addColumn('relance_num', 'integer', (c) => c.notNull().defaultTo(0))
        .addColumn('code_erreur', 'text')
        .execute();
      await db.schema.createIndex('ai_calls_jour').on('ai_calls').columns(['jour', 'user_id']).execute();

      await db.schema
        .createTable('settings')
        .addColumn('cle', 'text', (c) => c.primaryKey())
        .addColumn('valeur', 'text', (c) => c.notNull())
        .execute();

      await db.schema
        .createTable('cache')
        .addColumn('cle', 'text', (c) => c.primaryKey())
        .addColumn('valeur', 'text', (c) => c.notNull())
        .addColumn('expire_le', 'text', (c) => c.notNull())
        .execute();
    },
  },
  '002_labo': {
    async up(db: Kysely<unknown>) {
      // Expériences du labo : le skill amputé ou modifié, lancé sur un mini-scénario (admin uniquement).
      await db.schema
        .createTable('labo_experiences')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('user_id', 'integer', (c) => c.notNull().references('users.id').onDelete('cascade'))
        .addColumn('libelle', 'text', (c) => c.notNull())
        .addColumn('retraits', 'text', (c) => c.notNull())
        .addColumn('effort', 'text', (c) => c.notNull())
        .addColumn('statut', 'text', (c) => c.notNull().check(sql`statut in ('en_cours','termine','erreur')`))
        .addColumn('etapes', 'text', (c) => c.notNull().defaultTo('[]'))
        .addColumn('resultat', 'text')
        .addColumn('erreur', 'text')
        .addColumn('cree_le', 'text', (c) => c.notNull())
        .addColumn('maj_le', 'text', (c) => c.notNull())
        .execute();
    },
  },
};
