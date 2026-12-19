/**
 * Où sont les bateaux : les amarres tout autour de l'Île Sauvage et au Port, et le Caillou du
 * Bout du Monde, aux antipodes (le pôle sud de la planète). Données et fonctions pures.
 *
 * Les amarres de l'île sont sur sa carte plate (x, z ; voir physics/planete.ts : `planetiser`).
 * Le Caillou est construit à plat autour du pôle sud (`auCaillou`).
 */
import { hauteur, LIEUX, MER } from "../ile-sauvage/terrain.js";
import { PLANETE_PREVUE } from "../physics/planete.js";
import type { Sorte } from "./regles.js";

export interface Amarre {
  sorte: Sorte;
  teinte: string;
  /** Sur la carte de l'île (ou, pour le Caillou, autour de son ancre). */
  x: number;
  z: number;
  /** Lacet (rad) : où pointe l'étrave ; 0 = vers +z, π/2 = vers +x. */
  cap: number;
  /** Au Caillou du Bout du Monde (repère de son ancre) plutôt qu'à l'île. */
  caillou?: boolean;
}

/** Les couleurs des coques. */
export const TEINTES = ["#e4572e", "#17bebb", "#ffc914", "#76b041", "#a05cdb", "#f06292", "#2e86de", "#ff8c42"];

/** Profondeur (m) où l'on amarre : la coque flotte, et on y va à pied sans se noyer. */
const FOND = -0.9;

/** Un point de la côte dans la direction `angle` : le premier, en partant du centre, où il y a assez d'eau. */
export function mouillage(angle: number): { x: number; z: number } | undefined {
  for (let d = 60; d < 370; d += 0.5) {
    const x = Math.cos(angle) * d;
    const z = Math.sin(angle) * d;
    if (hauteur(x, z) > FOND) continue;
    // Pas une mare : c'est encore la mer quelques mètres plus loin.
    if (hauteur(Math.cos(angle) * (d + 8), Math.sin(angle) * (d + 8)) > FOND) continue;
    return { x: Math.cos(angle) * (d + 1), z: Math.sin(angle) * (d + 1) };
  }
  return undefined;
}

function calculer(): Amarre[] {
  const out: Amarre[] = [];
  let n = 0;
  const ajoute = (sorte: Sorte, x: number, z: number, cap: number, caillou = false) =>
    out.push({ sorte, teinte: TEINTES[n++ % TEINTES.length]!, x, z, cap, ...(caillou ? { caillou } : {}) });

  // Tout autour de l'île : un bateau tous les 20°, l'étrave vers le large, un voilier puis un jet-ski.
  const port = LIEUX.find((l) => l.sorte === "port");
  for (let i = 0; i < 18; i++) {
    const a = ((i * 20 + 7) * Math.PI) / 180;
    const m = mouillage(a);
    if (!m) continue;
    // Le Port a les siens.
    if (port && Math.hypot(m.x - port.x, m.z - port.z) < 60) continue;
    ajoute(i % 2 === 0 ? "voilier" : "jetski", m.x, m.z, Math.PI / 2 - a + (i % 3 - 1) * 0.3);
  }

  // Au Port : le long des deux pontons (ile-sauvage/server.ts : ils avancent vers la mer en
  // x = ±8, jusqu'à z = 47), là où il y a assez d'eau.
  if (port) {
    const rot = Math.atan2(Math.cos(port.rot), Math.sin(port.rot));
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    let poses = 0;
    for (const z of [40, 45, 50, 55]) {
      for (const dx of [-11.5, 11.5, -4.6, 4.6]) {
        if (poses >= 8) break;
        // Entre les pontons, le gros bateau du Port prend la place jusqu'à z = 45.
        if (Math.abs(dx) < 6 && z < 50) continue;
        const x = port.x + dx * c + z * s;
        const zz = port.z - dx * s + z * c;
        if (hauteur(x, zz) > FOND) continue;
        ajoute(poses % 2 === 0 ? "voilier" : "jetski", x, zz, rot);
        poses++;
      }
    }
  }

  // Au Caillou : deux de chaque, de part et d'autre du ponton (qui part vers +x).
  ajoute("voilier", 14, 3, Math.PI / 2, true);
  ajoute("jetski", 14, -2.8, Math.PI / 2, true);
  ajoute("jetski", 19, 2.8, Math.PI / 2, true);
  ajoute("voilier", 19, -3, Math.PI / 2, true);
  return out;
}

export const AMARRES: readonly Amarre[] = calculer();

// --- Le Caillou du Bout du Monde ------------------------------------------------------------------

/** De combien la mer s'abaisse à `d` m du pôle (la planète est ronde, le Caillou est construit à plat). */
export const courbure = (d: number) => PLANETE_PREVUE.rayon * (1 - Math.cos(d / PLANETE_PREVUE.rayon));

/**
 * Du repère du Caillou vers le monde. Le Caillou est construit à plat, d'un bloc, autour du pôle
 * sud : (x, z) en mètres autour du pôle, y au-dessus de la mer, `lacet` autour de son haut.
 * (La carte plate de l'île ne va pas jusque-là : au-delà de 900 m du pôle nord, ses coordonnées
 * tombent « hors du monde », voir physics/planete.ts. D'où ce repère à part.)
 * Là-bas, le haut est -Y : le repère est celui du monde, retourné d'un demi-tour autour de X.
 */
export function auCaillou(x: number, y: number, z: number, lacet = 0, suitLaMer = false) {
  const p = PLANETE_PREVUE;
  const h = y - (suitLaMer ? courbure(Math.hypot(x, z)) : 0);
  // Demi-tour autour de X, puis le lacet : (1, 0, 0, 0) × (0, sin, 0, cos).
  return { x: p.x + x, y: p.y - p.rayon - h, z: p.z - z, qx: Math.cos(lacet / 2), qy: 0, qz: Math.sin(lacet / 2), qw: 0 };
}

export interface Piece {
  kind: "box" | "cylinder" | "cone" | "sphere" | "ellipsoid";
  /** Autour de l'ancre ; y : au-dessus de la mer. */
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  color: string;
  glow?: number;
  /** Lacet (rad). */
  rot?: number;
  /** On s'y cogne, on marche dessus. */
  solide?: boolean;
}

const ROC = "#6f6a62";
const ROC2 = "#5b5750";
const BOIS = "#7a5a3a";
const PILOTIS = "#4d3a28";

/** Le Caillou : un rocher rond qui sort de 1,2 m, une balise rouge et blanche, un ponton vers +x. */
export const CAILLOU: readonly Piece[] = [
  // Le rocher (il descend loin sous l'eau), et son plateau.
  { kind: "cylinder", x: 0, y: -4.4, z: 0, sx: 19, sy: 11, sz: 19, color: ROC, solide: true },
  { kind: "cone", x: 0, y: -4.5, z: 0, sx: 30, sy: 10, sz: 19, color: ROC2 },
  { kind: "ellipsoid", x: -7.5, y: 0.6, z: 5, sx: 6, sy: 3.4, sz: 5, color: ROC2 },
  { kind: "ellipsoid", x: -6, y: 0.5, z: -6.5, sx: 5, sy: 4.2, sz: 4.4, color: ROC },
  { kind: "ellipsoid", x: 3, y: 0.4, z: -8.6, sx: 4.4, sy: 2.6, sz: 3.6, color: ROC2 },
  { kind: "ellipsoid", x: 2, y: 0.3, z: 8.8, sx: 3.6, sy: 2.4, sz: 3, color: ROC },
  // La balise : un fût blanc cerclé de rouge, une lanterne, un toit pointu.
  { kind: "cylinder", x: 0, y: 1.5, z: 0, sx: 3.2, sy: 0.6, sz: 3.2, color: "#8b8378", solide: true },
  { kind: "cylinder", x: 0, y: 5.3, z: 0, sx: 2.2, sy: 7, sz: 2.2, color: "#f3efe6", solide: true },
  { kind: "cylinder", x: 0, y: 3.4, z: 0, sx: 2.3, sy: 1.1, sz: 2.3, color: "#c8352b" },
  { kind: "cylinder", x: 0, y: 6.4, z: 0, sx: 2.3, sy: 1.1, sz: 2.3, color: "#c8352b" },
  { kind: "cylinder", x: 0, y: 9, z: 0, sx: 3, sy: 0.3, sz: 3, color: "#3a3a3a" },
  { kind: "sphere", x: 0, y: 9.9, z: 0, sx: 1.7, sy: 1.7, sz: 1.7, color: "#ffe9a8", glow: 1 },
  { kind: "cone", x: 0, y: 11.5, z: 0, sx: 2.8, sy: 1.6, sz: 0, color: "#c8352b" },
  // Le ponton, sur pilotis.
  { kind: "box", x: 15.5, y: 0.85, z: 0, sx: 13.5, sy: 0.25, sz: 2.4, color: BOIS, solide: true },
  { kind: "box", x: 9.2, y: 0.5, z: 0, sx: 1.4, sy: 0.25, sz: 2.4, color: BOIS, solide: true, rot: 0 },
  ...[10, 14, 18, 22].flatMap((x): Piece[] =>
    [-1.05, 1.05].map((z) => ({ kind: "cylinder", x, y: -1.5, z, sx: 0.32, sy: 5.4, sz: 0.32, color: PILOTIS })),
  ),
  // Un mât et son fanion.
  { kind: "cylinder", x: 5.5, y: 3.4, z: 4.5, sx: 0.14, sy: 4.4, sz: 0.14, color: PILOTIS },
  { kind: "box", x: 5.5, y: 5.2, z: 5.05, sx: 0.05, sy: 0.6, sz: 1, color: "#ffc914", glow: 0.3 },
];

/** Où brille la lanterne de la balise (autour de l'ancre). */
export const LANTERNE = { x: 0, y: 9.9, z: 0 };
/** Le nom du lieu, au-dessus de la balise. */
export const ENSEIGNE = { x: 0, y: 14, z: 0, texte: "LE CAILLOU DU BOUT DU MONDE" };

// --- Le tour du monde -----------------------------------------------------------------------------

/** À plus de tant de mètres du pôle nord (le long de la mer), on a quitté l'île : le chrono part. */
export const LARGE = 400;
/** À moins de tant de mètres du pôle sud, on a touché le Caillou. */
export const PRES_DU_CAILLOU = 45;
/** La moitié du tour : du pôle nord au pôle sud, le long de la mer (m). */
export const DEMI_TOUR = Math.PI * PLANETE_PREVUE.rayon;
