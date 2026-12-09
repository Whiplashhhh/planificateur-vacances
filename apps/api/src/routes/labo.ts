import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { NOM_VARIANTE, OUTIL_RETIRABLE } from '@pv/schemas/runner';
import { exigerAdmin } from '../auth.ts';
import { EFFORTS_LABO, PROMPT_LABO } from '../labo/labo.ts';
import { SCENARIO_CONTRAINTES, SCENARIO_DEMANDE } from '../labo/scenario.ts';

const corpsExperience = z.object({
  libelle: z.string().trim().min(1).max(120),
  retraits: z.array(z.string().trim().min(1).max(160)).max(30),
  effort: z.enum(EFFORTS_LABO),
  variante: z
    .record(z.string().regex(NOM_VARIANTE, 'Seuls SKILL.md et references/*.md peuvent varier.'), z.string().max(100_000).nullable())
    .refine((v) => Object.keys(v).length <= 10, 'Trop de fichiers.')
    .refine((v) => !(OUTIL_RETIRABLE in v) || v[OUTIL_RETIRABLE] === null, 'L\'outil peut être retiré, jamais remplacé.'),
});

/** Labo de la page cachée : réservé à l'admin (chaque expérience est un vrai appel à Codex). */
export default async function routesLabo(app: FastifyInstance) {
  const { labo } = app.services;

  app.get('/api/labo', async (req) => {
    exigerAdmin(req);
    return { scenario: { demande: SCENARIO_DEMANDE, contraintes: SCENARIO_CONTRAINTES, prompt: PROMPT_LABO }, experiences: await labo.liste() };
  });

  app.post('/api/labo/experiences', async (req) => {
    const admin = exigerAdmin(req);
    const c = corpsExperience.parse(req.body);
    const id = await labo.lancer(admin.id, { libelle: c.libelle, retraits: c.retraits, effort: c.effort, varianteSkill: c.variante });
    return { id };
  });

  app.delete('/api/labo/experiences/:id', async (req) => {
    exigerAdmin(req);
    await labo.supprimer(Number((req.params as { id: string }).id));
    return { ok: true };
  });
}
