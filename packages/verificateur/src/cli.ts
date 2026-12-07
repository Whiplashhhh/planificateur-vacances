/**
 * verify --planning planning.json --contraintes contraintes.json
 *   → rapport JSON sur stdout ; code de sortie 0 si ok, 1 sinon, 2 si erreur d'usage.
 * verify --contraintes contraintes.json
 *   → vérifie seulement contraintes.json (étape de formalisation).
 */
import { readFileSync } from 'node:fs';
import { verifier, verifierContraintes } from './verifier.ts';

function arg(nom: string): string | undefined {
  const i = process.argv.indexOf(nom);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function lire(chemin: string): unknown {
  try {
    return JSON.parse(readFileSync(chemin, 'utf8'));
  } catch (e) {
    const msg = e instanceof SyntaxError ? `JSON invalide : ${e.message}` : `fichier illisible`;
    process.stdout.write(JSON.stringify({ ok: false, checkedRules: 0, errors: [{ ruleId: 'structure', code: 'FICHIER_ILLISIBLE', message: `${chemin} : ${msg}`, eventIds: [] }], warnings: [], coverage: [] }, null, 2) + '\n');
    process.exit(1);
  }
}

const planning = arg('--planning');
const contraintes = arg('--contraintes');
if (process.argv.includes('--help') || !contraintes) {
  process.stderr.write('Usage : verify [--planning planning.json] --contraintes contraintes.json\n');
  process.exit(process.argv.includes('--help') ? 0 : 2);
}
if (!planning) {
  const errors = verifierContraintes(lire(contraintes));
  process.stdout.write(JSON.stringify({ ok: errors.length === 0, errors }, null, 2) + '\n');
  process.exit(errors.length ? 1 : 0);
}
const rapport = verifier(lire(planning), lire(contraintes));
process.stdout.write(JSON.stringify(rapport, null, 2) + '\n');
process.exit(rapport.ok ? 0 : 1);
