/**
 * Le gros chat et ses crottes : réglages, forme et règles. Données et fonctions pures, partagées
 * par server.ts et client.ts, testées dans caca.test.ts.
 *
 * Le chat se promène sur la Place et y fait un caca toutes les heures (l'heure réelle : même
 * serveur éteint, le temps passe, et il rattrape au démarrage ce qu'il n'a pas pu faire). Les
 * crottes restent tant qu'un joueur ne les nettoie pas (touche R, trois coups de brosse).
 */
import { CACA, RAYON } from "./forme.js";

export const CHAT = {
  nom: "Gros Minet",
  /** Un caca toutes les PERIODE secondes. */
  periode: 3600,
  /** Au premier démarrage, le premier caca arrive au bout de ce délai (s). */
  premier: 120,
  /** Au-delà, il n'en fait plus (la Place est couverte, et le jeu doit rester fluide). */
  max: 150,
  /** Les crottes tombent dans ce rayon autour du centre de la Place (elle en fait 24). */
  zone: 20,
  /** Vitesse de marche (m/s). */
  vitesse: 1.6,
  /** Secondes accroupi avant que ça sorte. */
  pousse: 2.5,
};

/** Coups de brosse pour nettoyer une crotte. */
export const SALE = 3;
/** Distance (m, à plat) d'où l'on peut nettoyer avec R : plus loin que celle où l'on marche dedans. */
export const PORTEE_BROSSE = 2.2;
/** Secondes minimum entre deux coups de brosse d'un même joueur. */
export const RECHARGE_BROSSE = 0.3;

export interface Crotte {
  x: number;
  z: number;
  /** Coups de brosse qu'il reste (SALE quand elle est fraîche). */
  sale: number;
}

/** Combien de cacas le chat doit, depuis `derniere` (ms), et la nouvelle date du dernier. */
export function rattrapage(derniere: number, maintenant: number, deja: number): { n: number; derniere: number } {
  const dus = Math.max(0, Math.floor((maintenant - derniere) / (CHAT.periode * 1000)));
  const n = Math.min(dus, Math.max(0, CHAT.max - deja));
  // Les cacas qu'il n'a pas pu faire (Place pleine) sont perdus : on repart de maintenant.
  return { n, derniere: dus > n ? maintenant : derniere + dus * CHAT.periode * 1000 };
}

/** Un point libre de la Place pour une crotte, ou undefined. `hasard` : nombres dans [0, 1). */
export function emplacement(hasard: () => number, existantes: ReadonlyArray<{ x: number; z: number }>): { x: number; z: number } | undefined {
  for (let essai = 0; essai < 40; essai++) {
    const r = CHAT.zone * Math.sqrt(hasard());
    const a = hasard() * Math.PI * 2;
    const p = { x: Math.cos(a) * r, z: Math.sin(a) * r };
    if (libre(p.x, p.z, existantes)) return p;
  }
  return undefined;
}

/** Ni dans le gros caca, ni sur une autre crotte, ni hors de la zone. */
export function libre(x: number, z: number, existantes: ReadonlyArray<{ x: number; z: number }>): boolean {
  if (Math.hypot(x, z) > CHAT.zone) return false;
  if (Math.hypot(x - CACA.x, z - CACA.z) < RAYON + 1.2) return false;
  return existantes.every((c) => Math.hypot(c.x - x, c.z - z) >= 1.3);
}

/** Taille d'une crotte (1 = fraîche) selon ce qu'il reste à brosser : elle rétrécit à chaque coup. */
export const taille = (sale: number) => 0.45 + 0.55 * (Math.max(0, sale) / SALE);

/** Les pièces d'une crotte de taille `k`, autour de son pied : deux boudins et une pointe. */
export function piecesCrotte(k: number): Array<{ y: number; forme: { kind: string; sx: number; sy: number; sz: number; color: string } }> {
  return [
    { y: 0.17 * k, forme: { kind: "ellipsoid", sx: 0.95 * k, sy: 0.36 * k, sz: 0.95 * k, color: "#6b3e1f" } },
    { y: 0.42 * k, forme: { kind: "ellipsoid", sx: 0.68 * k, sy: 0.3 * k, sz: 0.68 * k, color: "#83502a" } },
    { y: 0.66 * k, forme: { kind: "cone", sx: 0.42 * k, sy: 0.34 * k, sz: 0.05 * k, color: "#6b3e1f" } },
  ];
}

/** Le joueur en (x, y, z) a-t-il le pied dans cette crotte ? */
export function toucheCrotte(c: Crotte, x: number, y: number, z: number): boolean {
  const k = taille(c.sale);
  return Math.hypot(x - c.x, z - c.z) <= 0.47 * k + 0.55 && y <= 0.85 * k + 0.55;
}

/** La crotte à portée de brosse la plus proche de (x, z), ou undefined. */
export function aPortee<T extends { x: number; z: number }>(crottes: Iterable<[string, T]>, x: number, z: number): [string, T] | undefined {
  let mieux: [string, T] | undefined;
  let d = PORTEE_BROSSE;
  for (const e of crottes) {
    const di = Math.hypot(e[1].x - x, e[1].z - z);
    if (di <= d) {
      d = di;
      mieux = e;
    }
  }
  return mieux;
}

type Forme = { kind: string; sx: number; sy: number; sz: number; color: string; glow?: number };
/** Une pièce du chat, dans son repère : il regarde vers +z, pattes au sol. `tangage` : rotation autour de x. */
export interface PieceChat {
  x: number;
  y: number;
  z: number;
  tangage?: number;
  /** Une patte : elle se lève en marchant (1 ou -1 : la paire diagonale). */
  patte?: 1 | -1;
  /** Le bout de la queue : il suit la queue (la pièce qui a un `tangage`), à son extrémité. */
  bout?: boolean;
  forme: Forme;
}

const ROUX = "#f08a2c";
const RAYURE = "#c8651a";
const CREME = "#ffe2b8";
const ROSE = "#ff9fb5";

/** Longueur de la queue (m). */
export const QUEUE = 1.7;

export function piecesChat(): PieceChat[] {
  const p: PieceChat[] = [
    { x: 0, y: 1.35, z: 0, forme: { kind: "ellipsoid", sx: 1.6, sy: 1.35, sz: 2.5, color: ROUX } }, // corps (la racine)
    { x: 0, y: 1.1, z: 0.1, forme: { kind: "ellipsoid", sx: 1.3, sy: 0.95, sz: 2.0, color: CREME } }, // ventre
    { x: 0, y: 2.25, z: 1.35, forme: { kind: "sphere", sx: 1.35, sy: 1.35, sz: 1.35, color: ROUX } }, // tête
    { x: 0, y: 2.02, z: 1.86, forme: { kind: "ellipsoid", sx: 0.66, sy: 0.4, sz: 0.4, color: CREME } }, // museau
    { x: 0, y: 2.16, z: 2.04, forme: { kind: "sphere", sx: 0.16, sy: 0.16, sz: 0.16, color: ROSE } }, // nez
    { x: 0, y: 2.85, z: 1.05, forme: { kind: "box", sx: 0.5, sy: 0.08, sz: 0.3, color: RAYURE } }, // rayure du front
    { x: 0, y: 2.03, z: 1.18, forme: { kind: "box", sx: 1.5, sy: 0.08, sz: 0.25, color: RAYURE } }, // rayure du cou (sous la tête)
  ];
  for (const cote of [-1, 1]) {
    p.push({ x: cote * 0.42, y: 2.98, z: 1.2, forme: { kind: "cone", sx: 0.5, sy: 0.6, sz: 0, color: ROUX } }); // oreille
    p.push({ x: cote * 0.42, y: 2.95, z: 1.3, forme: { kind: "cone", sx: 0.28, sy: 0.4, sz: 0, color: ROSE } });
    p.push({ x: cote * 0.29, y: 2.38, z: 1.93, forme: { kind: "ellipsoid", sx: 0.3, sy: 0.38, sz: 0.14, color: "#9bdc4f" } }); // œil
    p.push({ x: cote * 0.29, y: 2.38, z: 1.99, forme: { kind: "ellipsoid", sx: 0.08, sy: 0.3, sz: 0.06, color: "#111111" } }); // pupille
    p.push({ x: cote * 0.5, y: 2.05, z: 1.98, forme: { kind: "box", sx: 0.7, sy: 0.025, sz: 0.025, color: "#fff7e6" } }); // moustaches
    p.push({ x: cote * 0.5, y: 1.96, z: 1.97, forme: { kind: "box", sx: 0.7, sy: 0.025, sz: 0.025, color: "#fff7e6" } });
    for (const [i, z] of [0.8, -0.8].entries()) {
      p.push({ x: cote * 0.48, y: 0.45, z, patte: (cote * (i ? -1 : 1)) as 1 | -1, forme: { kind: "cylinder", sx: 0.4, sy: 0.9, sz: 0.4, color: ROUX } });
    }
  }
  for (const z of [-0.6, 0, 0.6]) p.push({ x: 0, y: 2.0, z, forme: { kind: "box", sx: 1.0, sy: 0.08, sz: 0.22, color: RAYURE } }); // rayures du dos
  p.push({ x: 0, y: 2.2, z: -1.55, tangage: -0.5, forme: { kind: "cylinder", sx: 0.3, sy: QUEUE, sz: 0.3, color: ROUX } }); // queue
  p.push({ x: 0, y: 0, z: 0, bout: true, forme: { kind: "sphere", sx: 0.34, sy: 0.34, sz: 0.34, color: RAYURE } }); // bout de la queue
  return p;
}

/** Où sort la crotte, par rapport au chat (derrière lui, sous la queue). */
export const DERRIERE = -1.9;
