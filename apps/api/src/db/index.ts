import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import SQLite from 'better-sqlite3';
import { Kysely, SqliteDialect, sql } from 'kysely';
import { Migrator, type Migration, type MigrationProvider } from 'kysely/migration';
import type { DB } from './types.ts';
import { migrations } from './migrations.ts';

export type Base = Kysely<DB>;

export function ouvrirBase(dataDir: string | ':memory:'): { db: Base; sqlite: SQLite.Database } {
  let fichier = ':memory:';
  if (dataDir !== ':memory:') {
    mkdirSync(dataDir, { recursive: true });
    fichier = join(dataDir, 'planificateur.db');
  }
  const sqlite = new SQLite(fichier);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');
  const db = new Kysely<DB>({ dialect: new SqliteDialect({ database: sqlite }) });
  return { db, sqlite };
}

class Fournisseur implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return migrations;
  }
}

export async function migrer(db: Base): Promise<void> {
  const migrator = new Migrator({ db, provider: new Fournisseur() });
  const { error, results } = await migrator.migrateToLatest();
  for (const r of results ?? []) {
    if (r.status === 'Error') throw new Error(`Migration ${r.migrationName} en échec`);
  }
  if (error) throw error;
}

export const maintenant = () => new Date().toISOString();

export { sql };
