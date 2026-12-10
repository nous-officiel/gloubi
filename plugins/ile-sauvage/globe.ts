/**
 * Le relief de la planète : l'île sauvage (terrain.ts), enroulée autour du pôle nord, et la mer
 * partout ailleurs. Fonctions pures et déterministes : le serveur (collisions) et le client
 * (affichage) calculent exactement les mêmes triangles.
 *
 * La sphère est découpée comme un cube gonflé : 6 faces de MORCEAUX × MORCEAUX morceaux. Un
 * morceau qui touche la terre (ou une eau peu profonde) a un sommet tous les ~2,5 m ; un morceau
 * de grand fond, un tous les ~20 m. Pour l'affichage, chaque morceau a une « jupe » (un rebord
 * qui plonge vers le centre) qui cache les fentes entre morceaux fins et grossiers.
 *
 * Le point (x, z) de la carte de l'île est posé sur la planète par `surPlanete` (physics/planete.ts) :
 * à hypot(x, z) mètres du pôle, le long du sol.
 */
import { PLANETE, PLANETE_PREVUE, type Planete } from "../physics/planete.js";
import { hauteur } from "./terrain.js";

/** La planète sur laquelle est l'île (celle du jeu dès qu'elle est activée). */
export const GLOBE: Planete = PLANETE ?? PLANETE_PREVUE;

/** Morceaux par côté de face, et cases par côté de morceau (fin, grossier). */
export const MORCEAUX = 8;
export const FIN = 32;
export const GROSSIER = 4;
/** Un morceau dont tout le relief est sous cette altitude (m) est grossier : on n'y va qu'en se noyant. */
const PROFOND = -10;

/** Les 6 faces : la normale, et les deux axes de la face. */
const FACES: ReadonlyArray<readonly [n: readonly number[], u: readonly number[], v: readonly number[]]> = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];

/** Direction (longueur 1) du point (s, t) ∈ [-1, 1]² de la face `f`. */
export function direction(f: number, s: number, t: number, out: { x: number; y: number; z: number }) {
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

/** Une direction (depuis le centre) -> point de la carte de l'île : (x, z), et l'angle au pôle `t`. */
export function versCarte(d: { x: number; y: number; z: number }, out: { x: number; z: number; t: number }) {
  const h = Math.hypot(d.x, d.z);
  const t = Math.atan2(h, d.y);
  const r = t * GLOBE.rayon;
  out.x = h > 1e-12 ? (d.x / h) * r : 0;
  out.z = h > 1e-12 ? (d.z / h) * r : 0;
  out.t = t;
  return out;
}

/**
 * Altitude du sol au-dessus de la mer (m) au point (x, z) de la carte, à l'angle `t` du pôle.
 * L'île et les fonds autour viennent de terrain.ts ; près du pôle sud, où la carte se referme
 * sur un point, le fond devient uni (sinon le bruit y ferait une couture).
 */
export function altitudeSol(x: number, z: number, t: number): number {
  const h = hauteur(x, z);
  const k = Math.min(1, Math.max(0, (t - Math.PI * 0.8) / (Math.PI * 0.15)));
  return h + (-24 - h) * k * k * (3 - 2 * k);
}

export interface Morceau {
  face: number;
  ci: number;
  cj: number;
  /** Cases par côté. */
  n: number;
  /** (n + 1)² sommets, rangés par lignes : x, y, z dans le monde. */
  positions: Float32Array;
  /** Altitude de chaque sommet, et son point (x, z) sur la carte. */
  altitudes: Float32Array;
  carte: Float32Array;
  /** Deux triangles par case, tournés vers l'extérieur. */
  indices: Uint32Array;
}

const tmp = { x: 0, y: 0, z: 0 };
const pc = { x: 0, z: 0, t: 0 };

/** Le morceau (ci, cj) de la face f est-il assez près de la surface pour être fin ? */
function fin(f: number, ci: number, cj: number): boolean {
  const k = 8;
  for (let j = 0; j <= k; j++) {
    for (let i = 0; i <= k; i++) {
      const s = -1 + (2 * (ci + i / k)) / MORCEAUX;
      const t = -1 + (2 * (cj + j / k)) / MORCEAUX;
      versCarte(direction(f, s, t, tmp), pc);
      if (altitudeSol(pc.x, pc.z, pc.t) > PROFOND) return true;
    }
  }
  return false;
}

/** Un morceau de relief, `n` cases par côté. */
export function morceau(f: number, ci: number, cj: number, n = fin(f, ci, cj) ? FIN : GROSSIER): Morceau {
  const m = n + 1;
  const positions = new Float32Array(m * m * 3);
  const altitudes = new Float32Array(m * m);
  const carte = new Float32Array(m * m * 2);
  const { x: cx, y: cy, z: cz, rayon } = GLOBE;
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < m; i++) {
      const k = j * m + i;
      const s = -1 + (2 * (ci + i / n)) / MORCEAUX;
      const t = -1 + (2 * (cj + j / n)) / MORCEAUX;
      direction(f, s, t, tmp);
      versCarte(tmp, pc);
      const a = altitudeSol(pc.x, pc.z, pc.t);
      altitudes[k] = a;
      carte[k * 2] = pc.x;
      carte[k * 2 + 1] = pc.z;
      const r = rayon + a;
      positions[k * 3] = cx + tmp.x * r;
      positions[k * 3 + 1] = cy + tmp.y * r;
      positions[k * 3 + 2] = cz + tmp.z * r;
    }
  }
  const indices = new Uint32Array(n * n * 6);
  let o = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * m + i;
      // (u, v, n) est direct : la face avant (sens trigonométrique vu de dehors) est dehors.
      indices[o++] = a;
      indices[o++] = a + m;
      indices[o++] = a + 1;
      indices[o++] = a + 1;
      indices[o++] = a + m;
      indices[o++] = a + m + 1;
    }
  }
  return { face: f, ci, cj, n, positions, altitudes, carte, indices };
}

/** Tous les morceaux de la planète. */
export function morceaux(): Morceau[] {
  const out: Morceau[] = [];
  for (let f = 0; f < 6; f++) for (let cj = 0; cj < MORCEAUX; cj++) for (let ci = 0; ci < MORCEAUX; ci++) out.push(morceau(f, ci, cj));
  return out;
}

/** Les morceaux d'une face, réunis en un maillage (pour les collisions : `physics:maillage`). */
export function maillageFace(ms: readonly Morceau[], f: number): { positions: Float32Array; indices: Uint32Array } {
  const siens = ms.filter((m) => m.face === f);
  let nv = 0;
  let ni = 0;
  for (const m of siens) {
    nv += m.positions.length;
    ni += m.indices.length;
  }
  const positions = new Float32Array(nv);
  const indices = new Uint32Array(ni);
  let pv = 0;
  let pi = 0;
  for (const m of siens) {
    positions.set(m.positions, pv);
    const base = pv / 3;
    for (let k = 0; k < m.indices.length; k++) indices[pi + k] = m.indices[k]! + base;
    pv += m.positions.length;
    pi += m.indices.length;
  }
  return { positions, indices };
}
