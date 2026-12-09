import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const ADMIN = { identifiant: process.env.ADMIN_USERNAME || 'admin', motDePasse: process.env.ADMIN_PASSWORD || 'Admin-Local-2026' };
const CAPTURES = !!process.env.CAPTURES;

async function capture(page: Page, nom: string) {
  if (!CAPTURES) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `screenshots/${test.info().project.name}/${nom}.png`, fullPage: true });
}

async function connexion(page: Page, identifiant: string, motDePasse: string) {
  await page.goto('/connexion');
  await page.getByLabel('Identifiant').fill(identifiant);
  await page.getByLabel('Mot de passe').fill(motDePasse);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { name: 'Mes plannings' })).toBeVisible();
}

async function deconnexion(page: Page) {
  await page.getByRole('button', { name: /Menu de/ }).click();
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL(/connexion/);
}

test('parcours complet : invitation → planning vérifié → refus → nouvelle version → .ics', async ({ page }, info) => {
  const suffixe = `${info.project.name.replace(/[^a-z]/g, '')}${Date.now() % 100000}`;
  const membre = { identifiant: `lea${suffixe}`, motDePasse: 'Vacances-Sereines-42' };

  // --- L'admin génère un code d'invitation
  await page.goto('/connexion');
  await capture(page, '01-connexion');
  await connexion(page, ADMIN.identifiant, ADMIN.motDePasse);
  await page.goto('/admin');
  await page.getByLabel('Note (pour qui ?)').fill(`membre ${suffixe}`);
  await page.getByRole('button', { name: 'Générer un code' }).click();
  const code = (await page.getByLabel('Code d\'invitation', { exact: true }).textContent())!.trim();
  expect(code).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
  await capture(page, '02-admin-code');
  await page.getByRole('button', { name: 'C\'est noté' }).click();
  await deconnexion(page);

  // --- Création de compte par invitation
  await page.goto('/inscription');
  await page.getByLabel('Code d\'invitation').fill(code);
  await page.getByLabel('Prénom ou pseudo').fill('Léa');
  await page.getByLabel('Identifiant de connexion').fill(membre.identifiant);
  await page.getByLabel('Mot de passe').fill(membre.motDePasse);
  await capture(page, '03-inscription');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { name: 'Tes prochaines vacances t\'attendent' })).toBeVisible();
  await capture(page, '04-accueil-vide');

  // --- Période : Noël, zone B par défaut
  await page.getByRole('link', { name: 'C\'est parti' }).click();
  await expect(page.getByRole('button', { name: 'Zone B' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /^Noël : du samedi 19 décembre au dimanche 3 janvier inclus, 16 jours/ })).toBeVisible();
  await capture(page, '05-periode');
  await page.getByRole('button', { name: /^Noël :/ }).click();

  // --- Envies
  await expect(page.getByRole('heading', { name: 'Qu\'est-ce que tu veux faire de ces vacances ?' })).toBeVisible();
  await page.getByLabel('Qu\'est-ce que tu veux faire de ces vacances ?').fill('Je dois réviser mes partiels de réseaux et de maths, et acheter les cadeaux.');
  await page.getByRole('button', { name: /Réviser \/ préparer des examens/ }).click();
  await page.locator('.carte-objectif').first().locator('input[type="number"]').fill('12');
  await page.getByRole('button', { name: /Acheter des cadeaux/ }).click();
  await page.locator('.carte-objectif').nth(1).locator('input[type="date"]').fill('2026-12-23');
  await page.getByRole('button', { name: /Sport/ }).click();
  await page.getByRole('button', { name: /Pas avant 9h/ }).click();
  await page.getByRole('button', { name: /Pauses repas protégées/ }).click();
  // Masqué sur mobile (barre d'actions compacte) : on vérifie seulement qu'il est là.
  await expect(page.getByText('Brouillon enregistré ✓')).toBeAttached();
  await capture(page, '06-envies');
  await page.getByRole('button', { name: 'Continuer →' }).click();

  // --- Questions (2 tours max)
  await expect(page.getByRole('button', { name: 'Envoyer mes réponses →' })).toBeVisible();
  await capture(page, '07-questions');
  await page.getByRole('button', { name: 'Non', exact: true }).first().click();
  await page.getByRole('button', { name: 'Passer cette question' }).last().click();
  await page.getByRole('button', { name: 'Envoyer mes réponses →' }).click();

  // --- Règles : texte généré par le code
  await expect(page.getByRole('heading', { name: 'Voici les règles que je vais respecter' })).toBeVisible();
  await expect(page.getByText('Réviser : 12 h au total')).toBeVisible();
  await expect(page.getByText('Rien avant 9h ni après 23h')).toBeVisible();
  await capture(page, '08-regles');
  await page.getByRole('button', { name: /Retirer la règle : 30 min de trajet/ }).click();
  await page.getByRole('button', { name: 'C\'est bon, génère mon planning →' }).click();

  // --- Génération avec progression en direct, puis planning vérifié
  await expect(page.getByRole('heading', { name: /Je construis ton planning/ })).toBeVisible();
  await capture(page, '09-generation');
  await expect(page.getByText(/règles vérifiées/).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.fc-event').first()).toBeVisible();
  await capture(page, '10-planning');

  // Navigation semaine par semaine (Noël = 16 jours, donc 3 tranches de 7 jours).
  await expect(page.getByRole('group', { name: 'Aller à une semaine' }).getByRole('button')).toHaveCount(3);
  await page.getByRole('button', { name: /Semaine 2/ }).click();
  await expect(page.getByRole('button', { name: /Semaine 2/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Une semaine en arrière' }).click();
  await expect(page.getByRole('button', { name: /Semaine 1/ })).toHaveAttribute('aria-pressed', 'true');

  // Détail d'une activité
  await page.locator('.fc-event:not(.etiquette-ferie):not(.fc-bg-event)').first().click();
  await expect(page.getByRole('region', { name: 'Détail de l\'activité' })).toBeVisible();
  await capture(page, '11-detail');
  await page.getByRole('button', { name: 'Fermer le détail' }).click();

  // --- Pas convaincu → leçon → nouvelle version
  await page.getByRole('button', { name: /Pas convaincu/ }).click();
  await page.getByLabel('Ton retour').fill('Trop de révisions le matin tôt, je préfère commencer vers 10h.');
  await capture(page, '12-refus');
  await page.getByRole('button', { name: 'Envoyer mon retour' }).click();
  await expect(page.getByText('C\'est noté pour la suite')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Générer une nouvelle version qui en tient compte' }).click();
  await expect(page.getByText(/Version 2/)).toBeVisible({ timeout: 60_000 });

  // --- Ça me va → export .ics
  await page.getByRole('button', { name: /Ça me va/ }).click();
  await expect(page.getByText('Planning validé 🎉')).toBeVisible();
  await capture(page, '13-valide');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /Ajouter à mon agenda/ }).click()]);
  expect(telechargement.suggestedFilename()).toMatch(/\.ics$/);
  const ics = readFileSync((await telechargement.path())!, 'utf8');
  expect(ics).toContain('BEGIN:VCALENDAR');
  expect(ics).toContain('TZID:Europe/Paris');
  const nbEvenements = (ics.match(/BEGIN:VEVENT/g) ?? []).length;
  expect(nbEvenements).toBeGreaterThan(5);
  expect(new Set([...ics.matchAll(/^UID:(.+)$/gm)].map((m) => m[1])).size).toBe(nbEvenements);

  // --- Accueil avec le planning, onglet Skill & retours
  await page.goto('/');
  await expect(page.locator('.carte-plan')).toHaveCount(1);
  await capture(page, '14-accueil');
  await page.goto('/skill');
  await expect(page.getByText('🔒 Lecture seule')).toBeVisible();
  await capture(page, '15-skill');
  await page.getByRole('button', { name: /Trop de révisions le matin tôt/ }).click();
  await expect(page.getByRole('checkbox')).toBeChecked();
  await capture(page, '16-lecon');
  await page.getByRole('button', { name: '＋ Nouvelle correction' }).click();
  await capture(page, '17-nouvelle-correction');
  await deconnexion(page);
});

test('admin : journal des appels IA et quotas', async ({ page }) => {
  await connexion(page, ADMIN.identifiant, ADMIN.motDePasse);
  await page.goto('/admin');
  await page.getByRole('tab', { name: 'Comptes' }).click();
  await expect(page.getByRole('cell', { name: /admin/ }).first()).toBeVisible();
  await capture(page, '20-admin-comptes');
  await page.getByRole('tab', { name: 'Journal IA' }).click();
  await expect(page.getByText('Appels à Codex par jour et par compte')).toBeVisible();
  await capture(page, '21-admin-journal');
  await page.getByRole('tab', { name: 'Quotas' }).click();
  await expect(page.getByLabel('Actions IA par compte et par jour')).toHaveValue(/^\d+$/);
  await capture(page, '22-admin-quotas');
});

test('skill : outils visibles, page cachée accessible seulement par la commande', async ({ page }) => {
  await connexion(page, ADMIN.identifiant, ADMIN.motDePasse);

  // Les outils de l'IA sont visibles dans Skill & retours.
  await page.goto('/skill');
  await expect(page.getByRole('heading', { name: 'Méthode principale' })).toBeVisible();
  await expect(page.getByText('compatibility', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Le vérificateur/ }).click();
  await expect(page.getByRole('heading', { name: 'Le vérificateur' })).toBeVisible();
  await expect(page.getByText('scripts/verify --planning planning.json --contraintes contraintes.json', { exact: true })).toBeVisible();
  await expect(page.getByText('CHEVAUCHEMENT', { exact: true })).toBeVisible();
  await capture(page, '18-outil-verify');

  // Sans la commande, la page n'existe pas.
  await page.goto('/envers-du-decor');
  await expect(page.getByRole('heading', { name: 'Cette page s\'est perdue en vacances' })).toBeVisible();

  // Avec la commande : le mot secret au clavier (fourni hors dépôt), sinon 7 appuis sur le logo.
  await page.goto('/');
  const mot = process.env.PV_MOT_SECRET;
  if (mot) {
    await page.locator('body').click({ position: { x: 5, y: 300 } });
    await page.keyboard.type(mot, { delay: 30 });
  } else {
    for (let i = 0; i < 7; i++) await page.locator('header .logo').click();
  }
  await expect(page).toHaveURL(/envers-du-decor/);
  await expect(page.getByRole('heading', { name: 'Le skill, pièce par pièce' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Boucle de vérification OBLIGATOIRE' })).toBeVisible();
  await expect(page.getByText('introuvable dans le skill déployé')).toHaveCount(0);
  await capture(page, '19-envers-du-decor');

  // Le labo : retirer une partie du skill et lancer l'expérience (+ un témoin en parallèle).
  await page.getByRole('link', { name: /Le labo/ }).click();
  await expect(page.getByRole('heading', { name: 'Enlève un morceau du skill, regarde ce qui casse' })).toBeVisible();
  await page.getByRole('button', { name: /Sans references\/formats\.md/ }).click();
  await expect(page.getByRole('code').filter({ hasText: 'references/formats.md' })).toBeVisible();
  await page.getByRole('button', { name: /Lancer les 2 expériences/ }).click();
  // Les plus récentes d'abord : la variante, puis le témoin (la base est partagée entre les projets).
  await expect(page.locator('.experience').nth(0).getByRole('heading', { name: 'Sans references/formats.md' })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.experience').nth(1).getByRole('heading', { name: 'Témoin : skill complet' })).toBeVisible();
  await expect(page.locator('.experience').nth(0).locator('.verdict')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.experience').nth(1).locator('.verdict')).toBeVisible({ timeout: 60_000 });
  await capture(page, '20-labo');
});
