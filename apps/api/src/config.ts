import { resolve } from 'node:path';
import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === '1' || v === 'true');

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('0.0.0.0'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  SESSION_SECRET: z.string().min(16).default('dev-secret-a-changer-absolument'),
  DATA_DIR: z.string().default('./data'),
  SKILL_DIR: z.string().default(resolve(import.meta.dirname, '../../../skill/planificateur-vacances')),
  WEB_DIST: z.string().optional(),
  ADMIN_USERNAME: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  RUNNER_URL: z.string().default('http://127.0.0.1:3100'),
  RUNNER_TOKEN: z.string().default('dev-runner-token'),
  CODEX_MODEL_LEGER: z.string().default('gpt-6.2-sol'),
  CODEX_MODEL_PLANNING: z.string().default('gpt-6.2-sol'),
  CODEX_EFFORT_LEGER: z.string().default('low'),
  CODEX_EFFORT_PLANNING: z.string().default('medium'),
  QUOTA_USER_DAILY: z.coerce.number().int().positive().default(20),
  QUOTA_GLOBAL_DAILY: z.coerce.number().int().positive().default(50),
  MAX_CONCURRENT_GLOBAL: z.coerce.number().int().positive().default(2),
  MAX_CONCURRENT_USER: z.coerce.number().int().positive().default(1),
  MAX_RELANCES: z.coerce.number().int().min(0).default(3),
  TIMEOUT_GENERATION_MS: z.coerce.number().int().positive().default(6 * 60_000),
  TIMEOUT_LEGER_MS: z.coerce.number().int().positive().default(90_000),
  CALENDRIER_HORS_LIGNE: bool,
  LOG_LEVEL: z.string().default('info'),
  /** Date « du jour » forcée (tests E2E uniquement). */
  AUJOURDHUI: z.string().optional(),
});

export type Config = z.infer<typeof schema> & { production: boolean; cookieSecure: boolean };

export function chargerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const c = schema.parse(env);
  const production = c.NODE_ENV === 'production';
  if (production && c.SESSION_SECRET.startsWith('dev-')) {
    throw new Error('SESSION_SECRET doit être défini en production.');
  }
  if (production && c.RUNNER_TOKEN.startsWith('dev-')) {
    throw new Error('RUNNER_TOKEN doit être défini en production.');
  }
  return { ...c, production, cookieSecure: c.APP_URL.startsWith('https://') };
}
