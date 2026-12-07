import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql } from 'kysely';
import { exigerConnexion } from '../auth.ts';
import type { Zone } from '../calendrier/index.ts';

export default async function routesDivers(app: FastifyInstance) {
  const { db, calendrier, config } = app.services;

  app.get('/api/health', async (_req, rep) => {
    const base = await sql`select 1`.execute(db).then(() => true, () => false);
    const runner = await fetch(`${config.RUNNER_URL}/sante`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
    // Le runner est informatif : l'appli reste utilisable (consultation, export) sans lui.
    return rep.status(base ? 200 : 503).send({ ok: base, base, runner });
  });

  app.get('/api/calendrier', async (req) => {
    exigerConnexion(req);
    const annees = calendrier.anneesProposees();
    const q = z.object({ annee: z.string().regex(/^\d{4}-\d{4}$/).optional(), zone: z.enum(['A', 'B', 'C']).default('B') }).parse(req.query);
    const annee = q.annee ?? annees[0];
    return { annees, annee, zone: q.zone, periodes: await calendrier.periodes(annee, q.zone as Zone) };
  });

  app.get('/api/calendrier/feries', async (req) => {
    exigerConnexion(req);
    const q = z.object({ debut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), fin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.query);
    return calendrier.joursFeriesEntre(q.debut, q.fin);
  });
}
