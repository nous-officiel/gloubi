/**
 * Les PNJ guides, côté serveur : il les pose dans le monde, faits de formes (plugin render), au
 * démarrage. La conversation se passe entièrement côté client (client.ts) : rien à valider ici.
 *
 * Chaque PNJ : un corps (cylindre, solide si physics est là, porteur du composant `pnj`), une
 * tête, des yeux, un chapeau et un « ! » doré qui flotte au-dessus, pour qu'on les repère de loin.
 * Sur l'archipel, rien n'est converti ; sur l'Île Sauvage, il est posé sur la planète.
 */
import { Quaternion, Vector3 } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import type {} from "../physics/types.js";
import type {} from "../render/types.js";
import { hauteur, MER } from "../ile-sauvage/terrain.js";
import { repere } from "../physics/planete.js";
import { type Chapeau, type Pnj, PNJS } from "./pnjs.js";
import "./types.js";

type Forme = { kind: string; sx: number; sy: number; sz: number; color: string; glow?: number };
/** Une pièce du PNJ, dans son repère : il regarde vers +z, ses pieds sont en y = 0. */
type Piece = { x: number; y: number; z: number; forme: Forme };

const PEAU = "#f2d2b6";
const OR = "#ffcc4d";

function chapeau(sorte: Chapeau, couleur: string): Piece[] {
  switch (sorte) {
    case "pointu":
      return [{ x: 0, y: 2.55, z: 0, forme: { kind: "cone", sx: 0.62, sy: 0.75, sz: 0, color: couleur } }];
    case "haut-de-forme":
      return [
        { x: 0, y: 2.28, z: 0, forme: { kind: "cylinder", sx: 0.85, sy: 0.06, sz: 0.85, color: couleur } },
        { x: 0, y: 2.55, z: 0, forme: { kind: "cylinder", sx: 0.5, sy: 0.55, sz: 0.5, color: couleur } },
      ];
    case "casquette":
      return [
        { x: 0, y: 2.33, z: 0, forme: { kind: "sphere", sx: 0.6, sy: 0.32, sz: 0.6, color: couleur } },
        { x: 0, y: 2.3, z: 0.3, forme: { kind: "box", sx: 0.42, sy: 0.04, sz: 0.3, color: couleur } },
      ];
    case "beret":
      return [{ x: 0.06, y: 2.36, z: 0, forme: { kind: "cylinder", sx: 0.66, sy: 0.12, sz: 0.66, color: couleur } }];
    case "casque":
      return [
        { x: 0, y: 2.05, z: 0, forme: { kind: "sphere", sx: 0.78, sy: 0.78, sz: 0.78, color: "#dfe8f5", glow: 0.1 } },
        { x: 0, y: 2.05, z: 0.2, forme: { kind: "sphere", sx: 0.5, sy: 0.4, sz: 0.42, color: couleur, glow: 0.3 } },
      ];
    case "chignon":
      return [{ x: 0, y: 2.38, z: -0.16, forme: { kind: "sphere", sx: 0.34, sy: 0.32, sz: 0.34, color: couleur } }];
  }
}

/** Toutes les pièces d'un PNJ (la première est le corps). */
export function pieces(p: Pnj): Piece[] {
  return [
    { x: 0, y: 0.7, z: 0, forme: { kind: "cylinder", sx: 0.8, sy: 1.4, sz: 0.8, color: p.allure.corps } },
    { x: 0, y: 2.0, z: 0, forme: { kind: "sphere", sx: 0.62, sy: 0.62, sz: 0.62, color: PEAU } },
    { x: -0.12, y: 2.06, z: 0.27, forme: { kind: "sphere", sx: 0.09, sy: 0.11, sz: 0.06, color: "#1a1a1a" } },
    { x: 0.12, y: 2.06, z: 0.27, forme: { kind: "sphere", sx: 0.09, sy: 0.11, sz: 0.06, color: "#1a1a1a" } },
    { x: 0, y: 1.55, z: 0, forme: { kind: "cylinder", sx: 0.34, sy: 0.32, sz: 0.34, color: PEAU } }, // cou
    ...chapeau(p.allure.chapeau, p.allure.couleur),
    // Le « ! » doré : une barre et un point, qui brillent même la nuit.
    { x: 0, y: 3.55, z: 0, forme: { kind: "box", sx: 0.16, sy: 0.5, sz: 0.16, color: OR, glow: 1 } },
    { x: 0, y: 3.12, z: 0, forme: { kind: "sphere", sx: 0.18, sy: 0.18, sz: 0.18, color: OR, glow: 1 } },
  ];
}

/** Le sol sous ses pieds, à plat. */
export const solDe = (p: Pnj) => p.y ?? MER + hauteur(p.x, p.z);

export default function setup(ctx: ServerContext) {
  const pnjs = ctx.defineComponent("pnj", { cle: "string" });
  ctx.on("world:ready", () => {
    const t = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    const bodies = ctx.component("body");
    let poses = 0;
    for (const p of PNJS) {
      if (p.requiert && !ctx.component(p.requiert as never)) continue;
      const sol = solDe(p);
      const lacet = Math.atan2(p.regarde.x - p.x, p.regarde.z - p.z);
      const q = Quaternion.RotationYawPitchRoll(lacet, 0, 0);
      // Sur l'archipel, rien ne bouge ; sur l'Île Sauvage, tout le PNJ se pose d'un bloc sur la planète.
      const r = p.y === undefined ? repere({ x: p.x, y: sol, z: p.z }) : undefined;
      const v = new Vector3();
      pieces(p).forEach((piece, i) => {
        new Vector3(piece.x, piece.y, piece.z).rotateByQuaternionToRef(q, v);
        const pose = { x: p.x + v.x, y: sol + v.y, z: p.z + v.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w };
        r?.versPlanete(pose);
        const id = ctx.world.create();
        t.add(id, pose);
        shapes?.add(id, { glow: 0, ...piece.forme });
        if (i === 0) {
          pnjs.add(id, { cle: p.cle });
          bodies?.add(id, { shape: "cylinder", sx: 0.8, sy: 1.4, sz: 0.8, mass: 0 });
        }
      });
      poses++;
    }
    ctx.log(`${poses} PNJ guides en place`);
  });
}
