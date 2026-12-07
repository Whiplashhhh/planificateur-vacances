import type { Categorie } from '@pv/schemas';

/** Une couleur par catégorie, assez foncée pour un texte blanc lisible (contraste AA ≥ 4,5:1). */
export const CATEGORIES: Record<Categorie, { label: string; couleur: string; emoji: string }> = {
  revision: { label: 'Révisions', couleur: '#3b55c9', emoji: '📚' },
  projet: { label: 'Projet', couleur: '#6a43d6', emoji: '🛠️' },
  stage: { label: 'Stage / alternance', couleur: '#0f6e78', emoji: '💼' },
  famille: { label: 'Famille', couleur: '#b4235a', emoji: '🏡' },
  amis: { label: 'Amis', couleur: '#b84210', emoji: '🎉' },
  shopping: { label: 'Shopping', couleur: '#a3264f', emoji: '🎁' },
  sport: { label: 'Sport', couleur: '#22773a', emoji: '🏃' },
  repos: { label: 'Repos', couleur: '#52606d', emoji: '😴' },
  voyage: { label: 'Voyage', couleur: '#17639e', emoji: '✈️' },
  administratif: { label: 'Démarches', couleur: '#5b4a8a', emoji: '🗂️' },
  job: { label: 'Job', couleur: '#7f5200', emoji: '💶' },
  loisir: { label: 'Loisirs', couleur: '#8e2fa6', emoji: '🎸' },
  repas: { label: 'Repas', couleur: '#8a4a12', emoji: '🍽️' },
  autre: { label: 'Autre', couleur: '#495057', emoji: '📌' },
};

export const categorie = (c: string) => CATEGORIES[c as Categorie] ?? CATEGORIES.autre;

export const SAISONS: Record<string, { emoji: string; degrade: string; nom: string }> = {
  toussaint: { emoji: '🍂', degrade: 'linear-gradient(135deg, #f6b26b, #c9622b)', nom: 'Toussaint' },
  noel: { emoji: '🎄', degrade: 'linear-gradient(135deg, #3d8f6a, #1f5b47)', nom: 'Noël' },
  hiver: { emoji: '❄️', degrade: 'linear-gradient(135deg, #7fb2e5, #3f6fb6)', nom: 'Hiver' },
  printemps: { emoji: '🌸', degrade: 'linear-gradient(135deg, #f4a6c1, #b65d9b)', nom: 'Printemps' },
  ete: { emoji: '☀️', degrade: 'linear-gradient(135deg, #ffd166, #f08a3e)', nom: 'Été' },
  perso: { emoji: '🗓️', degrade: 'linear-gradient(135deg, #9aa5f5, #5563d6)', nom: 'Personnalisé' },
};
