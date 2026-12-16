/**
 * Le gros caca : sa place, sa forme et ses règles. Données et fonctions pures, partagées par
 * server.ts (qui le bâtit et sent qui marche dedans) et client.ts (mouches, fumets).
 */

/**
 * Où il trône : sur la Place, au sud du point d'apparition (on apparaît dans un carré de 6 m autour
 * du centre), entre le chemin de la Bueno Bank et Gloubinette, à l'écart du standard téléphonique.
 */
export const CACA = { x: -3, z: -10.5 };

export const MARRON = "#6b3e1f";
export const MARRON_CLAIR = "#83502a";

/**
 * Les étages, du bas vers le haut : un boudin (tore) de diamètre `d` et d'épaisseur `e`, posé à
 * `y` (son centre), plus un bouchon (ellipsoïde) qui comble le trou du milieu.
 */
export interface Etage {
  y: number;
  d: number;
  e: number;
}

export const ETAGES: Etage[] = (() => {
  const brut: Array<[number, number]> = [
    [4.2, 1.7],
    [3.4, 1.45],
    [2.5, 1.2],
    [1.6, 0.95],
  ];
  const etages: Etage[] = [];
  let y = 0;
  for (const [d, e] of brut) {
    // Chaque boudin s'enfonce d'un quart dans celui du dessous.
    const centre = etages.length === 0 ? e / 2 : y + e / 2 - e * 0.25;
    etages.push({ y: centre, d, e });
    y = centre + e / 2;
  }
  return etages;
})();

/** La pointe, tortillée, au sommet. */
export const POINTE = { y: ETAGES[ETAGES.length - 1]!.y + 0.75, d: 0.9, h: 1.1 };

/** Hauteur totale (m). */
export const HAUTEUR = POINTE.y + POINTE.h / 2;

/** Rayon au sol (m). */
export const RAYON = ETAGES[0]!.d / 2;

/** Combien de temps (s) on pue après avoir marché dedans. */
export const PUANTEUR = 30;

/** À moins de cette distance (m, centre à centre) d'un joueur qui pue, on se met à puer. */
export const CONTAGION = 1.4;

/** Rayon d'un joueur (sa sphère fait 1 m de diamètre). */
const RAYON_JOUEUR = 0.5;

/**
 * Le joueur en (x, y, z) touche-t-il le caca ? Le caca, vu comme une pile de cylindres (un par
 * étage), et le joueur comme une sphère : on regarde s'il frôle un étage, de côté ou par-dessus.
 */
export function touche(x: number, y: number, z: number): boolean {
  const r = Math.hypot(x - CACA.x, z - CACA.z);
  const marge = RAYON_JOUEUR + 0.15;
  for (const e of ETAGES) {
    if (r <= e.d / 2 + marge && y >= e.y - e.e / 2 - marge && y <= e.y + e.e / 2 + marge) return true;
  }
  return r <= POINTE.d / 2 + marge && y >= POINTE.y - POINTE.h / 2 && y <= HAUTEUR + marge;
}

/**
 * La puanteur se refile : un joueur qui pue (`reste` secondes) passe la moitié de sa puanteur à
 * celui qu'il colle, si c'est plus que ce que l'autre a déjà. Elle s'éteint donc toute seule.
 */
export function contagion(source: number, cible: number): number {
  const passe = source / 2;
  return passe > cible && passe >= 1 ? passe : cible;
}
