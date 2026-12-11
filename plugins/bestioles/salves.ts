/**
 * Les armes des chiens : la Rafale du Canigun, le Barrage du Caminigun, et les rafales du Canigun
 * sauvage qui garde son camp. Règles pures, partagées par server.ts (qui tire et blesse) et
 * client.ts (qui dessine les traçantes) ; testées dans bestioles.test.ts.
 */
import type { V3 } from "./lancer.js";

export interface Salve {
  /** Nombre de balles (le Barrage : sa durée × sa cadence). */
  balles: number;
  /** Secondes entre deux balles. */
  cadence: number;
  /** Les canons qui s'emballent avant la première balle (s). */
  chauffe: number;
  degats: number;
  /** Écart maximal de chaque balle autour de la visée (rad). */
  dispersion: number;
  /** Portée (m). */
  portee: number;
  /** Ce qu'elle pousse (objets, joueurs), en m/s par balle. */
  pousse: number;
  /** Une bestiole touchée est sonnée tant de secondes. */
  sonne: number;
}

/** Le pouvoir du compagnon, selon l'espèce et la force du lien (forceDe : 1 ou 1,4). */
export function salveDe(espece: string, force = 1): Salve | undefined {
  if (espece === "canigun") return { balles: Math.round(8 * force), cadence: 0.075, chauffe: 0, degats: 7, dispersion: 0.022, portee: 60, pousse: 0.6, sonne: 3 };
  if (espece === "caminigun") return { balles: Math.round(42 * force), cadence: 1 / 14, chauffe: 0.6, degats: 4, dispersion: 0.055, portee: 70, pousse: 1.6, sonne: 3 };
  return undefined;
}

/** La rafale du Canigun sauvage : courte, peu précise, elle prévient plus qu'elle ne tue. */
export const SAUVAGE: Salve = { balles: 5, cadence: 0.11, chauffe: 0, degats: 3, dispersion: 0.07, portee: 30, pousse: 0.4, sonne: 0 };

/** Durée d'une salve (s), canons lancés compris. */
export const dureeSalve = (s: Salve) => s.chauffe + s.balles * s.cadence;

/**
 * Une direction (longueur 1) écartée au hasard d'au plus `ecart` rad autour de `d` (longueur 1).
 * `u`, `v` : deux tirages entre 0 et 1.
 */
export function disperser(d: V3, ecart: number, u: number, v: number): V3 {
  // Deux axes perpendiculaires à d.
  const a = Math.abs(d.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  let px = d.y * a.z - d.z * a.y;
  let py = d.z * a.x - d.x * a.z;
  let pz = d.x * a.y - d.y * a.x;
  const l = Math.hypot(px, py, pz) || 1;
  px /= l;
  py /= l;
  pz /= l;
  const qx = d.y * pz - d.z * py;
  const qy = d.z * px - d.x * pz;
  const qz = d.x * py - d.y * px;
  // Un point au hasard dans le disque (plus dense au centre : la plupart des balles vont droit).
  const r = Math.tan(ecart) * u * u;
  const ang = v * Math.PI * 2;
  const x = d.x + (px * Math.cos(ang) + qx * Math.sin(ang)) * r;
  const y = d.y + (py * Math.cos(ang) + qy * Math.sin(ang)) * r;
  const z = d.z + (pz * Math.cos(ang) + qz * Math.sin(ang)) * r;
  const n = Math.hypot(x, y, z) || 1;
  return { x: x / n, y: y / n, z: z / n };
}

/** Distance le long du rayon (de, d unitaire) jusqu'à la sphère (c, r), ou undefined s'il la manque. */
export function rayonSphere(de: V3, d: V3, c: V3, r: number): number | undefined {
  const ox = c.x - de.x;
  const oy = c.y - de.y;
  const oz = c.z - de.z;
  const t = ox * d.x + oy * d.y + oz * d.z;
  const d2 = ox * ox + oy * oy + oz * oz - t * t;
  if (d2 > r * r) return undefined;
  const k = t - Math.sqrt(r * r - d2);
  return k >= 0 ? k : t >= 0 ? 0 : undefined;
}
