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
 * Sans `PLANETE` (null), le monde serait plat (le haut est +Y partout) : toutes ces
 * fonctions redeviennent l'identité.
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

/** La planète du jeu, ou null pour un monde plat. */
export const PLANETE: Planete | null = PLANETE_PREVUE;

/**
 * Au-delà de LOIN × rayon du centre, on est « hors du monde » : une poche plate (pesanteur vers
 * -Y, rien n'est converti), pour les salles où l'on se téléporte (le boss y joue ses
 * représentations). Rien de la planète ni de son ciel n'y monte.
 */
export const LOIN = 2.5;
const horsDuMonde = (x: number, y: number, z: number, p: Planete) => Math.hypot(x - p.x, y - p.y, z - p.z) > p.rayon * LOIN;

/** Pesanteur à la surface (m/s²). */
export const G = 9.81;

export interface Vec {
  x: number;
  y: number;
  z: number;
}

/** Le haut local au point (x, y, z), de longueur 1, écrit dans `out`. */
export function haut<T extends Vec>(x: number, y: number, z: number, out: T, p: Planete | null = PLANETE): T {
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
  if (!(l > 1e-6) || l > p.rayon * LOIN) {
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
export function altitude(x: number, y: number, z: number, p: Planete | null = PLANETE): number {
  if (!p || horsDuMonde(x, y, z, p)) return y - (p ? pole(p) : 0);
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

// --- Du monde plat à la planète -------------------------------------------------------------------
//
// Tout ce qui a été construit pour le monde plat (l'île, ses maisons, l'archipel) se pose sur la
// planète par une carte : le point (x, z) de la carte est à la distance hypot(x, z) du pôle nord,
// mesurée le long du sol, dans la direction atan2(z, x) (projection azimutale équidistante).
// L'altitude au-dessus de la mer est `y - pole(p)`. Un objet rigide (une maison, une île de
// l'archipel) se pose d'un bloc autour de son ancre : il ne se déforme pas.

/** Le y du monde plat qui correspond au niveau de la mer (le pôle nord de la planète). */
export const pole = (p: Planete) => p.y + p.rayon;

export interface Pose {
  x: number;
  y: number;
  z: number;
  qx?: number;
  qy?: number;
  qz?: number;
  qw?: number;
}

/** Le point (x, y, z) du monde plat, sur la planète (sans rotation). Écrit dans `out`. */
export function surPlanete<T extends Vec>(x: number, y: number, z: number, out: T, p: Planete | null = PLANETE): T {
  if (!p) {
    out.x = x;
    out.y = y;
    out.z = z;
    return out;
  }
  const d = Math.hypot(x, z);
  const t = d / p.rayon;
  const r = p.rayon + y - pole(p);
  const s = d > 1e-9 ? Math.sin(t) / d : 1 / p.rayon;
  out.x = p.x + r * s * x;
  out.y = p.y + r * Math.cos(t);
  out.z = p.z + r * s * z;
  return out;
}

/** L'inverse de `surPlanete` : le point de la planète (x, y, z), sur la carte plate. Écrit dans `out`. */
export function surCarte<T extends Vec>(x: number, y: number, z: number, out: T, p: Planete | null = PLANETE): T {
  if (!p || horsDuMonde(x, y, z, p)) {
    out.x = x;
    out.y = y;
    out.z = z;
    return out;
  }
  const dx = x - p.x;
  const dy = y - p.y;
  const dz = z - p.z;
  const r = Math.hypot(dx, dy, dz);
  const h = Math.hypot(dx, dz);
  const t = Math.atan2(h, dy);
  const d = t * p.rayon;
  out.x = h > 1e-9 ? (dx / h) * d : 0;
  out.y = pole(p) + r - p.rayon;
  out.z = h > 1e-9 ? (dz / h) * d : 0;
  return out;
}

type Quat = { x: number; y: number; z: number; w: number };
const mul = (a: Quat, b: Quat, out: Quat) => {
  const x = a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y;
  const y = a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x;
  const z = a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w;
  const w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z;
  out.x = x;
  out.y = y;
  out.z = z;
  out.w = w;
  return out;
};
/** v tourné par q, écrit dans v. */
const tourne = (q: Quat, v: Vec) => {
  // v + 2 q×(q×v + w v)
  const cx = q.y * v.z - q.z * v.y + q.w * v.x;
  const cy = q.z * v.x - q.x * v.z + q.w * v.y;
  const cz = q.x * v.y - q.y * v.x + q.w * v.z;
  const x = v.x + 2 * (q.y * cz - q.z * cy);
  const y = v.y + 2 * (q.z * cx - q.x * cz);
  const z = v.z + 2 * (q.x * cy - q.y * cx);
  v.x = x;
  v.y = y;
  v.z = z;
  return v;
};

/**
 * Un repère rigide autour d'une ancre (monde plat) : ce qui est construit autour d'elle (un
 * bâtiment, une salle) se pose d'un bloc sur la planète, et s'y relit à plat.
 */
export interface Repere {
  /** Monde plat -> planète (position, et rotation si `qw` est donné). Modifié sur place. */
  versPlanete<T extends Pose>(t: T): T;
  /** Planète -> monde plat, l'inverse exact. Modifié sur place. */
  versPlat<T extends Pose>(t: T): T;
}

const IDENTITE: Repere = { versPlanete: (t) => t, versPlat: (t) => t };

export function repere(ancre: Vec, p: Planete | null = PLANETE): Repere {
  if (!p || horsDuMonde(ancre.x, ancre.y, ancre.z, p)) return IDENTITE;
  const ax = ancre.x;
  const ay = ancre.y;
  const az = ancre.z;
  const a = surPlanete(ax, ay, az, { x: 0, y: 0, z: 0 }, p);
  const q = redresse(haut(a.x, a.y, a.z, { x: 0, y: 0, z: 0 }, p), { x: 0, y: 0, z: 0, w: 1 });
  const qi = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  const rot = (r: Quat, t: Pose) => {
    if (t.qw === undefined) return;
    const o = mul(r, { x: t.qx ?? 0, y: t.qy ?? 0, z: t.qz ?? 0, w: t.qw }, { x: 0, y: 0, z: 0, w: 1 });
    t.qx = o.x;
    t.qy = o.y;
    t.qz = o.z;
    t.qw = o.w;
  };
  return {
    versPlanete(t) {
      const v = tourne(q, { x: t.x - ax, y: t.y - ay, z: t.z - az });
      t.x = a.x + v.x;
      t.y = a.y + v.y;
      t.z = a.z + v.z;
      rot(q, t);
      return t;
    },
    versPlat(t) {
      const v = tourne(qi, { x: t.x - a.x, y: t.y - a.y, z: t.z - a.z });
      t.x = ax + v.x;
      t.y = ay + v.y;
      t.z = az + v.z;
      rot(qi, t);
      return t;
    },
  };
}

/**
 * Pose `t` (position et rotation du monde plat) sur la planète, modifiée sur place.
 * `ancre` (monde plat) : le point autour duquel l'objet se pose d'un bloc. Par défaut, `t` lui-même.
 * Tout ce qui partage une ancre (les murs d'une maison) reste assemblé (voir aussi `repere`).
 * Sans planète, rien ne change.
 */
export function planetiser<T extends Pose>(t: T, ancre: Vec = t, p: Planete | null = PLANETE): T {
  return repere({ x: ancre.x, y: ancre.y, z: ancre.z }, p).versPlanete(t);
}

/**
 * L'inverse de `planetiser` pour un point (avec sa rotation s'il en a une) : où est-il sur la
 * carte plate ? Pour les plugins qui raisonnent encore « à plat » (zones, lieux, hauteurs).
 * Modifié sur place.
 */
export function aplatir<T extends Pose>(t: T, p: Planete | null = PLANETE): T {
  if (!p || horsDuMonde(t.x, t.y, t.z, p)) return t;
  const u = haut(t.x, t.y, t.z, { x: 0, y: 0, z: 0 }, p);
  surCarte(t.x, t.y, t.z, t, p);
  if (t.qw !== undefined) {
    const q = redresse(u, { x: 0, y: 0, z: 0, w: 1 });
    const r = mul({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, { x: t.qx ?? 0, y: t.qy ?? 0, z: t.qz ?? 0, w: t.qw }, { x: 0, y: 0, z: 0, w: 1 });
    t.qx = r.x;
    t.qy = r.y;
    t.qz = r.z;
    t.qw = r.w;
  }
  return t;
}

// --- Mailler une sphère ---------------------------------------------------------------------------

/** Les 6 faces : la normale, et les deux axes de la face. */
const FACES: ReadonlyArray<readonly [n: readonly number[], u: readonly number[], v: readonly number[]]> = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];

/**
 * Une sphère découpée comme un cube gonflé (6 faces) : direction (longueur 1) du point
 * (s, t) ∈ [-1, 1]² de la face `f` (0 à 5). Pour mailler la planète, la mer, une couche de nuages.
 * Les axes (s, t, normale) de chaque face sont directs.
 */
export function directionCube(f: number, s: number, t: number, out: { x: number; y: number; z: number }) {
  const [n, u, v] = FACES[f]!;
  // tan : des cases de taille presque égale, du centre au bord de la face.
  const a = Math.tan((s * Math.PI) / 4);
  const b = Math.tan((t * Math.PI) / 4);
  const x = n[0]! + a * u[0]! + b * v[0]!;
  const y = n[1]! + a * u[1]! + b * v[1]!;
  const z = n[2]! + a * u[2]! + b * v[2]!;
  const l = Math.hypot(x, y, z);
  out.x = x / l;
  out.y = y / l;
  out.z = z / l;
  return out;
}

