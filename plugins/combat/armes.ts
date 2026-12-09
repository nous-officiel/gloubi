/** Les armes (partagé serveur / client). Ajoute la tienne ici : un modèle, un son, et c'est tout. */
export interface Arme {
  nom: string;
  /** Dégâts par balle. */
  degats: number;
  /** Secondes entre deux tirs. */
  cadence: number;
  /** Portée (m). */
  portee: number;
  /** Dispersion (rad, au hasard autour de la visée). */
  dispersion: number;
  /** Tir continu tant que la gâchette est tenue. */
  auto: boolean;
  /** Munitions données en ramassant l'arme. */
  chargeur: number;
  /** Son (preset du plugin son ou paramètres ZzFX). */
  son: string | number[];
}

export const ARMES: Record<string, Arme> = {
  "": { nom: "Poings", degats: 9, cadence: 0.45, portee: 2.4, dispersion: 0, auto: false, chargeur: 0, son: "choc" },
  pistolet: { nom: "Pistolet", degats: 22, cadence: 0.3, portee: 120, dispersion: 0.012, auto: false, chargeur: 24, son: [1.2, 0.05, 420, 0, 0.02, 0.08, 4, 2.2, -8, 0, 0, 0, 0, 1.6, 0, 0.3, 0, 0.6, 0.03] },
  mitraillette: { nom: "Mitraillette", degats: 12, cadence: 0.09, portee: 90, dispersion: 0.04, auto: true, chargeur: 45, son: [0.8, 0.05, 300, 0, 0.01, 0.05, 4, 2, -10, 0, 0, 0, 0, 2, 0, 0.4, 0, 0.5, 0.02] },
  arbalete: { nom: "Arbalète", degats: 75, cadence: 1.1, portee: 220, dispersion: 0, auto: false, chargeur: 8, son: [1.5, 0.05, 160, 0.01, 0.02, 0.15, 0, 0.6, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0.7, 0.05] },
};

/** Ordre des touches 1, 2, 3, 4. */
export const ORDRE = ["", "pistolet", "mitraillette", "arbalete"];

export const PV_MAX = 100;
/** Soin donné par une trousse. */
export const SOIN = 50;
/** Munitions données par une boîte. */
export const BOITE = 30;
/** Distance (m) pour ramasser un objet. */
export const RAMASSE = 1.9;
/** Altitude au-dessus de laquelle personne ne peut blesser ni être blessé (l'archipel). */
export const ZONE_SURE_Y = -40;
