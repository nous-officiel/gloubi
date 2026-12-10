/**
 * Le PNJ guide, côté serveur : il le pose sur la Place au démarrage, fait de formes (plugin render),
 * et note quels sujets valent la peine (ceux dont le plugin est chargé). La conversation et la
 * recherche se passent entièrement côté client (client.ts) : rien à valider ici.
 *
 * Le guide : un corps (cylindre, solide si physics est là, porteur du composant `pnj`), une tête,
 * des yeux, un chapeau pointu et un « ! » doré qui flotte au-dessus, pour qu'on le repère de loin.
 */
import { Quaternion, Vector3 } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import type {} from "../physics/types.js";
import type {} from "../render/types.js";
import { GUIDE, SUJETS } from "./sujets.js";
import "./types.js";

type Forme = { kind: string; sx: number; sy: number; sz: number; color: string; glow?: number };
/** Une pièce du PNJ, dans son repère : il regarde vers +z, ses pieds sont en y = 0. */
type Piece = { x: number; y: number; z: number; forme: Forme };

const PEAU = "#f2d2b6";
const OR = "#ffcc4d";

/** Toutes les pièces du guide (la première est le corps). */
export function pieces(): Piece[] {
  return [
    { x: 0, y: 0.7, z: 0, forme: { kind: "cylinder", sx: 0.8, sy: 1.4, sz: 0.8, color: GUIDE.allure.corps } },
    { x: 0, y: 2.0, z: 0, forme: { kind: "sphere", sx: 0.62, sy: 0.62, sz: 0.62, color: PEAU } },
    { x: -0.12, y: 2.06, z: 0.27, forme: { kind: "sphere", sx: 0.09, sy: 0.11, sz: 0.06, color: "#1a1a1a" } },
    { x: 0.12, y: 2.06, z: 0.27, forme: { kind: "sphere", sx: 0.09, sy: 0.11, sz: 0.06, color: "#1a1a1a" } },
    { x: 0, y: 1.55, z: 0, forme: { kind: "cylinder", sx: 0.34, sy: 0.32, sz: 0.34, color: PEAU } }, // cou
    { x: 0, y: 2.55, z: 0, forme: { kind: "cone", sx: 0.62, sy: 0.75, sz: 0, color: GUIDE.allure.chapeau } },
    // Le « ! » doré : une barre et un point, qui brillent même la nuit.
    { x: 0, y: 3.55, z: 0, forme: { kind: "box", sx: 0.16, sy: 0.5, sz: 0.16, color: OR, glow: 1 } },
    { x: 0, y: 3.12, z: 0, forme: { kind: "sphere", sx: 0.18, sy: 0.18, sz: 0.18, color: OR, glow: 1 } },
  ];
}

export default function setup(ctx: ServerContext) {
  const pnjs = ctx.defineComponent("pnj", { sujets: "string" });
  ctx.on("world:ready", () => {
    const t = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    const bodies = ctx.component("body");
    const sujets = SUJETS.filter((s) => !s.requiert || ctx.component(s.requiert as never)).map((s) => s.cle);
    const lacet = Math.atan2(GUIDE.regarde.x - GUIDE.x, GUIDE.regarde.z - GUIDE.z);
    const q = Quaternion.RotationYawPitchRoll(lacet, 0, 0);
    const v = new Vector3();
    pieces().forEach((piece, i) => {
      new Vector3(piece.x, piece.y, piece.z).rotateByQuaternionToRef(q, v);
      const id = ctx.world.create();
      t.add(id, { x: GUIDE.x + v.x, y: GUIDE.y + v.y, z: GUIDE.z + v.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
      shapes?.add(id, { glow: 0, ...piece.forme });
      if (i === 0) {
        pnjs.add(id, { sujets: sujets.join(",") });
        bodies?.add(id, { shape: "cylinder", sx: 0.8, sy: 1.4, sz: 0.8, mass: 0 });
      }
    });
    ctx.log(`${GUIDE.nom} est sur la Place : ${sujets.length} sujets`);
  });
}
