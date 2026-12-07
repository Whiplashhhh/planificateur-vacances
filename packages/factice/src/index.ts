/**
 * Faux Codex. Reproduit le contrat du runner (événements --json puis résultat final) avec des
 * réponses réalistes, sans appel réseau. Déclencheurs de test dans le texte libre de l'utilisateur :
 *   #impossible → la génération répond « impossible » ;  #relance → la première génération est fausse.
 */
import type { Contraintes, Regle, SortieGeneration, SortieQuestions } from '@pv/schemas';
import { OBJECTIFS_PREDEFINIS } from '@pv/schemas/saisie';
import type { FinExecution, RequeteExecution } from '@pv/schemas/runner';
import { verifier } from '@pv/verificateur';
import { planifier } from './planificateur.ts';

type Emettre = (e: Record<string, unknown>) => void;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Demande {
  periode: { start: string; end: string; joursFeries: { date: string; nom: string }[] };
  texteLibre: string;
  objectifs: { id: string; type: string; categorieSuggeree: string; label: string; details: string; dureeTotaleMinutes: number | null; nombreDeFois: number | null; echeance: string | null }[];
  contraintes: { type: string; label: string; debut: string | null; fin: string | null }[];
  echanges: { tour: number; question: string; reponse: string }[];
  regles_actuelles: Contraintes | null;
  modification: string | null;
  retour: string | null;
}

const sessions = new Map<string, { contraintes: Contraintes; demande: Demande }>();

function fin(partiel: Partial<FinExecution>): FinExecution {
  return {
    t: 'fin', ok: true, sortie: null, fichiers: {}, sessionId: null, dureeMs: 1200,
    usage: { entree: 12000, cache: 9000, sortie: 600, raisonnement: 200 }, erreur: null, ...partiel,
  };
}

function questions(d: Demande, tour: number): SortieQuestions {
  if (tour > 1) return { ready: true, intro: 'Merci, j\'ai tout ce qu\'il me faut !', questions: [] };
  const q: SortieQuestions['questions'] = [];
  const types = new Set(d.objectifs.map((o) => o.type));
  const dit = (mot: RegExp) => mot.test(d.texteLibre) || d.contraintes.some((c) => mot.test(c.label));
  if (!dit(/9h|lève|lever|matin/i)) q.push({ id: 'q-lever', texte: 'À quelle heure tu te lèves en vacances ?', raison: 'Pour ne rien te placer trop tôt.', suggestions: ['Vers 8h', 'Vers 9h', 'Vers 10h'] });
  if (d.periode.joursFeries.length && !d.contraintes.some((c) => c.type === 'pas_travail_feries')) {
    q.push({ id: 'q-feries', texte: `Es-tu d'accord pour travailler les jours fériés (${d.periode.joursFeries.map((j) => j.date.slice(8, 10) + '/' + j.date.slice(5, 7)).join(', ')}) ?`, raison: 'Pour éviter de te placer des révisions un jour de fête.', suggestions: ['Oui', 'Non', 'Peu importe'] });
  }
  const rev = d.objectifs.find((o) => o.type === 'reviser');
  if (rev && !rev.dureeTotaleMinutes) q.push({ id: 'q-volume', texte: 'Combien d\'heures de révision au total te semblent réalistes ?', raison: 'Pour répartir les révisions sans te surcharger.', suggestions: ['10 h', '15 h', '20 h'] });
  if (types.has('cadeaux') && !d.objectifs.find((o) => o.type === 'cadeaux')?.echeance) q.push({ id: 'q-cadeaux', texte: 'Les cadeaux doivent être achetés avant quelle date ?', raison: 'Pour caler les achats avec un peu de marge.', suggestions: ['Avant le 23', 'Avant le 24', 'Peu importe'] });
  q.push({ id: 'q-fixes', texte: 'Tu as des rendez-vous ou des événements déjà fixés ? Quand ?', raison: 'Pour les placer en premier et organiser le reste autour.', suggestions: ['Non, rien', 'Oui'] });
  if (q.length < 3) q.push({ id: 'q-deplacement', texte: 'Tu pars quelque part pendant ces vacances ? Quand ?', raison: 'Pour ne rien te prévoir pendant ton absence.', suggestions: ['Non', 'Oui'] });
  return { ready: false, intro: 'Quelques questions pour bien caler ton planning :', questions: q.slice(0, 6) };
}

function heure(reponse: string): string | null {
  const m = reponse.match(/(\d{1,2})\s*h\s*(\d{2})?/i);
  if (!m) return null;
  const h = Math.min(23, Number(m[1]));
  return `${String(h).padStart(2, '0')}:${m[2] ?? '00'}`;
}

function formaliser(d: Demande): { contraintes: Contraintes; hypotheses: string[] } {
  if (d.regles_actuelles && d.modification) {
    const c = structuredClone(d.regles_actuelles);
    c.nonVerifiable.push({ texte: d.modification.slice(0, 400) });
    return { contraintes: c, hypotheses: ['(Mode factice) La modification est notée comme souhait non vérifié.'] };
  }
  const hypotheses: string[] = [];
  const r: Regle[] = [
    { id: 'r-periode', type: 'periode', params: {}, severity: 'bloquant', source: 'defaut', label: 'Dans les vacances' },
    { id: 'r-chevauchement', type: 'pas_de_chevauchement', params: {}, severity: 'bloquant', source: 'defaut', label: 'Pas de chevauchement' },
    { id: 'r-rev-horaires', type: 'fenetre_categorie', params: { categorie: 'revision', debut: '08:00', fin: '22:00' }, severity: 'bloquant', source: 'defaut', label: 'Révisions en journée' },
    { id: 'r-rev-blocs', type: 'duree_bloc', params: { categorie: 'revision', min: 45, max: 180 }, severity: 'bloquant', source: 'defaut', label: 'Blocs de révision' },
    { id: 'r-shopping-horaires', type: 'fenetre_categorie', params: { categorie: 'shopping', debut: '10:00', fin: '19:00', joursInterdits: ['dimanche'] }, severity: 'bloquant', source: 'defaut', label: 'Heures d\'ouverture' },
    { id: 'r-shopping-duree', type: 'duree_bloc', params: { categorie: 'shopping', min: 90 }, severity: 'bloquant', source: 'defaut', label: 'Shopping 1h30 min' },
    { id: 'r-amis-duree', type: 'duree_bloc', params: { categorie: 'amis', min: 120 }, severity: 'bloquant', source: 'defaut', label: 'Sorties 2h min' },
    { id: 'r-pauses', type: 'pause_apres_travail', params: { maxContinuMinutes: 120, pauseMinutes: 15 }, severity: 'bloquant', source: 'defaut', label: 'Pauses' },
    { id: 'r-trajet', type: 'trajet_entre_lieux', params: { minutes: 30 }, severity: 'conseil', source: 'defaut', label: 'Trajets' },
  ];
  const lever = d.echanges.find((e) => /lève|lever/i.test(e.question));
  let debut = '08:00';
  let fin = '23:00';
  if (lever && heure(lever.reponse)) debut = heure(lever.reponse)!;
  for (const c of d.contraintes) {
    if (c.type === 'pas_avant_9h' && debut < '09:00') debut = '09:00';
    if (c.type === 'rien_apres_22h') fin = '22:00';
    if (c.type === 'max_4h') r.push({ id: 'r-max-jour', type: 'max_par_jour', params: { categories: ['revision', 'projet', 'stage', 'job', 'administratif'], minutes: 240 }, severity: 'bloquant', source: 'utilisateur', label: 'Max 4h par jour' });
    if (c.type === 'jour_off') r.push({ id: 'r-jour-off', type: 'jours_off', params: { minParSemaine: 1 }, severity: 'bloquant', source: 'utilisateur', label: 'Un jour off' });
    if (c.type === 'repas') r.push({ id: 'r-repas', type: 'repas_proteges', params: { creneaux: [['12:00', '13:30'], ['19:00', '20:30']], minutesLibres: 45 }, severity: 'bloquant', source: 'utilisateur', label: 'Repas protégés' });
    if (c.type === 'weekends_libres') {
      for (const cat of ['revision', 'projet'] as const) r.push({ id: `r-weekend-${cat}`, type: 'fenetre_categorie', params: { categorie: cat, debut: '00:00', fin: '24:00', joursInterdits: ['samedi', 'dimanche'] }, severity: 'bloquant', source: 'utilisateur', label: 'Week-ends libres' });
    }
    if (c.type === 'absent' && c.debut && c.fin) {
      const finJ = new Date(`${c.fin}T12:00:00Z`);
      finJ.setUTCDate(finJ.getUTCDate() + 1);
      r.push({ id: 'r-absent', type: 'indisponibilite', params: { start: `${c.debut}T00:00:00${off(c.debut)}`, end: `${finJ.toISOString().slice(0, 10)}T00:00:00${off(finJ.toISOString().slice(0, 10))}`, motif: 'absent' }, severity: 'bloquant', source: 'utilisateur', label: 'Absence' });
    }
  }
  r.push({ id: 'r-plage', type: 'fenetre_journaliere', params: { debut, fin }, severity: 'bloquant', source: 'utilisateur', label: 'Plage horaire' });
  const feries = d.echanges.find((e) => /férié/i.test(e.question));
  const travailFeries = !!feries && /^oui/i.test(feries.reponse.trim());
  r.push({ id: 'r-feries', type: 'jours_feries', params: { travailAutorise: travailFeries }, severity: 'bloquant', source: feries ? 'utilisateur' : 'defaut', label: 'Jours fériés' });

  const goals: Contraintes['goals'] = [];
  for (const o of d.objectifs) {
    const cat = (OBJECTIFS_PREDEFINIS.find((p) => p.type === o.type)?.categorie ?? 'autre') as Contraintes['goals'][number]['category'];
    goals.push({ id: o.id, label: o.label.slice(0, 80), category: cat });
    let minutes = o.dureeTotaleMinutes;
    const vol = d.echanges.find((e) => /heures de révision/i.test(e.question));
    if (!minutes && o.type === 'reviser' && vol) {
      const h = Number(vol.reponse.match(/\d+/)?.[0]);
      if (h) minutes = h * 60;
    }
    if (!minutes && o.type === 'reviser') {
      minutes = 600;
      hypotheses.push('Je suis parti sur 10 h de révisions au total.');
    }
    if (minutes) r.push({ id: `r-vol-${o.id}`, type: 'volume_objectif', params: { goalId: o.id, totalMinutes: minutes }, severity: 'bloquant', source: 'utilisateur', label: `${o.label} : volume` });
    else r.push({ id: `r-vol-${o.id}`, type: 'volume_objectif', params: { goalId: o.id, occurrences: o.nombreDeFois ?? (o.type === 'sport' ? 3 : o.type === 'amis' ? 2 : 1) }, severity: 'bloquant', source: 'utilisateur', label: `${o.label} : nombre de fois` });
    if (o.echeance) r.push({ id: `r-ech-${o.id}`, type: 'echeance', params: { goalId: o.id, avant: `${o.echeance}T19:00:00${off(o.echeance)}` }, severity: 'bloquant', source: 'utilisateur', label: `${o.label} : échéance` });
  }
  if (!goals.length) {
    goals.push({ id: 'goal-repos', label: 'Me reposer', category: 'repos' });
    r.push({ id: 'r-vol-goal-repos', type: 'volume_objectif', params: { goalId: 'goal-repos', occurrences: 2 }, severity: 'bloquant', source: 'utilisateur', label: 'Repos' });
  }
  const nonVerifiable = d.texteLibre.trim() ? [{ texte: `Tenir compte de : « ${d.texteLibre.trim().slice(0, 300)} »` }] : [];
  return {
    contraintes: { schemaVersion: 1, timezone: 'Europe/Paris', period: { start: d.periode.start, end: d.periode.end }, joursFeries: d.periode.joursFeries, goals, regles: r, nonVerifiable },
    hypotheses,
  };
}

/** Décalage de Paris pour une date (heure d'été du dernier dimanche de mars au dernier dimanche d'octobre). */
function off(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const y = d.getUTCFullYear();
  const dernierDimanche = (m: number) => {
    const x = new Date(Date.UTC(y, m + 1, 0));
    x.setUTCDate(x.getUTCDate() - x.getUTCDay());
    return x;
  };
  return d >= dernierDimanche(2) && d < dernierDimanche(9) ? '+02:00' : '+01:00';
}

async function simulerGeneration(emettre: Emettre, rapports: { ok: boolean; errors: { code: string }[] }[], delai: number) {
  emettre({ type: 'item.started', item: { type: 'command_execution', command: 'cat contraintes.json lecons/*.md' } });
  await pause(delai);
  emettre({ type: 'item.started', item: { type: 'file_change', changes: [{ path: 'planning.json', kind: 'add' }] } });
  await pause(delai);
  for (const r of rapports) {
    emettre({ type: 'item.started', item: { type: 'command_execution', command: '.agents/skills/planificateur-vacances/scripts/verify --planning planning.json --contraintes contraintes.json' } });
    await pause(delai);
    emettre({ type: 'item.completed', item: { type: 'command_execution', command: 'scripts/verify', aggregated_output: JSON.stringify(r), exit_code: r.ok ? 0 : 1 } });
    await pause(delai);
  }
}

export async function executerFactice(req: RequeteExecution, emettre: Emettre, options: { delaiMs?: number } = {}): Promise<FinExecution> {
  const delai = options.delaiMs ?? 400;
  const sessionId = req.reprendreSession ?? `factice-${req.id}`;
  emettre({ type: 'thread.started', thread_id: sessionId });
  emettre({ type: 'turn.started' });
  await pause(delai);
  const demande = req.entrees['demande.json'] ? (JSON.parse(req.entrees['demande.json']) as Demande) : sessions.get(sessionId)?.demande;
  const termine = (partiel: Partial<FinExecution>) => {
    emettre({ type: 'turn.completed', usage: { input_tokens: 12000, cached_input_tokens: 9000, output_tokens: 600, reasoning_output_tokens: 200 } });
    return fin({ sessionId, ...partiel });
  };

  switch (req.type) {
    case 'questions': {
      emettre({ type: 'item.started', item: { type: 'command_execution', command: 'cat demande.json' } });
      await pause(delai);
      const tour = Number(req.prompt.match(/tour (\d)/)?.[1] ?? 1);
      return termine({ sortie: questions(demande!, tour) });
    }
    case 'formalisation': {
      emettre({ type: 'item.started', item: { type: 'file_change', changes: [{ path: 'contraintes.json', kind: 'add' }] } });
      await pause(delai);
      const { contraintes, hypotheses } = formaliser(demande!);
      emettre({ type: 'item.completed', item: { type: 'command_execution', command: 'scripts/verify --contraintes contraintes.json', aggregated_output: '{"ok":true,"errors":[]}', exit_code: 0 } });
      return termine({ sortie: { statut: 'ok', resume: `${contraintes.regles.length} règles prêtes.`, hypotheses }, fichiers: { 'contraintes.json': JSON.stringify(contraintes) } });
    }
    case 'generation':
    case 'relance': {
      const contraintes = req.entrees['contraintes.json'] ? (JSON.parse(req.entrees['contraintes.json']) as Contraintes) : sessions.get(sessionId)?.contraintes;
      if (!contraintes || !demande) return termine({ ok: false, erreur: { code: 'CODEX_ECHEC', message: 'Session factice inconnue' } });
      sessions.set(sessionId, { contraintes, demande });
      if (demande.texteLibre.includes('#impossible') && req.espace.endsWith('-g1')) {
        const vol = contraintes.regles.find((r) => r.type === 'volume_objectif' && r.params.totalMinutes);
        const sortie: SortieGeneration = {
          statut: 'impossible',
          resume: '',
          explication: 'Avec tes règles, il n\'y a pas assez de créneaux pour tout caser : il faudrait travailler plus de 4 h par jour.',
          assouplissements: vol?.type === 'volume_objectif'
            ? [
                { label: `Passer à ${Math.round(vol.params.totalMinutes! / 120)} h`, description: 'Diviser le volume par deux.', operations: [{ op: 'modifier' as const, ruleId: vol.id, paramsJson: JSON.stringify({ goalId: vol.params.goalId, totalMinutes: Math.round(vol.params.totalMinutes! / 2) }) }] },
                { label: 'Retirer la limite par jour', description: 'Autoriser des journées plus chargées.', operations: contraintes.regles.filter((r) => r.type === 'max_par_jour').map((r) => ({ op: 'supprimer' as const, ruleId: r.id, paramsJson: null })) },
              ].filter((a) => a.operations.length)
            : [],
        };
        demande.texteLibre = demande.texteLibre.replace('#impossible', '');
        return termine({ sortie });
      }
      const { planning, manque } = planifier(contraintes);
      if (manque.length && req.type === 'generation') {
        const m = manque[0];
        const regle = contraintes.regles.find((r) => r.type === 'volume_objectif' && r.params.goalId === m.goalId);
        return termine({
          sortie: {
            statut: 'impossible', resume: '',
            explication: `Je n'arrive pas à tout caser pour « ${m.label} » avec tes règles actuelles.`,
            assouplissements: regle?.type === 'volume_objectif' && regle.params.totalMinutes
              ? [{ label: `Viser ${Math.floor(m.minutesPlacees / 60)} h`, description: 'Le maximum qui rentre avec tes règles.', operations: [{ op: 'modifier', ruleId: regle.id, paramsJson: JSON.stringify({ goalId: m.goalId, totalMinutes: Math.max(60, Math.floor(m.minutesPlacees / 60) * 60) }) }] }]
              : [],
          } satisfies SortieGeneration,
        });
      }
      // #relance : la première génération rend volontairement un planning avec un chevauchement.
      if (demande.texteLibre.includes('#relance') && req.type === 'generation' && planning.events.length >= 2) {
        const [a, b] = planning.events;
        const faux = { ...planning, events: [{ ...b, start: a.start, end: a.end }, ...planning.events.slice(1)] };
        await simulerGeneration(emettre, [verifier(planning, contraintes)], delai);
        return termine({ sortie: { statut: 'ok', resume: planning.summary, explication: '', assouplissements: [] }, fichiers: { 'planning.json': JSON.stringify(faux) } });
      }
      const rapportFaux = { ok: false, errors: [{ code: 'CHEVAUCHEMENT' }, { code: 'CHEVAUCHEMENT' }, { code: 'TRAVAIL_JOUR_FERIE' }] };
      await simulerGeneration(emettre, req.type === 'generation' ? [rapportFaux, verifier(planning, contraintes)] : [verifier(planning, contraintes)], delai);
      return termine({ sortie: { statut: 'ok', resume: planning.summary, explication: '', assouplissements: [] }, fichiers: { 'planning.json': JSON.stringify(planning) } });
    }
    case 'lecon': {
      const texte = demande?.retour ?? '';
      const titre = texte.split(/[.!?\n]/)[0].slice(0, 60) || 'Retour sur le planning';
      const date = new Date().toISOString().slice(0, 10);
      const regle = `Tenir compte de ce retour : ${texte.slice(0, 200)}`;
      return termine({
        sortie: {
          titre, probleme: texte.slice(0, 300), regle,
          markdown: `# ${titre}\n\n- **Date** : ${date}\n\n## Ce qui n'allait pas\n${texte}\n\n## Règle à appliquer à l'avenir\n${regle}\n\n## Retour d'origine\n> ${texte.split('\n').join('\n> ')}\n`,
        },
      });
    }
    case 'edition_skill': {
      const actuel = req.entrees['fichier-actuel.md'] ?? '';
      const { demande: dem } = JSON.parse(req.entrees['demande.json'] ?? '{}') as { demande?: string };
      const contenu = actuel.trim()
        ? `${actuel.trimEnd()}\n\n## Ajout demandé\n\n${dem ?? ''}\n`
        : `# ${(dem ?? 'Correction').slice(0, 60)}\n\nQuand tu planifies, tiens compte de ceci : ${dem ?? ''}\n`;
      return termine({ sortie: { contenu, resume: `${actuel.trim() ? 'Ajout' : 'Nouvelle correction'} : ${(dem ?? '').slice(0, 80)}` } });
    }
  }
}

export { planifier };
