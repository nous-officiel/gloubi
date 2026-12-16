/**
 * Géographie de l'archipel, partagée par server.ts (le monde) et client.ts (panneaux, cascades).
 * Fonctions pures : testables sans serveur.
 *
 *                 Tour du Vertige (nord, +z)
 *                        |
 *   Flipper (ouest) — La Place — Champignons (est) ↗ Île Céleste (en l'air)
 *                        |
 *                 Bueno Bank (sud, plugin bueno-bank)
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const GRAVITY = 9.81;

/** Chaque île : centre, hauteur du dessus (`y`), rayon. La Place est le plugin arena. */
export const ILES = {
  place: { x: 0, y: 0, z: 0, r: 24, nom: "La Place", couleur: "#ffffff" },
  tour: { x: 0, y: 0, z: 56, r: 12, nom: "La Tour du Vertige", couleur: "#ffd166" },
  champignons: { x: 58, y: -1, z: 0, r: 13, nom: "L'Île aux Champignons", couleur: "#ef476f" },
  /** L'île est ici, la banque elle-même est le plugin bueno-bank (elle a remplacé la Fosse à Balles). */
  banque: { x: 0, y: 0, z: -56, r: 13, nom: "La Bueno Bank", couleur: "#f4a23c" },
  flipper: { x: -58, y: 0, z: 0, r: 14, nom: "Le Flipper Géant", couleur: "#b388ff" },
  celeste: { x: 31, y: 28, z: -31, r: 8, nom: "L'Île Céleste", couleur: "#8be9ff" },
} as const;

export type NomIle = keyof typeof ILES;

/** Tour du Vertige : un escalier en colimaçon autour d'une colonne. */
export const TOUR = {
  marches: 46,
  montee: 0.72, // hauteur entre deux marches (un saut monte à ~1,8)
  angle: (24 * Math.PI) / 180, // entre deux marches
  rayon: 2.9, // du centre de la colonne au centre d'une marche
  colonne: 3.2, // diamètre
  premiere: 0.6, // dessus de la première marche
};
/** Dessus de la colonne, là où l'on gagne. */
export const SOMMET = TOUR.premiere + (TOUR.marches - 1) * TOUR.montee + 0.7;

/** Champignons rebondissants : dessus du chapeau (`top`) et diamètre. Ils mènent à l'Île Céleste. */
export const CHAMPIGNONS: Array<{ x: number; top: number; z: number; d: number }> = [
  { x: 53, top: 1.8, z: 4, d: 4.6 },
  { x: 60, top: 6.5, z: 0, d: 4.2 },
  { x: 62, top: 11.5, z: -8, d: 4.2 },
  { x: 56, top: 16.5, z: -14, d: 4.2 },
  { x: 48, top: 21.5, z: -18, d: 4.2 },
  { x: 41, top: 25.5, z: -23, d: 4.6 },
];
/** Vitesse verticale donnée par un champignon : on monte d'environ 11 au-dessus du chapeau. */
export const REBOND = Math.sqrt(2 * GRAVITY * 11);

/** Bras tournants (cinématiques) : pivot, demi-longueur, vitesse (rad/s), nombre de bras. */
export const BALAYEURS: Array<{ x: number; z: number; y: number; demi: number; vitesse: number; bras: number }> = [
  { x: -30, z: 0, y: 0, demi: 2.6, vitesse: 1.5, bras: 1 },
  { x: -38, z: 0, y: 0, demi: 2.6, vitesse: -1.9, bras: 1 },
  { x: ILES.flipper.x, z: ILES.flipper.z, y: 0, demi: 4.2, vitesse: 0.9, bras: 2 },
];
/** Hauteur du centre des bras au-dessus de leur sol, et leur épaisseur. */
export const BRAS_Y = 0.7;
export const BRAS_EP = 0.6;

/** Tremplins « Saut de l'Ange » : on y marche, on atterrit au milieu de la Place. */
export const TREMPLINS: Vec3[] = [
  { x: ILES.tour.x, y: SOMMET, z: ILES.tour.z - TOUR.colonne / 2 - 2.6 },
  { x: ILES.celeste.x - 4.6, y: ILES.celeste.y, z: ILES.celeste.z + 4.6 },
];
export const ARRIVEE: Vec3 = { x: 0, y: 0.5, z: 0 };

/** Rotation autour de l'axe vertical (lacet), en quaternion pour `transform`. */
export const yaw = (a: number) => ({ qx: 0, qy: Math.sin(a / 2), qz: 0, qw: Math.cos(a / 2) });

/**
 * Vitesse à donner pour aller de `from` à `to` en `seconds` secondes (balistique, sans frottement).
 */
export function ballistic(from: Vec3, to: Vec3, seconds: number): Vec3 {
  return {
    x: (to.x - from.x) / seconds,
    y: (to.y - from.y + 0.5 * GRAVITY * seconds * seconds) / seconds,
    z: (to.z - from.z) / seconds,
  };
}

/** Position à l'instant `t` d'un objet lancé de `from` à la vitesse `v`. */
export function flight(from: Vec3, v: Vec3, t: number): Vec3 {
  return { x: from.x + v.x * t, y: from.y + v.y * t - 0.5 * GRAVITY * t * t, z: from.z + v.z * t };
}

/**
 * Un bras tournant touche-t-il un joueur (sphère de rayon `r`) ? Renvoie la direction horizontale
 * (normalisée) dans laquelle le bras le pousse, ou null.
 * Le bras est un segment horizontal de demi-longueur `demi`, centré sur le pivot, orienté selon
 * `angle` (lacet), qui tourne à `vitesse` rad/s.
 */
export function sweep(
  p: Vec3,
  pivot: Vec3,
  angle: number,
  demi: number,
  vitesse: number,
  r = 0.5,
): { x: number; z: number } | null {
  if (Math.abs(p.y - pivot.y) > BRAS_EP / 2 + r) return null;
  const dx = p.x - pivot.x;
  const dz = p.z - pivot.z;
  // Axe du bras (lacet `angle` : l'axe local x devient (cos a, -sin a)).
  const ax = Math.cos(angle);
  const az = -Math.sin(angle);
  const along = dx * ax + dz * az;
  const across = -dx * az + dz * ax; // composante perpendiculaire (signée)
  if (Math.abs(along) > demi + r || Math.abs(across) > BRAS_EP / 2 + r) return null;
  // Un point du bras à la distance `along` du pivot avance selon -along·vitesse·(perpendiculaire).
  const side = Math.sign(across) || 1;
  const forward = -Math.sign(vitesse * along) || side;
  if (side !== forward) return null; // le bras s'éloigne : c'est le joueur qui lui court après
  // On pousse perpendiculairement au bras, du côté qui avance, avec un peu d'élan vers l'extérieur.
  const nx = -az * forward + ax * Math.sign(along) * 0.35;
  const nz = ax * forward + az * Math.sign(along) * 0.35;
  const len = Math.hypot(nx, nz) || 1;
  return { x: nx / len, z: nz / len };
}

/** Cascades : un bassin au bord d'une île, l'eau tombe dans la mer de nuages (`dx`, `dz` : vers le vide). */
export const CASCADES: Array<{ x: number; y: number; z: number; dx: number; dz: number; couleur: string }> = [
  { x: ILES.tour.x - ILES.tour.r + 0.3, y: ILES.tour.y, z: ILES.tour.z + 2, dx: -1, dz: 0, couleur: "#7fd8ff" },
  { x: ILES.champignons.x + ILES.champignons.r - 0.3, y: ILES.champignons.y, z: ILES.champignons.z + 4, dx: 1, dz: 0, couleur: "#ff9ff3" },
  { x: ILES.place.x - 10, y: ILES.place.y, z: ILES.place.z - ILES.place.r * 0.92 + 0.3, dx: -0.42, dz: -0.91, couleur: "#7fd8ff" },
];
