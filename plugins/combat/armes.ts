/** Les armes (partagé serveur / client). Ajoute la tienne ici : un modèle, un son, et c'est tout. */

/** Rareté d'un objet : sa couleur, et ce qu'il « coûte » dans un budget de butin (plugin boss). */
export type Rarete = "commune" | "rare" | "epique" | "unique";
export const RARETES: Record<Rarete, { nom: string; couleur: string; valeur: number }> = {
  commune: { nom: "commune", couleur: "#e0e0e0", valeur: 1 },
  rare: { nom: "rare", couleur: "#4da6ff", valeur: 2 },
  epique: { nom: "épique", couleur: "#c07bff", valeur: 4 },
  unique: { nom: "unique", couleur: "#ffb000", valeur: 8 },
};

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
  /** Rareté (la puissance, c'est `degats`). */
  rarete: Rarete;
  /** Ne consomme pas de munitions (arme de mêlée, objet magique). */
  sansMunitions?: boolean;
  /** Explose à l'impact : rayon (m). Les dégâts baissent jusqu'à moitié au bord. */
  explosion?: number;
  /** Chaque tir réussi d'affilée sans être blessé ajoute ce bonus aux dégâts (0,08 = +8 %, 12 fois au plus). */
  serie?: number;
  /** Ralentit ce qu'elle touche pendant tant de secondes (les boss l'écoutent : `combat:degats`). */
  ralentit?: number;
  /**
   * Pas de tir : une onde autour du porteur, de ce rayon (m). Elle soigne les joueurs proches de
   * `soigne` pv (lui compris) et repousse et blesse (de `degats`) ce qui n'est pas un joueur.
   */
  onde?: number;
  soigne?: number;
}

export const ARMES: Record<string, Arme> = {
  "": { nom: "Poings", degats: 9, cadence: 0.45, portee: 2.4, dispersion: 0, auto: false, chargeur: 0, son: "choc", rarete: "commune", sansMunitions: true },
  pistolet: { nom: "Pistolet", degats: 22, cadence: 0.3, portee: 120, dispersion: 0.012, auto: false, chargeur: 24, son: [1.2, 0.05, 420, 0, 0.02, 0.08, 4, 2.2, -8, 0, 0, 0, 0, 1.6, 0, 0.3, 0, 0.6, 0.03], rarete: "commune" },
  mitraillette: { nom: "Mitraillette", degats: 12, cadence: 0.09, portee: 90, dispersion: 0.04, auto: true, chargeur: 45, son: [0.8, 0.05, 300, 0, 0.01, 0.05, 4, 2, -10, 0, 0, 0, 0, 2, 0, 0.4, 0, 0.5, 0.02], rarete: "rare" },
  arbalete: { nom: "Arbalète", degats: 75, cadence: 1.1, portee: 220, dispersion: 0, auto: false, chargeur: 8, son: [1.5, 0.05, 160, 0.01, 0.02, 0.15, 0, 0.6, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0.7, 0.05], rarete: "epique" },
  // Objets uniques du Maestro Baguette (plugin maestro) : on ne les trouve qu'en battant un boss.
  baguette: {
    nom: "Baguette du Maestro", degats: 26, cadence: 0.55, portee: 90, dispersion: 0.006, auto: false, chargeur: 30,
    son: [1.1, 0.05, 880, 0.01, 0.05, 0.25, 0, 1.8, 0, 0, 220, 0.04, 0.05, 0, 0, 0, 0, 0.7, 0.05], rarete: "unique", explosion: 3, serie: 0.08,
  },
  violon: {
    nom: "Violon Fantôme", degats: 38, cadence: 0.5, portee: 3.2, dispersion: 0, auto: false, chargeur: 0,
    son: [1, 0.05, 520, 0.02, 0.12, 0.2, 2, 0.6, 0, 0, 0, 0, 0.08, 0.1, 0, 0, 0, 0.6, 0.06], rarete: "unique", sansMunitions: true, ralentit: 2.5,
  },
  diapason: {
    nom: "Diapason Brisé", degats: 30, cadence: 6, portee: 0, dispersion: 0, auto: false, chargeur: 0,
    son: [1.2, 0, 440, 0.02, 0.4, 0.6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.9, 0.1], rarete: "unique", sansMunitions: true, onde: 7, soigne: 20,
  },
};

/**
 * Ce qu'on porte sur soi sans le tenir en main (sac.atours). `protection` : part des dégâts
 * évitée ; `rideau` : après un coup, intouchable pendant tant de secondes (au plus une fois toutes les 5 s).
 */
export interface Atour {
  nom: string;
  rarete: Rarete;
  protection: number;
  rideau: number;
}
export const ATOURS: Record<string, Atour> = {
  cape: { nom: "Cape du Rideau", rarete: "unique", protection: 0.3, rideau: 1.5 },
};

/** Ce que vaut un objet ramassable (arme, atour, soin, munitions) dans un budget de butin. */
export function valeur(sorte: string): number {
  const r = ARMES[sorte]?.rarete ?? ATOURS[sorte]?.rarete;
  return r ? RARETES[r].valeur : 1;
}

/** Ordre des touches 1, 2, 3… (les objets uniques ne s'affichent que si on les a). */
export const ORDRE = ["", "pistolet", "mitraillette", "arbalete", "baguette", "violon", "diapason"];

export const PV_MAX = 100;
/** Soin donné par une trousse. */
export const SOIN = 50;
/** Munitions données par une boîte. */
export const BOITE = 30;
/** Distance (m) pour ramasser un objet. */
export const RAMASSE = 1.9;
/** Altitude au-dessus de laquelle personne ne peut blesser ni être blessé (l'archipel). */
export const ZONE_SURE_Y = -40;
