/**
 * L'archipel : cinq îles flottantes autour de la Place (plugin arena), chacune avec son jeu.
 *
 * - Nord, la Tour du Vertige : un pont de planches qui tombent quand on marche dessus, puis
 *   46 marches en colimaçon. Au sommet, une couronne (exploit) et un plongeoir qui renvoie
 *   sur la Place.
 * - Est, l'Île aux Champignons : on y va par des pierres flottantes qui ondulent, puis des
 *   champignons rebondissants montent jusqu'à l'Île Céleste, tout là-haut (exploit).
 * - Sud, la Fosse à Balles : une piscine de balles. La seule sortie est un champignon.
 * - Ouest, le Flipper Géant : un pont gardé par des bras tournants, puis des bumpers et
 *   une toupie qui envoient valser les joueurs.
 *
 * Tout est fait de composants `shape` (plugin render) et `body` (plugin physics, facultatif).
 * La géographie est dans lieux.ts.
 */
import type { ServerContext } from "@gloubi/server/context";
import type {} from "../progression/types.js";
import {
  ARRIVEE,
  BALAYEURS,
  BRAS_EP,
  BRAS_Y,
  CASCADES,
  CHAMPIGNONS,
  ILES,
  REBOND,
  SOMMET,
  TOUR,
  TREMPLINS,
  ballistic,
  sweep,
  yaw,
  type NomIle,
  type Vec3,
} from "./lieux.js";

declare module "@gloubi/shared" {
  interface GameEvents {
    /** Un joueur a accompli un exploit (atteindre le sommet de la Tour, l'Île Céleste). */
    "archipel:exploit": { id: string; name: string; lieu: string };
  }
}

/** Ce que le client reçoit pour afficher un exploit. */
export interface Exploit {
  name: string;
  lieu: string;
  fois: number;
  premier: string;
}

interface Part {
  x?: number;
  y?: number;
  z?: number;
  /** Lacet (rad). */
  rot?: number;
  q?: { qx: number; qy: number; qz: number; qw: number };
  kind?: string;
  sx?: number;
  sy?: number;
  sz?: number;
  color?: string;
  glow?: number;
  /** Forme du corps physique, ou false pour un simple décor. Par défaut : celle de `kind` si possible. */
  body?: "box" | "sphere" | "cylinder" | false;
  mass?: number;
  kinematic?: boolean;
  restitution?: number;
  friction?: number;
  /** Corps sans rien à afficher (collision invisible). */
  invisible?: boolean;
}

const BOIS = ["#8a5a33", "#7a4e2b", "#94643a"];
const BALLES = ["#ff595e", "#ffca3a", "#8ac926", "#1982c4", "#6a4c93", "#ff924c", "#f15bb5", "#00f5d4"];

const PLANCHES = 10;
const PLANCHE_TREMBLE = 0.45; // s avant de tomber
const PLANCHE_REVIENT = 4; // s avant de revenir
const RESPAWN_Y = -20;

export default function setup(ctx: ServerContext) {
  const T = () => ctx.component("transform")!;
  const S = () => ctx.component("shape");
  const B = () => ctx.component("body");

  function put(p: Part): string {
    const id = ctx.world.create();
    T().add(id, { x: p.x ?? 0, y: p.y ?? 0, z: p.z ?? 0, ...(p.q ?? (p.rot ? yaw(p.rot) : {})) });
    const kind = p.kind ?? "box";
    if (!p.invisible) {
      S()?.add(id, { kind, sx: p.sx ?? 1, sy: p.sy ?? 1, sz: p.sz ?? p.sx ?? 1, color: p.color ?? "#cccccc", glow: p.glow ?? 0 });
    }
    const shape = p.body ?? (kind === "box" || kind === "sphere" || kind === "cylinder" ? kind : false);
    if (shape) {
      B()?.add(id, {
        shape,
        sx: p.sx ?? 1,
        sy: p.sy ?? 1,
        sz: p.sz ?? p.sx ?? 1,
        mass: p.mass ?? 0,
        kinematic: p.kinematic ?? false,
        ...(p.restitution !== undefined ? { restitution: p.restitution } : {}),
        ...(p.friction !== undefined ? { friction: p.friction } : {}),
      });
    }
    return id;
  }
  const deco = (p: Part) => put({ ...p, body: false });

  // --- Briques de décor -----------------------------------------------------------------------

  /** Une île flottante : disque d'herbe (solide), dessous de terre et de roche, cristaux. */
  function ile(nom: NomIle, herbe: string, terre = "#7a5534", roche = "#5f5750") {
    const { x, y, z, r } = ILES[nom];
    const d = r * 2;
    put({ x, y: y - 0.5, z, kind: "cylinder", sx: d, sy: 1, color: herbe });
    deco({ x, y: y - 1 - r * 0.15, z, kind: "cone", sx: d * 0.8, sy: r * 0.3, sz: d * 0.99, color: terre });
    deco({ x, y: y - 1 - r * 0.3 - r * 0.35, z, kind: "cone", sx: d * 0.3, sy: r * 0.7, sz: d * 0.8, color: roche });
    deco({ x, y: y - 1 - r * 0.3 - r * 0.7 - r * 0.25, z, kind: "cone", sx: 0, sy: r * 0.5, sz: d * 0.3, color: "#48423d" });
    // Cristaux qui pendent sous l'île et luisent la nuit.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + r;
      const k = r * 0.8;
      deco({ x: x + Math.cos(a) * k, y: y - 1 - r * 0.3 - 1.2, z: z + Math.sin(a) * k, kind: "cone", sx: 0, sy: 2.4, sz: 0.8, color: ILES[nom].couleur, glow: 0.8 });
    }
  }

  function sapin(x: number, y: number, z: number, h = 1) {
    put({ x, y: y + 0.8 * h, z, kind: "cylinder", sx: 0.45 * h, sy: 1.6 * h, color: "#5a3b22" });
    const verts = ["#2f6b3a", "#3a7d44", "#4a8f50"];
    for (let i = 0; i < 3; i++) {
      deco({ x, y: y + (1.6 + i * 1.05) * h, z, kind: "cone", sx: (2.8 - i * 0.75) * h, sy: 1.6 * h, sz: 0, color: verts[i] });
    }
  }

  function arbreRond(x: number, y: number, z: number, feuillage = "#4f9a3f", h = 1) {
    put({ x, y: y + 1 * h, z, kind: "cylinder", sx: 0.4 * h, sy: 2 * h, color: "#6b4426" });
    deco({ x, y: y + 2.6 * h, z, kind: "ellipsoid", sx: 2.8 * h, sy: 2.3 * h, sz: 2.8 * h, color: feuillage });
    deco({ x: x + 0.6 * h, y: y + 3.3 * h, z: z - 0.3 * h, kind: "ellipsoid", sx: 1.8 * h, sy: 1.5 * h, sz: 1.8 * h, color: feuillage });
  }

  function lanterne(x: number, y: number, z: number, couleur = "#ffcf70") {
    deco({ x, y: y + 1, z, kind: "cylinder", sx: 0.16, sy: 2, color: "#3b3027" });
    deco({ x, y: y + 2.15, z, kind: "sphere", sx: 0.5, color: couleur, glow: 1 });
  }

  /** Un champignon rebondissant (chapeau + pied ; s'il flotte, un rocher sous le pied). */
  function champignon(c: (typeof CHAMPIGNONS)[number], sol: number | null) {
    const capH = 1.6;
    const center = c.top - capH / 2;
    const rouge = c.top > 20 ? "#ff7ab6" : "#e0453a"; // les plus hauts virent au rose
    deco({ x: c.x, y: center, z: c.z, kind: "ellipsoid", sx: c.d, sy: capH, sz: c.d, color: rouge, glow: 0.2 });
    put({ x: c.x, y: c.top - 0.3, z: c.z, kind: "cylinder", sx: c.d * 0.95, sy: 0.6, invisible: true });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + c.x;
      const k = i === 0 ? 0 : 0.55;
      const v = Math.sqrt(1 - k * k);
      deco({ x: c.x + Math.cos(a) * k * (c.d / 2), y: center + v * (capH / 2), z: c.z + Math.sin(a) * k * (c.d / 2), kind: "sphere", sx: 0.55, color: "#fff4e0", glow: 0.15 });
    }
    const bas = sol ?? center - 3;
    const h = center - bas;
    put({ x: c.x, y: bas + h / 2, z: c.z, kind: "cylinder", sx: c.d * 0.28, sy: h, color: "#f1e3c8" });
    if (sol === null) {
      deco({ x: c.x, y: bas - 1, z: c.z, kind: "cone", sx: 0, sy: 2.2, sz: c.d * 0.55, color: "#6b6259" });
      deco({ x: c.x, y: bas + 0.02, z: c.z, kind: "cylinder", sx: c.d * 0.6, sy: 0.25, color: "#5b8a6b" });
      deco({ x: c.x, y: bas - 2.3, z: c.z, kind: "cone", sx: 0, sy: 1.2, sz: 0.5, color: ILES.champignons.couleur, glow: 0.8 });
    }
  }

  // --- État animé ------------------------------------------------------------------------------

  const planches: Array<{ id: string; home: { x: number; y: number; z: number }; etat: "ok" | "tremble" | "tombe"; t: number }> = [];
  const pierres: Array<{ id: string; x: number; z: number; base: number; phase: number }> = [];
  const bras: Array<{ id: string; pivot: Vec3; demi: number; vitesse: number; decalage: number }> = [];
  const bumpers: Array<{ id: string; x: number; z: number; flash: number }> = [];
  const balles: string[] = [];
  let couronne = "";

  ctx.on("world:ready", () => {
    // --- La Place (le sol est dans arena) : rose des vents, arbres, lanternes. ----------------
    deco({ y: 0.03, kind: "cylinder", sx: 3.4, sy: 0.06, color: "#e9e1cf" });
    const directions: Array<[NomIle, number, number]> = [
      ["tour", 0, 1],
      ["champignons", 1, 0],
      ["fosse", 0, -1],
      ["flipper", -1, 0],
    ];
    for (const [nom, dx, dz] of directions) {
      deco({ x: dx * 3, y: 0.03, z: dz * 3, rot: Math.atan2(dx, dz), kind: "box", sx: 0.7, sy: 0.06, sz: 3, color: ILES[nom].couleur, glow: 0.35 });
      deco({ x: dx * 4.9, y: 0.03, z: dz * 4.9, rot: Math.atan2(dx, dz) + Math.PI / 4, kind: "box", sx: 1, sy: 0.06, sz: 1, color: ILES[nom].couleur, glow: 0.35 });
      // Une lanterne de chaque côté de chaque pont.
      const bord = ILES.place.r - 1;
      lanterne(dx * bord + dz * 2.4, 0, dz * bord + dx * 2.4, ILES[nom].couleur);
      lanterne(dx * bord - dz * 2.4, 0, dz * bord - dx * 2.4, ILES[nom].couleur);
    }
    const arbres: Array<[number, string]> = [
      [30, "sapin"], [55, "rond"], [72, "cerisier"], [118, "sapin"], [145, "rond"],
      [205, "cerisier"], [232, "sapin"], [300, "rond"], [322, "sapin"], [342, "cerisier"],
    ];
    for (const [deg, sorte] of arbres) {
      const a = (deg * Math.PI) / 180;
      const x = Math.cos(a) * 19.5;
      const z = Math.sin(a) * 19.5;
      if (sorte === "sapin") sapin(x, 0, z, 1.1);
      else arbreRond(x, 0, z, sorte === "cerisier" ? "#f7a8c8" : "#4f9a3f", 1.1);
    }

    // Bassins d'où partent les cascades (l'eau elle-même est dans client.ts).
    for (const c of CASCADES) {
      deco({ x: c.x - c.dx * 2.2, y: c.y + 0.02, z: c.z - c.dz * 2.2, kind: "cylinder", sx: 4.4, sy: 0.08, color: c.couleur, glow: 0.45 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        deco({ x: c.x - c.dx * 2.2 + Math.cos(a) * 2.3, y: c.y + 0.15, z: c.z - c.dz * 2.2 + Math.sin(a) * 2.3, kind: "ellipsoid", sx: 0.9, sy: 0.45, sz: 0.7, color: "#9a948c" });
      }
    }

    // --- Nord : pont des planches traîtresses, Tour du Vertige. --------------------------------
    ile("tour", "#6f9e55");
    const n0 = ILES.place.r - 0.5;
    const n1 = ILES.tour.z - ILES.tour.r + 0.5;
    const pas = (n1 - n0) / PLANCHES;
    for (let i = 0; i < PLANCHES; i++) {
      const home = { x: 0, y: -0.15, z: n0 + pas * (i + 0.5) };
      const id = put({ ...home, kind: "box", sx: 2.6, sy: 0.3, sz: pas - 0.25, color: BOIS[i % 3] });
      planches.push({ id, home, etat: "ok", t: 0 });
    }
    const { x: tx, z: tz } = ILES.tour;
    put({ x: tx, y: SOMMET / 2, z: tz, kind: "cylinder", sx: TOUR.colonne, sy: SOMMET, color: "#c2b59b" });
    for (let i = 0; i < TOUR.marches; i++) {
      const a = i * TOUR.angle; // la première (et la dernière) marche est côté nord, à l'opposé du pont
      const top = TOUR.premiere + i * TOUR.montee;
      put({
        x: tx + Math.sin(a) * TOUR.rayon,
        y: top - 0.18,
        z: tz + Math.cos(a) * TOUR.rayon,
        rot: a,
        kind: "box",
        sx: 1.35,
        sy: 0.36,
        sz: 2.6,
        color: i % 2 ? "#d9c7a3" : "#bfa982",
      });
      // Une petite flamme toutes les 5 marches, pour voir l'escalier la nuit.
      if (i % 5 === 2) {
        deco({ x: tx + Math.sin(a) * (TOUR.rayon + 1.1), y: top + 0.25, z: tz + Math.cos(a) * (TOUR.rayon + 1.1), kind: "sphere", sx: 0.3, color: "#ffb347", glow: 1 });
      }
    }
    // Plongeoir vers la Place, et couronne au sommet.
    const [plongeoir] = TREMPLINS as [Vec3, Vec3];
    const z0 = tz - TOUR.colonne / 2 + 0.2;
    const z1 = plongeoir.z - 1;
    put({ x: tx, y: SOMMET - 0.15, z: (z0 + z1) / 2, kind: "box", sx: 1.5, sy: 0.3, sz: z0 - z1, color: "#8a5a33" });
    couronne = deco({ x: tx, y: SOMMET + 2, z: tz, kind: "torus", sx: 1.5, sy: 0.28, color: "#ffd166", glow: 0.9 });
    deco({ x: tx, y: SOMMET + 2, z: tz, kind: "sphere", sx: 0.5, color: "#fff3b0", glow: 1 });
    for (const [dx, dz] of [[-7, 3], [6, 5], [-5, -6], [7, -4], [0, 9], [-9, -1]] as const) sapin(tx + dx, 0, tz + dz, 0.9 + Math.abs(dx) * 0.03);

    // --- Est : pierres flottantes, Île aux Champignons, et l'escalier de champignons. -----------
    ile("champignons", "#5b8a6b", "#6a4a5a");
    const e0 = ILES.place.r;
    const e1 = ILES.champignons.x - ILES.champignons.r;
    const nPierres = 5;
    for (let i = 0; i < nPierres; i++) {
      const x = e0 + ((e1 - e0) * (i + 0.6)) / (nPierres + 0.2);
      const z = i % 2 ? -1.3 : 1.3;
      const base = -0.5 - (i / nPierres) * 0.6;
      const id = put({ x, y: base - 0.4, z, kind: "cylinder", sx: 2.6, sy: 0.8, color: "#8c8a99", kinematic: true });
      pierres.push({ id, x, z, base, phase: i * 1.3 });
    }
    for (const c of CHAMPIGNONS.slice(0, -1)) {
      const dansIle = Math.hypot(c.x - ILES.champignons.x, c.z - ILES.champignons.z) < ILES.champignons.r - c.d / 2;
      champignon(c, dansIle ? ILES.champignons.y : null);
    }
    // Petits champignons lumineux, pour l'ambiance.
    const lumi = ["#7df9ff", "#c77dff", "#7dffb3"];
    for (let i = 0; i < 14; i++) {
      const a = i * 2.39996;
      const k = 3 + (i % 5) * 2;
      const x = ILES.champignons.x + Math.cos(a) * k;
      const z = ILES.champignons.z + Math.sin(a) * k;
      if (CHAMPIGNONS.some((c) => Math.hypot(c.x - x, c.z - z) < c.d / 2 + 0.8)) continue;
      const h = 0.4 + (i % 3) * 0.3;
      const y = ILES.champignons.y;
      deco({ x, y: y + h / 2, z, kind: "cylinder", sx: 0.14, sy: h, color: "#e8e0ff" });
      deco({ x, y: y + h, z, kind: "ellipsoid", sx: 0.6 + (i % 2) * 0.3, sy: 0.3, sz: 0.6 + (i % 2) * 0.3, color: lumi[i % 3], glow: 0.9 });
    }

    // --- En l'air : l'Île Céleste. --------------------------------------------------------------
    ile("celeste", "#b8e3d4", "#8fa3c9", "#7b86b8");
    const cel = ILES.celeste;
    const cristaux: Array<[number, number, number, string]> = [
      [0, 0, 5, "#8be9ff"], [1.6, 0.8, 3.2, "#c3a6ff"], [-1.2, 1.4, 2.6, "#8be9ff"], [0.6, -1.6, 2.2, "#ffffff"],
    ];
    for (const [dx, dz, h, c] of cristaux) {
      put({ x: cel.x + dx, y: cel.y + h / 2, z: cel.z + dz, kind: "cone", sx: h * 0.42, sy: h, sz: 0, color: c, glow: 0.7, body: "cylinder" });
    }
    for (const [dx, dz] of [[4, -3], [-4, -4], [5, 3]] as const) arbreRond(cel.x + dx, cel.y, cel.z + dz, "#f7a8c8", 0.8);

    // Tremplins (le plongeoir de la tour, et celui de l'Île Céleste).
    for (const t of TREMPLINS) {
      deco({ x: t.x, y: t.y + 0.04, z: t.z, kind: "cylinder", sx: 1.8, sy: 0.08, color: "#ffd166", glow: 0.8 });
      deco({ x: t.x, y: t.y + 0.6, z: t.z, kind: "torus", sx: 1.6, sy: 0.12, color: "#fff3b0", glow: 1 });
    }

    // --- Sud : pont des lanternes, Fosse à Balles. -------------------------------------------
    ile("fosse", "#7fb069");
    const s0 = -(ILES.place.r - 0.5);
    const s1 = ILES.fosse.z + ILES.fosse.r - 0.5;
    put({ y: -0.2, z: (s0 + s1) / 2, kind: "box", sx: 4, sy: 0.4, sz: s0 - s1, color: "#94643a" });
    for (let z = s0 - 2; z > s1 + 1; z -= 4.5) {
      lanterne(2.2, -0.2, z);
      lanterne(-2.2, -0.2, z);
    }
    const fz = ILES.fosse.z - 1; // centre de la fosse
    const demi = 6;
    const mur = { kind: "box", sy: 2.4, y: 1.2, color: "#f4f1de", glow: 0.05 } as const;
    put({ ...mur, x: 0, z: fz + demi, sx: demi * 2 + 0.5, sz: 0.5 });
    put({ ...mur, x: 0, z: fz - demi, sx: demi * 2 + 0.5, sz: 0.5 });
    put({ ...mur, x: demi, z: fz, sx: 0.5, sz: demi * 2 });
    put({ ...mur, x: -demi, z: fz, sx: 0.5, sz: demi * 2 });
    for (const [h, dz] of [[0.8, 2.6], [1.6, 1.4]] as const) {
      put({ x: 0, y: h / 2, z: fz + demi + dz, kind: "box", sx: 3, sy: h, sz: 1.2, color: "#e07a5f" });
    }
    for (let i = 0; i < 84; i++) {
      const col = i % 7;
      const row = Math.floor(i / 7) % 6;
      const layer = Math.floor(i / 42);
      balles.push(
        put({
          x: -4.8 + col * 1.6 + layer * 0.5,
          y: 0.5 + layer * 1.2,
          z: fz - 4.5 + row * 1.6 + layer * 0.5,
          kind: "sphere",
          sx: 0.8,
          color: BALLES[i % BALLES.length],
          mass: 0.15,
          restitution: 0.55,
          friction: 0.3,
        }),
      );
    }
    champignon(CHAMPIGNONS[CHAMPIGNONS.length - 1]!, 0);
    for (const [dx, dz] of [[-9, 4], [9, 6], [-8, -7], [9, -6]] as const) arbreRond(dx, 0, ILES.fosse.z + dz, dx > 0 ? "#f7a8c8" : "#5aa84a");

    // --- Ouest : pont des balayeurs, Flipper Géant. -------------------------------------------
    ile("flipper", "#2b2946", "#3d2f5a", "#2a2440");
    const w0 = -(ILES.place.r - 0.5);
    const w1 = ILES.flipper.x + ILES.flipper.r - 0.5;
    put({ x: (w0 + w1) / 2, y: -0.2, kind: "box", sx: w0 - w1, sy: 0.4, sz: 3.2, color: "#4a4e69" });
    for (const [k, b] of BALAYEURS.entries()) {
      const pivot = { x: b.x, y: b.y + BRAS_Y, z: b.z };
      put({ x: b.x, y: b.y + 0.8, z: b.z, kind: "cylinder", sx: 0.5, sy: 1.6, color: "#22223b" });
      deco({ x: b.x, y: b.y + 1.75, z: b.z, kind: "sphere", sx: 0.5, color: "#ff4d6d", glow: 1 });
      for (let j = 0; j < b.bras; j++) {
        const id = put({ ...pivot, kind: "box", sx: b.demi * 2, sy: BRAS_EP, sz: BRAS_EP, color: k % 2 ? "#ffd166" : "#ff4d6d", glow: 0.35, kinematic: true });
        bras.push({ id, pivot, demi: b.demi, vitesse: b.vitesse, decalage: (j * Math.PI) / b.bras });
      }
    }
    const fl = ILES.flipper;
    for (const [i, d] of [4, 7.5, 11].entries()) {
      deco({ x: fl.x, y: 0.02, z: fl.z, kind: "torus", sx: d * 2, sy: 0.18, color: ["#b388ff", "#4cc9f0", "#f72585"][i], glow: 0.9 });
    }
    const neon = ["#f72585", "#4cc9f0", "#ffd60a", "#80ffdb"];
    for (let i = 0; i < 7; i++) {
      const a = ((i + 0.5) / 7) * Math.PI * 2;
      const x = fl.x + Math.cos(a) * 8.5;
      const z = fl.z + Math.sin(a) * 8.5;
      const id = put({ x, y: 0.6, z, kind: "cylinder", sx: 1.8, sy: 1.2, color: neon[i % neon.length], glow: 0.5 });
      deco({ x, y: 1.25, z, kind: "ellipsoid", sx: 1.5, sy: 0.4, sz: 1.5, color: "#ffffff", glow: 0.6 });
      bumpers.push({ id, x, z, flash: 0 });
    }
  });

  // --- Mécaniques ------------------------------------------------------------------------------

  let temps = 0;
  const lastY = new Map<string, number>();
  const cooldown = new Map<string, number>(); // `${joueur}:${chose}` -> temps de fin
  const libre = (id: string, chose: string, duree: number) => {
    const key = `${id}:${chose}`;
    if ((cooldown.get(key) ?? 0) > temps) return false;
    cooldown.set(key, temps + duree);
    return true;
  };
  const launch = (id: string, v: Vec3) => ctx.emit("physics:launch", { id, ...v });

  const exploits = ctx.store.get<Record<string, { premier: string; fois: number }>>("exploits") ?? {};
  const dedans = new Set<string>(); // `${joueur}:${lieu}` : déjà sur place, pas de nouvel exploit
  function exploit(id: string, lieu: string, atteint: boolean) {
    const key = `${id}:${lieu}`;
    if (!atteint) return void dedans.delete(key);
    if (dedans.has(key)) return;
    dedans.add(key);
    if (!libre(id, `exploit-${lieu}`, 30)) return;
    const name = ctx.component("player")?.get(id)?.name ?? "quelqu'un";
    const rec = (exploits[lieu] ??= { premier: name, fois: 0 });
    rec.fois++;
    ctx.store.set("exploits", exploits);
    const payload: Exploit = { name, lieu, fois: rec.fois, premier: rec.premier };
    ctx.broadcast("exploit", payload);
    ctx.emit("archipel:exploit", { id, name, lieu });
    const objectif = OBJECTIFS.find((o) => o.lieu === lieu);
    if (objectif) ctx.emit("progression:avance", { id: objectif.id, valeur: 1, par: name });
  }
  // Les exploits sont aussi des objectifs de la carte (plugin progression).
  const OBJECTIFS = [
    { id: "archipel:tour", lieu: "le sommet de la Tour du Vertige", titre: "Atteindre le sommet de la Tour du Vertige", detail: "Au nord de la Place : 46 marches, et des planches qui tombent.",
      dessin: "M34 92 L34 24 L66 24 L66 92 M28 24 L28 12 L36 12 L36 18 L46 18 L46 12 L54 12 L54 18 L64 18 L64 12 L72 12 L72 24 Z M34 84 L66 74 M34 66 L66 56 M34 48 L66 38 M46 92 L46 82 L54 82 L54 92" },
    { id: "archipel:celeste", lieu: "l'Île Céleste", titre: "Poser le pied sur l'Île Céleste", detail: "À l'est, de champignon en champignon jusqu'à l'île qui flotte dans le ciel.",
      dessin: "M10 48 L90 48 L70 68 L58 64 L50 90 L42 66 L28 66 Z M26 48 Q24 34 36 34 Q40 20 54 26 Q66 18 72 32 Q82 32 80 48 M14 30 L18 26 M84 16 L88 20 M50 8 L50 14" },
  ];
  ctx.on("progression:declarer", (d) => {
    for (const { id, titre, detail, dessin } of OBJECTIFS) d.objectifs.push({ id, titre, detail, dessin });
  });
  // Relance de prestige : les records d'exploits repartent de zéro.
  ctx.on("progression:relance", () => {
    for (const k of Object.keys(exploits)) delete exploits[k];
    ctx.store.set("exploits", exploits);
  });

  ctx.on("player:leave", ({ id }) => {
    lastY.delete(id);
    for (const key of cooldown.keys()) if (key.startsWith(`${id}:`)) cooldown.delete(key);
    for (const key of dedans) if (key.startsWith(`${id}:`)) dedans.delete(key);
  });

  ctx.on("tick", ({ dt }) => {
    temps += dt;
    const transforms = T();
    const bodies = B();
    const shapes = S();

    // Pierres qui ondulent, bras qui tournent, couronne qui pivote.
    for (const p of pierres) {
      const t = transforms.get(p.id);
      if (t) t.y = p.base - 0.4 + Math.sin(temps * 1.1 + p.phase) * 0.55;
    }
    for (const b of bras) {
      const t = transforms.get(b.id);
      if (t) Object.assign(t, yaw(temps * b.vitesse + b.decalage));
    }
    const tc = transforms.get(couronne);
    if (tc) {
      const a = temps * 1.2;
      // Couronne debout (rotation de 90° autour de x) qui tourne autour de la verticale.
      Object.assign(tc, { qx: Math.cos(a / 2) * Math.SQRT1_2, qy: Math.sin(a / 2) * Math.SQRT1_2, qz: -Math.sin(a / 2) * Math.SQRT1_2, qw: Math.cos(a / 2) * Math.SQRT1_2 });
      tc.y = SOMMET + 2 + Math.sin(temps * 2) * 0.15;
    }
    for (const b of bumpers) {
      if (b.flash <= 0) continue;
      b.flash -= dt;
      const s = shapes?.get(b.id);
      if (s && b.flash <= 0) s.glow = 0.5;
    }

    // Planches : tremblent, tombent, reviennent.
    for (const p of planches) {
      const t = transforms.get(p.id);
      const body = bodies?.get(p.id);
      if (!t || !body) continue;
      p.t -= dt;
      if (p.etat === "tremble") {
        t.x = p.home.x + Math.sin(temps * 60) * 0.05;
        if (p.t <= 0) {
          p.etat = "tombe";
          p.t = PLANCHE_REVIENT;
          body.mass = 1;
        }
      } else if (p.etat === "tombe" && p.t <= 0) {
        p.etat = "ok";
        body.mass = 0;
        Object.assign(t, { ...p.home, qx: 0, qy: 0, qz: 0, qw: 1 });
      }
    }

    // Balles tombées de la fosse : elles y retombent.
    for (const id of balles) {
      const t = transforms.get(id);
      if (t && t.y < RESPAWN_Y) Object.assign(t, { x: (Math.random() - 0.5) * 8, y: 4, z: ILES.fosse.z - 1 + (Math.random() - 0.5) * 8 });
    }

    // Ce qui arrive aux joueurs.
    for (const id of ctx.world.query("player", "transform")) {
      const p = transforms.get(id)!;
      const descend = p.y - (lastY.get(id) ?? p.y) <= 0.02;
      lastY.set(id, p.y);

      for (const pl of planches) {
        if (pl.etat !== "ok") continue;
        if (Math.abs(p.x - pl.home.x) < 1.6 && Math.abs(p.z - pl.home.z) < 1.2 && p.y > 0 && p.y < 1.4) {
          pl.etat = "tremble";
          pl.t = PLANCHE_TREMBLE;
        }
      }

      for (const [i, c] of CHAMPIGNONS.entries()) {
        const dy = p.y - c.top;
        if (!descend || dy < 0.2 || dy > 1.4) continue;
        if (Math.hypot(p.x - c.x, p.z - c.z) > c.d / 2 + 0.2) continue;
        if (libre(id, `champi-${i}`, 0.4)) launch(id, { x: 0, y: REBOND, z: 0 });
      }

      for (const b of bras) {
        const angle = temps * b.vitesse + b.decalage;
        const dir = sweep(p, b.pivot, angle, b.demi, b.vitesse);
        if (dir && libre(id, `bras-${b.id}`, 0.7)) launch(id, { x: dir.x * 9, y: 5.5, z: dir.z * 9 });
      }

      for (const b of bumpers) {
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.5 || p.y > 2 || !libre(id, `bumper-${b.id}`, 0.4)) continue;
        launch(id, { x: (dx / (d || 1)) * 12, y: 4.5, z: (dz / (d || 1)) * 12 });
        b.flash = 0.15;
        const s = shapes?.get(b.id);
        if (s) s.glow = 1;
      }

      for (const t of TREMPLINS) {
        if (Math.hypot(p.x - t.x, p.z - t.z) > 1 || Math.abs(p.y - t.y - 0.5) > 0.7) continue;
        if (!libre(id, "tremplin", 2)) continue;
        const to = { x: ARRIVEE.x + (Math.random() - 0.5) * 6, y: ARRIVEE.y, z: ARRIVEE.z + (Math.random() - 0.5) * 6 };
        launch(id, ballistic(p, to, 3.2));
      }

      exploit(id, "le sommet de la Tour du Vertige", Math.hypot(p.x - ILES.tour.x, p.z - ILES.tour.z) < TOUR.colonne / 2 + 0.3 && p.y > SOMMET + 0.2);
      exploit(id, "l'Île Céleste", Math.hypot(p.x - ILES.celeste.x, p.z - ILES.celeste.z) < ILES.celeste.r && p.y > ILES.celeste.y + 0.2);
    }
  });
}
