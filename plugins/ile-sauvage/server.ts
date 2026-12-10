/**
 * L'Île Sauvage : une grande île au pôle nord de la planète, 150 m sous l'archipel. On y tombe en
 * sautant de la Place (le plugin parachute aide à arriver entier), on y fouille les maisons, on
 * s'y bat (plugin combat). Le relief est dans terrain.ts (la carte de l'île) et globe.ts (la carte
 * enroulée autour de la planète), le même calcul côté client et serveur ; ici on pose ce qui se
 * touche : le sol (`physics:maillage`), les bâtiments (formes `shape` + `body`), les meubles et
 * objets (`modele`), les troncs des arbres, le butin, et la mer (on s'y noie).
 *
 * Tout est construit à plat, sur la carte, puis posé sur la planète (`planetiser`, physics/planete.ts) :
 * chaque bâtiment d'un bloc autour de son origine.
 * Pour bâtir à ton tour sur l'île : `MER + hauteur(x, z)` donne le y du sol sur la carte, `LIEUX`
 * les lieux, puis `planetiser`.
 */
import { Quaternion } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import type {} from "../combat/types.js";
import type {} from "../physics/types.js";
import type {} from "../progression/types.js";
import type {} from "../render/types.js";
import type {} from "./types.js";
import { aplatir, planetiser, type Pose, repere, type Repere } from "../physics/planete.js";
import { maillageFace, morceaux } from "./globe.js";
import { arbres, hauteur, LIEUX, type Lieu, MER, rochers, hasard } from "./terrain.js";

/** Au-delà de cette distance (m) de l'origine de son bâtiment, un objet se pose sur la planète tout seul. */
const BLOC = 15;

/** Un morceau de décor, dans le repère d'un bâtiment (origine au sol, au centre ; la porte regarde vers +z). */
interface Bloc {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  /** Lacet et tangage (rad), en plus de l'orientation du bâtiment. */
  rot?: number;
  pente?: number;
  color: string;
  kind?: "box" | "cylinder" | "cone" | "sphere";
  glow?: number;
  solide?: boolean;
}

/** Un trou dans un mur : centre à `t` m du début du mur, largeur `w`, de `bas` à `haut`. */
interface Trou {
  t: number;
  w: number;
  bas: number;
  haut: number;
}

const MURS = ["#e8dcc4", "#d9c7a7", "#c9b79a", "#e3d2b8", "#bfa98a", "#d7c6b5"];
const TOITS = ["#9e3d2f", "#7a3b2e", "#5b4a3f", "#8a4a32", "#475a6b"];
const EP = 0.3; // épaisseur des murs
const ETAGE = 3;

/** Ce qu'on trouve dans une maison ordinaire, et dans un camp militaire (tirage pondéré). */
const COMMUN: Array<[string, number]> = [["soin", 3], ["munitions", 3], ["pistolet", 3], ["arbalete", 1.2], ["mitraillette", 0.8]];
const MILITAIRE: Array<[string, number]> = [["mitraillette", 3], ["munitions", 3], ["arbalete", 1.5], ["soin", 2], ["pistolet", 1]];

/** Secondes sous l'eau avant de se noyer, puis dégâts par seconde. */
const APNEE = 4;
const NOYADE = 15;

export default function setup(ctx: ServerContext) {
  const sol = (x: number, z: number) => MER + hauteur(x, z) - 0.05;
  const alea = hasard(9);

  const T = () => ctx.component("transform")!;
  /** Les repères des bâtiments (un par origine `o`) : tout un bâtiment se pose d'un bloc. */
  const reperes = new WeakMap<object, Repere>();
  /** Ajoute le transform `t` (carte plate) posé sur la planète, avec le bâtiment `o` s'il est proche. */
  function ajouter(id: string, t: Pose, o?: { x: number; y: number; z: number }) {
    if (o && Math.hypot(t.x - o.x, t.z - o.z) < BLOC) {
      let r = reperes.get(o);
      if (!r) reperes.set(o, (r = repere(o)));
      r.versPlanete(t);
    } else planetiser(t, { x: t.x, y: t.y, z: t.z });
    return T().add(id, t);
  }

  function quat(rot: number, pente = 0) {
    const q = Quaternion.RotationYawPitchRoll(rot, pente, 0);
    return { qx: q.x, qy: q.y, qz: q.z, qw: q.w };
  }

  /** Pose un bloc dans le repère (ox, oy, oz, rot) d'un bâtiment. */
  function pose(o: { x: number; y: number; z: number; rot: number }, b: Bloc): string {
    const c = Math.cos(o.rot);
    const s = Math.sin(o.rot);
    const id = ctx.world.create();
    ajouter(id, { x: o.x + b.x * c + b.z * s, y: o.y + b.y, z: o.z - b.x * s + b.z * c, ...quat(o.rot + (b.rot ?? 0), b.pente ?? 0) }, o);
    const kind = b.kind ?? "box";
    ctx.component("shape")?.add(id, { kind, sx: b.sx, sy: b.sy, sz: b.sz, color: b.color, glow: b.glow ?? 0 });
    if (b.solide !== false && kind !== "cone") {
      ctx.component("body")?.add(id, { shape: kind, sx: b.sx, sy: b.sy, sz: b.sz, mass: 0 });
    }
    return id;
  }

  /** Un modèle 3D (enregistré côté client), avec une boîte de collision facultative [sx, sy, sz]. */
  function objet(o: { x: number; y: number; z: number; rot: number }, nom: string, echelle: number, x: number, z: number, rot = 0, boite?: [number, number, number], y = 0) {
    const c = Math.cos(o.rot);
    const s = Math.sin(o.rot);
    const wx = o.x + x * c + z * s;
    const wz = o.z - x * s + z * c;
    const h = boite ? boite[1] / 2 : 0;
    const id = ctx.world.create();
    ajouter(id, { x: wx, y: o.y + y + h, z: wz, ...quat(o.rot + rot) }, o);
    ctx.component("modele")?.add(id, { nom, echelle, dy: -h, tourne: 0 });
    if (boite) ctx.component("body")?.add(id, { shape: "box", sx: boite[0], sy: boite[1], sz: boite[2], mass: 0 });
    return id;
  }

  /** Une lampe : une ampoule qui brille (visible de loin) et une vraie lumière (plugin render). */
  function lampe(o: { x: number; y: number; z: number; rot: number }, x: number, y: number, z: number, l: { couleur?: string; portee?: number; intensite?: number; vacille?: boolean } = {}) {
    const couleur = l.couleur ?? "#ffd59a";
    const id = pose(o, { x, y, z, sx: 0.28, sy: 0.28, sz: 0.28, kind: "sphere", color: couleur, glow: 1, solide: false });
    ctx.component("lumiere")?.add(id, { couleur, portee: l.portee ?? 9, intensite: l.intensite ?? 1.1, vacille: l.vacille ?? false });
    return id;
  }

  /** Un lampadaire (modèle) et sa lumière, en haut. */
  function lampadaire(o: { x: number; y: number; z: number; rot: number }, x: number, z: number) {
    const id = objet(o, "lampadaire", 5, x, z);
    ctx.component("lumiere")?.add(id, { couleur: "#ffe2a0", portee: 15, intensite: 1.3, dy: 4.4 });
  }

  function butin(o: { x: number; y: number; z: number; rot: number }, x: number, z: number, table = COMMUN, y = 0) {
    const butins = ctx.component("butin");
    if (!butins) return;
    let total = 0;
    for (const [, p] of table) total += p;
    let r = alea() * total;
    let sorte = table[0]![0];
    for (const [s, p] of table) if ((r -= p) <= 0) {
      sorte = s;
      break;
    }
    const c = Math.cos(o.rot);
    const s = Math.sin(o.rot);
    const id = ctx.world.create();
    ajouter(id, { x: o.x + x * c + z * s, y: o.y + y + 0.5, z: o.z - x * s + z * c, qx: 0, qy: 0, qz: 0, qw: 1 }, o);
    butins.add(id, { sorte, retour: 45 + alea() * 30, attente: 0 });
  }

  /** Un mur droit de (ax, az) à (bx, bz), haut de h, posé à y0, percé de trous. */
  function mur(o: { x: number; y: number; z: number; rot: number }, ax: number, az: number, bx: number, bz: number, y0: number, h: number, color: string, trous: Trou[] = []) {
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    const rot = Math.atan2(dx, dz);
    const piece = (t0: number, t1: number, bas: number, haut: number) => {
      if (t1 - t0 < 0.05 || haut - bas < 0.05) return;
      const t = (t0 + t1) / 2;
      pose(o, { x: ax + dx * t, y: y0 + (bas + haut) / 2, z: az + dz * t, sx: EP, sy: haut - bas, sz: t1 - t0, rot, color });
    };
    let t = 0;
    for (const trou of [...trous].sort((a, b) => a.t - b.t)) {
      const a = trou.t - trou.w / 2;
      const b = trou.t + trou.w / 2;
      piece(t, a, 0, h);
      piece(a, b, 0, trou.bas);
      piece(a, b, trou.haut, h);
      t = b;
    }
    piece(t, len, 0, h);
  }

  /** Toit à deux pans, faîtage le long de x. */
  function toit(o: { x: number; y: number; z: number; rot: number }, w: number, d: number, y: number, color: string, pente = 0.55) {
    const debord = 0.5;
    const demi = d / 2 + debord;
    const long = demi / Math.cos(pente);
    const haut = Math.tan(pente) * (d / 2);
    for (const cote of [1, -1]) {
      // Pan incliné : son +z local descend vers l'avant-toit ; centre à mi-chemin du faîtage au bord.
      pose(o, { x: 0, y: y + haut - (Math.tan(pente) * demi) / 2, z: (cote * demi) / 2, sx: w + debord * 2, sy: 0.22, sz: long, rot: cote > 0 ? 0 : Math.PI, pente, color });
    }
    // Pignons : des triangles approchés par des redents de bois, sous le toit (décor).
    const n = 5;
    for (const bout of [1, -1]) {
      for (let i = 0; i < n; i++) {
        const large = d * (1 - (i + 1) / n);
        if (large < 0.2) continue;
        pose(o, { x: (bout * (w - EP)) / 2, y: y + haut * ((i + 0.5) / n), z: 0, sx: EP, sy: haut / n, sz: large, color: "#a07a52", solide: false });
      }
    }
    return haut;
  }

  /**
   * Une maison : murs percés (porte devant, fenêtres), plancher, étages, toit, meubles, butin.
   * Origine : centre au sol. Porte vers +z (l'orientation `rot` du lieu).
   */
  function maison(x: number, z: number, rot: number, w: number, d: number, etages = 1) {
    const o = { x, y: sol(x, z), z, rot };
    const murs = MURS[Math.floor(alea() * MURS.length)]!;
    const toitC = TOITS[Math.floor(alea() * TOITS.length)]!;
    // Socle : rattrape la pente et sert de plancher.
    pose(o, { x: 0, y: -0.6, z: 0, sx: w + 0.4, sy: 1.6, sz: d + 0.4, color: "#8b8378" });
    pose(o, { x: 0, y: -0.55, z: d / 2 + 0.8, sx: 1.8, sy: 1.2, sz: 1.2, color: "#8b8378" }); // perron
    o.y += 0.2;
    for (let e = 0; e < etages; e++) {
      const y0 = e * ETAGE;
      const fen = (t: number): Trou => ({ t, w: 1.2, bas: 1, haut: 2.1 });
      const devant: Trou[] = e === 0 ? [{ t: w / 2, w: 1.4, bas: -1, haut: 2.3 }, fen(w * 0.2)] : [fen(w * 0.3), fen(w * 0.7)];
      mur(o, -w / 2, d / 2, w / 2, d / 2, y0, ETAGE, murs, devant);
      mur(o, w / 2, -d / 2, -w / 2, -d / 2, y0, ETAGE, murs, [fen(w * 0.5)]);
      mur(o, -w / 2 + EP / 2, -d / 2, -w / 2 + EP / 2, d / 2, y0, ETAGE, murs, [fen(d / 2)]);
      mur(o, w / 2 - EP / 2, d / 2, w / 2 - EP / 2, -d / 2, y0, ETAGE, murs, e === 0 && d > 6 ? [{ t: d * 0.7, w: 1.2, bas: -1, haut: 2.2 }] : [fen(d / 2)]);
      if (e > 0) {
        // Plancher de l'étage, avec une trémie pour l'escalier.
        pose(o, { x: 1, y: y0 - 0.1, z: 0, sx: w - 2, sy: 0.2, sz: d, color: "#9a7b55" });
        pose(o, { x: -w / 2 + 1, y: y0 - 0.1, z: -d / 2 + 1, sx: 2, sy: 0.2, sz: 2, color: "#9a7b55" });
      }
    }
    // Escalier le long du mur gauche (marches de 25 cm).
    if (etages > 1) {
      const n = Math.ceil(ETAGE / 0.25);
      const prof = (d - 2.4) / n;
      for (let i = 0; i < n; i++) {
        pose(o, { x: -w / 2 + 1, y: (i + 1) * 0.25 - 0.125, z: d / 2 - 0.8 - i * prof, sx: 1.6, sy: 0.25, sz: prof + 0.02, color: "#7d5f3f" });
      }
    }
    const haut = etages * ETAGE;
    toit(o, w, d, haut, toitC);
    for (let e = 0; e < etages; e++) lampe(o, w * 0.15, e * ETAGE + ETAGE - 0.35, -0.3);
    // Meubles : un autre plugin peut s'en charger (voir "ile-sauvage:maison" dans types.ts).
    const m = { x: o.x, y: o.y, z: o.z, rot: o.rot, w, d, etages, etage: ETAGE, meublee: false, table: { x: w * 0.15, z: -0.3, y: 0.85 } };
    ctx.emit("ile-sauvage:maison", m);
    if (!m.meublee) {
      objet(o, "lit", 0.7, w / 2 - 1, -d / 2 + 1.3, 0, [1.1, 0.7, 2.1], etages > 1 ? ETAGE : 0);
      objet(o, "table", 0.8, w * 0.15, -0.3, 0, [1.5, 0.8, 1.5]);
      objet(o, "chaise", 0.8, w * 0.15 + 1.1, -0.3, -Math.PI / 2);
      if (alea() < 0.5) objet(o, "canape", 0.7, w * 0.25, -d / 2 + 0.8, 0, [2.1, 0.85, 1.1]);
      if (alea() < 0.6) objet(o, "coffre", 0.6, -w / 2 + 0.9, -d / 2 + 0.8, 0, [1, 0.8, 0.85]);
    }
    butin(o, m.table.x, m.table.z, COMMUN, m.table.y);
    butin(o, w / 2 - 1.2, d / 2 - 1.2);
    if (etages > 1) butin(o, w / 2 - 1, -d / 2 + 3, COMMUN, ETAGE);
    return o;
  }

  /** Une grange : grand volume, grande porte, une mezzanine de bottes de foin. */
  function grange(x: number, z: number, rot: number) {
    const w = 12;
    const d = 9;
    const o = { x, y: sol(x, z), z, rot };
    pose(o, { x: 0, y: -0.6, z: 0, sx: w + 0.4, sy: 1.6, sz: d + 0.4, color: "#7d756b" });
    o.y += 0.2;
    const h = 5.5;
    const rouge = "#8e2f25";
    mur(o, -w / 2, d / 2, w / 2, d / 2, 0, h, rouge, [{ t: w / 2, w: 4, bas: -1, haut: 4 }]);
    mur(o, w / 2, -d / 2, -w / 2, -d / 2, 0, h, rouge, [{ t: w / 2, w: 2, bas: -1, haut: 2.4 }]);
    mur(o, -w / 2 + EP / 2, -d / 2, -w / 2 + EP / 2, d / 2, 0, h, rouge, [{ t: d / 2, w: 1.4, bas: 2.5, haut: 3.6 }]);
    mur(o, w / 2 - EP / 2, d / 2, w / 2 - EP / 2, -d / 2, 0, h, rouge, [{ t: d / 2, w: 1.4, bas: 2.5, haut: 3.6 }]);
    toit(o, w, d, h, "#5b4a3f", 0.7);
    lampe(o, -w / 4, h - 0.4, 0, { portee: 10 });
    lampe(o, w / 4, h - 0.4, 0, { portee: 10 });
    // Bottes de foin en escalier jusqu'à la mezzanine.
    for (let i = 0; i < 4; i++) {
      pose(o, { x: -w / 2 + 1.2 + i * 1.3, y: 0.45 + i * 0.6, z: -d / 2 + 1.2, sx: 1.3, sy: 0.9 + i * 1.2, sz: 1.6, color: "#d8b75a" });
    }
    pose(o, { x: w / 4, y: 2.9, z: -d / 2 + 1.5, sx: w / 2, sy: 0.25, sz: 3, color: "#8a6a45" });
    butin(o, w / 4 + 1, -d / 2 + 1.5, COMMUN, 3.05);
    butin(o, -w / 4, 1.5);
    objet(o, "tonneau", 0.55, w / 2 - 1, d / 2 - 1.2, 0, [1, 1.1, 1]);
    objet(o, "tonneau", 0.55, w / 2 - 2.1, d / 2 - 1.1, 0.7, [1, 1.1, 1]);
    objet(o, "palette", 0.35, -w / 2 + 1.5, d / 2 - 1.5, 0.2, [1.4, 0.18, 1.4]);
  }

  /** Une tour de guet : quatre pieds, un escalier droit, une plateforme à parapet. */
  function tourDeGuet(x: number, z: number, rot: number, table = MILITAIRE) {
    const o = { x, y: sol(x, z), z, rot };
    const h = 7;
    const bois = "#6f5236";
    for (const [px, pz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as const) {
      pose(o, { x: px, y: h / 2 - 0.5, z: pz, sx: 0.35, sy: h + 1, sz: 0.35, color: bois });
    }
    pose(o, { x: 0, y: h, z: 0, sx: 4, sy: 0.25, sz: 4, color: "#8a6a45" });
    for (const [px, pz, sx, sz] of [[0, -2, 4, 0.15], [-2, 0, 0.15, 4], [2, 0, 0.15, 4], [0.9, 2, 2.2, 0.15]] as const) {
      pose(o, { x: px, y: h + 0.6, z: pz, sx, sy: 1, sz, color: bois });
    }
    pose(o, { x: 0, y: h + 2.6, z: 0, sx: 4.6, sy: 0.2, sz: 4.6, color: "#4f5b3c", solide: false });
    // Escalier qui monte vers -z jusqu'à l'ouverture du parapet.
    const n = Math.ceil(h / 0.25);
    for (let i = 0; i < n; i++) {
      pose(o, { x: -1.2, y: (i + 1) * 0.25 - 0.125, z: 2 + n * 0.32 - i * 0.32, sx: 1.2, sy: 0.25, sz: 0.34, color: bois });
    }
    butin(o, 0.6, -0.8, table, h + 0.15);
  }

  // --- Les lieux --------------------------------------------------------------------------------

  function village(l: Lieu) {
    const o = { x: l.x, y: MER + l.sol, z: l.z, rot: 0 };
    // Une place pavée, un puits, des lampadaires, un château d'eau.
    pose(o, { x: 0, y: -0.4, z: 0, sx: 16, sy: 0.9, sz: 16, color: "#a59c8f", kind: "cylinder" });
    pose(o, { x: 0, y: 0.5, z: 0, sx: 2.2, sy: 1, sz: 2.2, color: "#7b746b", kind: "cylinder" });
    pose(o, { x: 0, y: 0.55, z: 0, sx: 1.7, sy: 1, sz: 1.7, color: "#2c4a66", kind: "cylinder", solide: false });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      lampadaire(o, Math.cos(a) * 9, Math.sin(a) * 9);
    }
    objet(o, "chateau-d-eau", 18, 26, -22, 0.4);
    // Sept maisons en cercle, porte vers la place.
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.2;
      const r = 21 + (i % 2) * 4;
      const x = l.x + Math.cos(a) * r;
      const z = l.z + Math.sin(a) * r;
      const vers = Math.atan2(l.x - x, l.z - z);
      maison(x, z, vers, 7 + (i % 3), 6 + ((i + 1) % 2) * 2, i % 3 === 0 ? 2 : 1);
    }
    objet(o, "voiture", 4.8, -6, 13, 1.2, [2, 1.8, 4.4]);
    objet(o, "voiture", 4.8, 12, 5, 2.6, [2, 1.8, 4.4]);
    objet(o, "barriere", 0.5, 4, -12, 0.3, [2, 1.1, 0.3]);
  }

  function ferme(l: Lieu) {
    const c = Math.cos(l.rot);
    const s = Math.sin(l.rot);
    const at = (x: number, z: number) => [l.x + x * c + z * s, l.z - x * s + z * c] as const;
    const [mx, mz] = at(-8, 6);
    maison(mx, mz, l.rot, 9, 7, 2);
    const [gx, gz] = at(10, -6);
    grange(gx, gz, l.rot + Math.PI / 2);
    const o = { x: l.x, y: MER + l.sol, z: l.z, rot: l.rot };
    // Un enclos de barrières.
    for (let i = 0; i < 6; i++) objet(o, "barriere", 0.5, -14 + i * 2.05, -12, 0, [2, 1.1, 0.3]);
    for (let i = 0; i < 4; i++) objet(o, "barriere", 0.5, -15, -10.9 + i * 2.05, Math.PI / 2, [2, 1.1, 0.3]);
    objet(o, "tonneau", 0.55, 2, 8, 0, [1, 1.1, 1]);
    objet(o, "voiture", 4.8, 4, 14, 0.4, [2, 1.8, 4.4]);
    objet(o, "chateau-d-eau", 14, -20, 10);
    lampadaire(o, -2, 10);
  }

  function camp(l: Lieu) {
    const o = { x: l.x, y: MER + l.sol, z: l.z, rot: l.rot };
    tourDeGuet(l.x, l.z, l.rot);
    // Un feu de camp.
    for (let i = 0; i < 4; i++) {
      pose(o, { x: 6 + Math.cos(i * 0.8) * 0.3, y: 0.15, z: 6 + Math.sin(i * 0.8) * 0.3, sx: 0.22, sy: 1.3, sz: 0.22, rot: i * 0.8, pente: Math.PI / 2, color: "#5a3b22", kind: "cylinder", solide: false });
    }
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      pose(o, { x: 6 + Math.cos(a) * 0.95, y: 0.15, z: 6 + Math.sin(a) * 0.95, sx: 0.45, sy: 0.3, sz: 0.45, color: "#6f6a60", kind: "sphere", solide: false });
    }
    const feu = pose(o, { x: 6, y: 0.55, z: 6, sx: 0.8, sy: 1, sz: 0, color: "#ff8a2a", kind: "cone", glow: 1 });
    ctx.component("lumiere")?.add(feu, { couleur: "#ff9a3c", portee: 16, intensite: 1.7, dy: 0.4, vacille: true });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      objet(o, "tente", 6, Math.cos(a) * 10, Math.sin(a) * 10, -a, [2.6, 1.8, 2.6]);
      butin(o, Math.cos(a) * 10, Math.sin(a) * 10, MILITAIRE, 0.1);
    }
    objet(o, "caisses", 0.8, 5, -4, 0.3, [1.7, 1.6, 1.7]);
    objet(o, "caisses", 0.8, -5, 5, 1.1, [1.7, 1.6, 1.7]);
    objet(o, "coffre", 0.6, 3, 3, 0.8, [1, 0.8, 0.85]);
    butin(o, 3, 4.5, MILITAIRE);
    // Sacs de sable en arc de cercle.
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 1.4 - 0.7;
      pose(o, { x: Math.sin(a) * 15, y: 0.5, z: Math.cos(a) * 15, sx: 2.2, sy: 1, sz: 0.9, rot: a + Math.PI / 2, color: "#b9a77d" });
    }
  }

  function port(l: Lieu) {
    // `rot` regarde vers la mer.
    const o = { x: l.x, y: MER + l.sol, z: l.z, rot: l.rot };
    const versMer = { x: l.x, y: MER, z: l.z, rot: Math.atan2(Math.cos(l.rot), Math.sin(l.rot)) };
    // Deux pontons sur pilotis qui avancent dans la mer.
    // Le quai (le terrain aplani) avance d'une dizaine de mètres dans la mer ; deux pontons
    // sur pilotis le prolongent.
    for (const dx of [-8, 8]) {
      for (let i = 0; i < 9; i++) {
        const z = 22 + i * 3;
        pose(versMer, { x: dx, y: l.sol + 0.1, z, sx: 3, sy: 0.25, sz: 3.05, color: "#7a5a3a" });
        if (i % 2 === 0) for (const px of [-1.3, 1.3]) pose(versMer, { x: dx + px, y: -6, z, sx: 0.35, sy: 16, sz: 0.35, color: "#4d3a28", kind: "cylinder", solide: false });
      }
    }
    // Un bateau amarré entre les pontons.
    const bateau = { ...versMer, y: MER - 0.4 };
    pose(bateau, { x: 0, y: 0.5, z: 40, sx: 3.5, sy: 1.8, sz: 9, color: "#2f5d7c" });
    pose(bateau, { x: 0, y: 2.2, z: 38, sx: 2.4, sy: 1.6, sz: 3, color: "#e9e1cf" });
    pose(bateau, { x: 0, y: 4.5, z: 41, sx: 0.2, sy: 6, sz: 0.2, color: "#4d3a28", kind: "cylinder" });
    butin(bateau, 0, 43, MILITAIRE, 1.4);
    // L'entrepôt.
    const e = { x: l.x - Math.sin(versMer.rot) * 6, y: MER + l.sol, z: l.z - Math.cos(versMer.rot) * 6, rot: versMer.rot };
    const w = 16;
    const d = 10;
    const h = 6;
    pose(e, { x: 0, y: -0.5, z: 0, sx: w, sy: 1, sz: d, color: "#8b8378" });
    mur(e, -w / 2, d / 2, w / 2, d / 2, 0, h, "#6d7a83", [{ t: w / 2, w: 5, bas: -1, haut: 4.5 }]);
    mur(e, w / 2, -d / 2, -w / 2, -d / 2, 0, h, "#6d7a83", [{ t: 3, w: 1.4, bas: -1, haut: 2.3 }]);
    mur(e, -w / 2 + EP / 2, -d / 2, -w / 2 + EP / 2, d / 2, 0, h, "#6d7a83");
    mur(e, w / 2 - EP / 2, d / 2, w / 2 - EP / 2, -d / 2, 0, h, "#6d7a83", [{ t: d / 2, w: 3, bas: 2.5, haut: 3.6 }]);
    pose(e, { x: 0, y: h + 0.1, z: 0, sx: w + 0.6, sy: 0.25, sz: d + 0.6, color: "#56616a" });
    lampe(e, -w / 4, h - 0.4, 0, { couleur: "#e6efff", portee: 12 });
    lampe(e, w / 4, h - 0.4, 0, { couleur: "#e6efff", portee: 12 });
    objet(e, "conteneurs", 12, -4, -1.5, 0, [5.6, 2.4, 5.6]);
    objet(e, "caisses", 0.8, 4, -2, 0.5, [1.7, 1.6, 1.7]);
    objet(e, "caisses", 0.8, 5.5, 2, 0.1, [1.7, 1.6, 1.7]);
    objet(e, "palette", 0.35, 2, 2.5, 0, [1.4, 0.18, 1.4]);
    butin(e, -4, -1.5, COMMUN, 2.4);
    butin(e, 2, 2.5, COMMUN, 0.2);
    butin(e, 6, -3);
    for (const dx of [-12, 0, 12]) lampadaire({ ...versMer, y: MER + l.sol }, dx, 18);
    for (let i = 0; i < 5; i++) objet(o, "tonneau", 0.55, -12 + (i % 3) * 1.1, 8 + Math.floor(i / 3) * 1.1, i, [1, 1.1, 1]);
    objet(o, "conteneurs", 12, 14, -4, 0.2, [5.6, 2.4, 5.6]);
    butin(o, 14, -4, MILITAIRE, 2.4);
  }

  /** Le phare, et à son pied le Rayon : y rester 3 s ramène sur la Place, sac compris. */
  let rayon = { x: 0, y: 0, z: 0 };
  function phare(l: Lieu) {
    const o = { x: l.x, y: MER + l.sol, z: l.z, rot: l.rot };
    pose(o, { x: 0, y: 0.5, z: 0, sx: 9, sy: 1.6, sz: 9, color: "#8b8378", kind: "cylinder" });
    for (let i = 0; i < 6; i++) {
      pose(o, { x: 0, y: 1.3 + i * 3.5 + 1.75, z: 0, sx: 5 - i * 0.3, sy: 3.5, sz: 5 - i * 0.3, color: i % 2 ? "#c0392b" : "#f4f1ea", kind: "cylinder" });
    }
    const top = 1.3 + 6 * 3.5;
    lampe(o, 2.75, 1.3 + 2.4, 0, { portee: 8 });
    pose(o, { x: 0, y: top + 0.2, z: 0, sx: 5, sy: 0.4, sz: 5, color: "#333333", kind: "cylinder" });
    const lanterne = pose(o, { x: 0, y: top + 1.4, z: 0, sx: 2.4, sy: 2, sz: 2.4, color: "#fff3b0", kind: "cylinder", glow: 1, solide: false });
    ctx.component("lumiere")?.add(lanterne, { couleur: "#fff3b0", portee: 40, intensite: 1.4 });
    pose(o, { x: 0, y: top + 3, z: 0, sx: 3, sy: 1.4, sz: 0, color: "#c0392b", kind: "cone" });
    // La maison du gardien, côté terre, porte vers le phare.
    const c = Math.cos(l.rot);
    const s = Math.sin(l.rot);
    maison(l.x - 10 * c, l.z - 10 * s, Math.atan2(c, s), 6, 5, 1);
    // Le Rayon, à côté du phare.
    const rx = l.x - 7 * s;
    const rz = l.z + 7 * c;
    rayon = { x: rx, y: sol(rx, rz), z: rz };
    pose({ ...rayon, rot: 0 }, { x: 0, y: 0.05, z: 0, sx: 3, sy: 0.1, sz: 3, color: "#7ff9ff", kind: "cylinder", glow: 1, solide: false });
    pose({ ...rayon, rot: 0 }, { x: 0, y: 12, z: 0, sx: 1.6, sy: 24, sz: 1.6, color: "#7ff9ff", kind: "cylinder", glow: 0.6, solide: false });
  }

  function cabane(l: Lieu) {
    const o = { x: l.x, y: sol(l.x, l.z), z: l.z, rot: l.rot };
    const w = 4.5;
    const d = 4;
    pose(o, { x: 0, y: -0.5, z: 0, sx: w + 0.6, sy: 1.4, sz: d + 0.6, color: "#6f6a60" });
    o.y += 0.2;
    const bois = ["#7a5a3a", "#6b4f33", "#8a6a45"][Math.floor(alea() * 3)]!;
    mur(o, -w / 2, d / 2, w / 2, d / 2, 0, 2.6, bois, [{ t: w * 0.35, w: 1.1, bas: -1, haut: 2.1 }]);
    mur(o, w / 2, -d / 2, -w / 2, -d / 2, 0, 2.6, bois, [{ t: w / 2, w: 0.9, bas: 1, haut: 1.8 }]);
    mur(o, -w / 2 + EP / 2, -d / 2, -w / 2 + EP / 2, d / 2, 0, 2.6, bois);
    mur(o, w / 2 - EP / 2, d / 2, w / 2 - EP / 2, -d / 2, 0, 2.6, bois);
    toit(o, w, d, 2.6, "#4f4a3f", 0.5);
    lampe(o, 0, 2.2, 0, { couleur: "#ffc46b", portee: 7, intensite: 1, vacille: true });
    objet(o, "tonneau", 0.55, w / 2 - 0.8, -d / 2 + 0.8, 0, [1, 1.1, 1]);
    butin(o, -0.6, -0.6, alea() < 0.3 ? MILITAIRE : COMMUN);
  }

  // --- Mise en place ------------------------------------------------------------------------------

  ctx.on("world:ready", () => {
    const ms = morceaux();
    for (let f = 0; f < 6; f++) ctx.emit("physics:maillage", { id: `planete-${f}`, ...maillageFace(ms, f) });

    for (const l of LIEUX) {
      if (l.sorte === "village") village(l);
      else if (l.sorte === "ferme") ferme(l);
      else if (l.sorte === "camp") camp(l);
      else if (l.sorte === "port") port(l);
      else if (l.sorte === "phare") phare(l);
      else cabane(l);
    }

    // Troncs des arbres (le feuillage est dessiné côté client, sans collision).
    const bodies = ctx.component("body");
    if (bodies) {
      for (const a of arbres()) {
        const id = ctx.world.create();
        const h = (a.sorte === "sapin" ? 9 : 7) * a.h;
        ajouter(id, { x: a.x, y: sol(a.x, a.z) + h / 2 - 0.5, z: a.z, qx: 0, qy: 0, qz: 0, qw: 1 });
        bodies.add(id, { shape: "cylinder", sx: 0.55 * a.h, sy: h, sz: 0.55 * a.h, mass: 0 });
      }
    }
    // Rochers : dessinés côté client (instances), ici seulement leur boîte de collision.
    if (bodies) {
      for (const r of rochers()) {
        const id = ctx.world.create();
        ajouter(id, { x: r.x, y: sol(r.x, r.z) + r.t * 0.4, z: r.z, ...quat(r.rot) });
        bodies.add(id, { shape: "box", sx: r.t * 2.2, sy: r.t * 1.5, sz: r.t * 1.9, mass: 0 });
      }
    }
    ctx.log(`île sauvage : ${LIEUX.length} lieux, ${ctx.world.query("butin").length} butins`);
  });

  // --- La mer et le Rayon -------------------------------------------------------------------------

  const sousLEau = new Map<string, number>();
  const dansLeRayon = new Map<string, number>();

  ctx.on("tick", ({ dt }) => {
    const lumieres = ctx.component("lumiere");
    for (const id of ctx.world.query("player", "transform")) {
      const t = T().get(id)!;
      // Où il est sur la carte de l'île (y : la hauteur d'avant, la mer à MER).
      const c = aplatir({ x: t.x, y: t.y, z: t.z });
      // Sur l'île, chacun porte une petite lanterne la nuit (elle se voit de loin : on est repéré).
      const enBas = c.y < -60;
      if (lumieres && enBas !== lumieres.has(id)) {
        if (enBas) lumieres.add(id, { couleur: "#ffe2b8", portee: 9, intensite: 0.6, dy: 0.9, nuit: true });
        else lumieres.remove(id);
      }
      // Noyade : la tête sous l'eau trop longtemps.
      if (c.y < MER - 0.9) {
        const s = (sousLEau.get(id) ?? 0) + dt;
        sousLEau.set(id, s);
        if (s > APNEE) {
          if (ctx.component("vie")?.has(id)) {
            if (Math.floor(s) !== Math.floor(s - dt)) ctx.emit("combat:degats", { id, montant: NOYADE, cause: "noyade" });
          } else if (s > APNEE + 2) {
            Object.assign(t, { x: (Math.random() - 0.5) * 6, y: 3, z: (Math.random() - 0.5) * 6 });
          }
        }
      } else sousLEau.delete(id);
      // Le Rayon du phare.
      if (Math.hypot(c.x - rayon.x, c.z - rayon.z) < 1.6 && Math.abs(c.y - rayon.y - 1) < 2.5) {
        const r = (dansLeRayon.get(id) ?? 0) + dt;
        dansLeRayon.set(id, r);
        if (Math.floor(r) !== Math.floor(r - dt)) ctx.sendTo(id, "rayon", { reste: Math.max(0, 3 - Math.floor(r)) });
        if (r >= 3) {
          dansLeRayon.delete(id);
          Object.assign(t, { x: (Math.random() - 0.5) * 6, y: 3, z: (Math.random() - 0.5) * 6 });
          ctx.emit("progression:avance", { id: "ile-sauvage:phare", valeur: 1, par: ctx.component("player")?.get(id)?.name });
        }
      } else dansLeRayon.delete(id);
    }
  });
  // Un objectif de la carte (plugin progression) : trouver le phare et remonter par son Rayon.
  ctx.on("progression:declarer", (d) => {
    d.objectifs.push({
      id: "ile-sauvage:phare",
      titre: "Remonter par le Rayon du phare",
      detail: "Sauter de la Place, traverser l'Île Sauvage jusqu'au phare et rester 3 s dans son Rayon.",
      dessin: "M30 90 L70 90 M38 90 L44 36 L56 36 L62 90 M40 36 L60 36 L57 24 L43 24 Z M44 24 Q50 12 56 24 M42 56 L58 54 M40 72 L60 70 M43 30 L10 18 M43 30 L10 42 M57 30 L90 18 M57 30 L90 42",
    });
  });
  ctx.on("player:leave", ({ id }) => {
    sousLEau.delete(id);
    dansLeRayon.delete(id);
  });
}
