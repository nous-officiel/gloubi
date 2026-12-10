/**
 * La planète : la pesanteur tire vers son centre, et « le haut » dépend de l'endroit où l'on est.
 *
 * Fonctions pures, sans état caché, pour le serveur, la prédiction du client et tout plugin
 * qui a besoin de savoir où est le haut (`import { haut } from "../physics/planete.js"`).
 *
 * Le repère local d'un point : `haut` (s'éloigner du centre) et deux directions « horizontales ».
 * L'horizontale locale (x, z) est celle du monde plat, tournée par la plus courte rotation qui
 * amène +Y sur le haut local. Au pôle nord (au-dessus du centre), c'est exactement le monde
 * plat d'avant ; elle tourne doucement quand on s'en éloigne, et ne se dérègle qu'au pôle sud
 * (juste à l'opposé), où toutes les directions se rejoignent.
 *
 * Tant que `PLANETE` vaut undefined, le monde reste plat (le haut est +Y partout) : on bascule
 * quand le terrain a été enroulé autour de la planète.
 */

export interface Planete {
  /** Centre de la planète (m). */
  x: number;
  y: number;
  z: number;
  /** Rayon au niveau de la mer (m). */
  rayon: number;
}

/**
 * La planète prévue : le niveau de la mer passe par le pôle nord, sous l'archipel, à la hauteur
 * de la mer de l'île sauvage (y = -150). 400 m de rayon : 2,5 km de tour, huit minutes de marche.
 */
export const PLANETE_PREVUE: Planete = { x: 0, y: -550, z: 0, rayon: 400 };

/** La planète du jeu, ou undefined pour un monde plat. */
export const PLANETE: Planete | undefined = undefined;

/** Pesanteur à la surface (m/s²). */
export const G = 9.81;

export interface Vec {
  x: number;
  y: number;
  z: number;
}

/** Le haut local au point (x, y, z), de longueur 1, écrit dans `out`. */
export function haut<T extends Vec>(x: number, y: number, z: number, out: T, p: Planete | undefined = PLANETE): T {
  if (!p) {
    out.x = 0;
    out.y = 1;
    out.z = 0;
    return out;
  }
  const dx = x - p.x;
  const dy = y - p.y;
  const dz = z - p.z;
  const l = Math.hypot(dx, dy, dz);
  if (!(l > 1e-6)) {
    out.x = 0;
    out.y = 1;
    out.z = 0;
    return out;
  }
  out.x = dx / l;
  out.y = dy / l;
  out.z = dz / l;
  return out;
}

/** Altitude au-dessus du niveau de la mer (monde plat : y). */
export function altitude(x: number, y: number, z: number, p: Planete | undefined = PLANETE): number {
  if (!p) return y;
  return Math.hypot(x - p.x, y - p.y, z - p.z) - p.rayon;
}

// 1 + (haut · Y), borné : au pôle sud, le repère tourne vite mais ne donne jamais NaN.
const pres = (u: Vec) => Math.max(1e-4, 1 + u.y);

/**
 * Une direction horizontale locale (x, z) -> le monde, écrite dans `out`.
 * Longueur conservée ; perpendiculaire à `u` (le haut local).
 */
export function versMonde<T extends Vec>(u: Vec, x: number, z: number, out: T): T {
  // Rotation de Rodrigues autour de k = Y × u, appliquée à (x, 0, z).
  const w = -(u.x * x + u.z * z);
  const c = pres(u);
  out.x = x + (u.x * w) / c;
  out.y = w;
  out.z = z + (u.z * w) / c;
  return out;
}

/**
 * Un vecteur du monde -> repère local : `x`, `z` horizontaux (comme `versMonde`), `y` le long du haut.
 * Écrit dans `out`.
 */
export function versLocal<T extends Vec>(u: Vec, v: Vec, out: T): T {
  // Rotation inverse (de u vers Y) : v - k×v + k×(k×v) / (1 + c), avec k = Y × u.
  const ax = u.x * v.y;
  const ay = -(u.x * v.x + u.z * v.z);
  const az = u.z * v.y;
  const c = pres(u);
  const bx = u.x * ay;
  const by = -u.x * ax - u.z * az;
  const bz = u.z * ay;
  const x = v.x - ax + bx / c;
  const y = v.y - ay + by / c;
  const z = v.z - az + bz / c;
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

/**
 * Rotation (quaternion) qui amène +Y sur le haut local `u` : pour poser un objet droit sur la
 * planète, multiplie sa rotation « monde plat » à gauche par celle-ci.
 */
export function redresse<T extends { x: number; y: number; z: number; w: number }>(u: Vec, out: T): T {
  const w = 1 + u.y;
  if (w < 1e-6) {
    // Au pôle sud : un demi-tour autour de X.
    out.x = 1;
    out.y = 0;
    out.z = 0;
    out.w = 0;
    return out;
  }
  const l = Math.hypot(u.z, u.x, w);
  out.x = u.z / l;
  out.y = 0;
  out.z = -u.x / l;
  out.w = w / l;
  return out;
}
