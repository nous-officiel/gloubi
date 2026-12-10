/** Les règles de la lune (pures : serveur et tests). */
import { directionSoleil, heureDuJour, phase, phaseDe, JOURNEE_MS } from "../ciel/heure.js";
import { haut, redresse, type Vec } from "../physics/planete.js";

/** Points de vie d'une lune : dix balles de pistolet, trois carreaux d'arbalète. */
export const PV_LUNE = 200;
/** Écart toléré entre la visée et le centre de la lune (rad) : un peu plus que son rayon apparent (~1,9°). */
export const TOLERANCE = 0.045;
/** Portée minimale de l'arme : on n'abat pas la lune à coups de poing. */
export const PORTEE_MIN = 20;
/** La lune doit être au moins à cette hauteur au-dessus de l'horizon (sinus) pour être touchée. */
export const HAUTEUR_MIN = 0.03;
/** Secondes de chute avant que le soleil se lève. */
export const CHUTE_S = 4;
/** Secondes pendant lesquelles le soleil file jusqu'au matin. */
export const LEVER_S = 9;
/** L'heure où l'on arrive, une fois la lune tombée (0.25 = lever, 0.5 = midi). */
export const MATIN = 0.31;

/** Tourner v par le quaternion q. */
function tourner(q: { x: number; y: number; z: number; w: number }, v: Vec): Vec {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

/**
 * La lune vue de (x, y, z) à l'instant du ciel `t` : sa direction dans le monde (longueur 1) et
 * sa hauteur au-dessus de l'horizon local (sinus ; < 0 : couchée). Elle est à l'opposé du soleil,
 * qui suit le repère local (voir ciel/heure.ts) : comme le ciel l'affiche.
 */
export function directionLune(x: number, y: number, z: number, t: number): { dir: Vec; hauteur: number } {
  const s = directionSoleil(heureDuJour(t), { x: 0, y: 0, z: 0 });
  const local = { x: -s.x, y: -s.y, z: -s.z };
  const q = redresse(haut(x, y, z, { x: 0, y: 0, z: 0 }), { x: 0, y: 0, z: 0, w: 1 });
  return { dir: tourner(q, local), hauteur: local.y };
}

/** Le tir (de, direction de longueur 1) touche-t-il la lune ? */
export function vise(de: Vec, d: Vec, t: number): boolean {
  const l = directionLune(de.x, de.y, de.z, t);
  if (l.hauteur < HAUTEUR_MIN) return false;
  const c = Math.max(-1, Math.min(1, l.dir.x * d.x + l.dir.y * d.y + l.dir.z * d.z));
  return Math.acos(c) <= TOLERANCE;
}

/** De combien (ms) avancer le ciel, depuis l'instant `t`, pour arriver au matin (heure MATIN). */
export function jusquAuMatin(t: number): number {
  let d = phaseDe(MATIN) - phase(t);
  if (d <= 0) d += 1;
  return d > 0.8 ? 0 : d * JOURNEE_MS; // déjà le matin : on ne refait pas tout un tour
}
